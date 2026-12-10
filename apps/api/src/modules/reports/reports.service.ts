import { ForbiddenException, Injectable } from "@nestjs/common";
import { and, count, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import ExcelJS from "exceljs";
import { auditLogs, certificates, departments, employees, leaveAllocations, leavePolicies, leaveRequests, leaveReservations } from "@hayat/database";
import type { ActorContext } from "@hayat/shared";
import { todayInAddisAbaba, ethiopianToGregorian, formatGregorianIso, addEthiopianDays, completedEthiopianServiceYears } from "@hayat/ethiopian-calendar";
import { DatabaseService } from "../../database/database.module.js";

@Injectable()
export class ReportsService {
  constructor(private readonly database: DatabaseService) {}

  async overview(actor: ActorContext) {
    if (actor.role === "EMPLOYEE" && !actor.employeeId) throw new ForbiddenException("This account is not linked to an employee profile.");
    if (actor.role === "DEPARTMENT_HEAD" && !actor.departmentId) throw new ForbiddenException("This account is not linked to a department.");
    const employeeFilters = [isNull(employees.deletedAt)];
    if (actor.role === "DEPARTMENT_HEAD" && actor.departmentId) employeeFilters.push(eq(employees.departmentId, actor.departmentId));
    if (actor.role === "EMPLOYEE" && actor.employeeId) employeeFilters.push(eq(employees.id, actor.employeeId));
    const employeeIds = actor.role === "EMPLOYEE" ? [actor.employeeId ?? ""] : null;
    const openRequestFilter = [sql`${leaveRequests.status} IN ('PENDING','DEPARTMENT_APPROVED','HR_APPROVED')`];
    if (actor.role === "EMPLOYEE" && employeeIds) openRequestFilter.push(eq(leaveRequests.employeeId, employeeIds[0]));
    if (actor.role === "DEPARTMENT_HEAD" && actor.departmentId) openRequestFilter.push(eq(employees.departmentId, actor.departmentId));
    const etToday = todayInAddisAbaba();
    const todayGregorian = formatGregorianIso(ethiopianToGregorian(etToday));
    const nearDate = formatGregorianIso(ethiopianToGregorian(addEthiopianDays(etToday, 30)));
    const certFilters = [eq(certificates.status, "VERIFIED")];
    if (actor.role === "EMPLOYEE" && actor.employeeId) certFilters.push(eq(certificates.employeeId, actor.employeeId));
    if (actor.role === "DEPARTMENT_HEAD" && actor.departmentId) certFilters.push(eq(employees.departmentId, actor.departmentId));
    const [employeeCount, openRequests, pendingCredentials, expiringCredentials, allocationSummary, departmentRows, policy, employeeProfile] = await Promise.all([
      this.database.db.select({ value: count() }).from(employees).where(and(...employeeFilters)),
      this.database.db.select({ value: count() }).from(leaveRequests).innerJoin(employees, eq(leaveRequests.employeeId, employees.id)).where(and(...openRequestFilter)),
      this.database.db.select({ value: count() }).from(certificates).innerJoin(employees, eq(certificates.employeeId, employees.id)).where(and(eq(certificates.status, "PENDING"), ...(actor.role === "EMPLOYEE" ? [eq(certificates.employeeId, actor.employeeId ?? "")] : []), ...(actor.role === "DEPARTMENT_HEAD" ? [eq(employees.departmentId, actor.departmentId ?? "")] : []))),
      this.database.db.select({ value: count() }).from(certificates).innerJoin(employees, eq(certificates.employeeId, employees.id)).where(and(...certFilters, gte(certificates.expiresOn, formatGregorianIso(ethiopianToGregorian(etToday))), lte(certificates.expiresOn, nearDate))),
      this.database.db.select({
        earned: sql<string>`coalesce(sum(${leaveAllocations.originalDays} + ${leaveAllocations.adjustedDays}),0)`,
        used: sql<string>`coalesce(sum(${leaveAllocations.usedDays}),0)`,
        expired: sql<string>`coalesce(sum(${leaveAllocations.expiredDays}),0)`,
        reserved: sql<string>`coalesce(sum((select coalesce(sum(${leaveReservations.days}),0) from ${leaveReservations} where ${leaveReservations.allocationId} = ${leaveAllocations.id} and ${leaveReservations.status} = 'RESERVED')),0)`,
        available: sql<string>`coalesce(sum(case when ${leaveAllocations.status} = 'ACTIVE' and ${leaveAllocations.expiresOn} > ${todayGregorian} then greatest(0, ${leaveAllocations.remainingDays} - (select coalesce(sum(${leaveReservations.days}),0) from ${leaveReservations} where ${leaveReservations.allocationId} = ${leaveAllocations.id} and ${leaveReservations.status} = 'RESERVED')) else 0 end),0)`,
      }).from(leaveAllocations).innerJoin(employees, eq(leaveAllocations.employeeId, employees.id)).where(and(...employeeFilters)),
      actor.role === "EMPLOYEE" ? Promise.resolve([]) : this.database.db.select({ name: departments.name, employees: count(employees.id) }).from(departments).leftJoin(employees, and(eq(employees.departmentId, departments.id), isNull(employees.deletedAt))).where(actor.role === "DEPARTMENT_HEAD" ? eq(departments.id, actor.departmentId!) : undefined).groupBy(departments.id).orderBy(departments.name),
      this.database.db.select().from(leavePolicies).where(eq(leavePolicies.active, true)).limit(1),
      actor.role === "EMPLOYEE" && actor.employeeId
        ? this.database.db.select({
          id: employees.id,
          employeeId: employees.employeeId,
          fullName: employees.fullName,
          gender: employees.gender,
          departmentName: departments.name,
          profession: employees.profession,
          education: employees.education,
          specialization: employees.specialization,
          telephone: employees.telephone,
          employmentStatus: employees.employmentStatus,
          employmentEtYear: employees.employmentEtYear,
          employmentEtMonth: employees.employmentEtMonth,
          employmentEtDay: employees.employmentEtDay,
        }).from(employees).innerJoin(departments, eq(employees.departmentId, departments.id)).where(and(eq(employees.id, actor.employeeId), isNull(employees.deletedAt))).limit(1)
        : Promise.resolve([]),
    ]);
    const profile = employeeProfile[0] ? {
      ...employeeProfile[0],
      completedServiceYears: completedEthiopianServiceYears({ year: employeeProfile[0].employmentEtYear, month: employeeProfile[0].employmentEtMonth, day: employeeProfile[0].employmentEtDay }, etToday),
    } : null;
    return {
      totals: {
        employees: Number(employeeCount[0]?.value ?? 0),
        openLeaveRequests: Number(openRequests[0]?.value ?? 0),
        pendingCredentials: Number(pendingCredentials[0]?.value ?? 0),
        credentialsExpiringIn30Days: Number(expiringCredentials[0]?.value ?? 0),
        leaveEarned: Number(allocationSummary[0]?.earned ?? 0),
        leaveUsed: Number(allocationSummary[0]?.used ?? 0),
        leaveReserved: Number(allocationSummary[0]?.reserved ?? 0),
        leaveExpired: Number(allocationSummary[0]?.expired ?? 0),
        leaveAvailable: Number(allocationSummary[0]?.available ?? 0),
      },
      profile,
      byDepartment: departmentRows,
      policy: policy[0] ? { entitlementSchedule: policy[0].entitlementSchedule, expirationYears: policy[0].expirationYears, weeklyRestDays: policy[0].weeklyRestDays, approvalStages: policy[0].approvalStages } : null,
    };
  }

  async leaveWorkbook(actor: ActorContext) {
    if (actor.role === "EMPLOYEE" && !actor.employeeId) throw new ForbiddenException("This account is not linked to an employee profile.");
    if (actor.role === "DEPARTMENT_HEAD" && !actor.departmentId) throw new ForbiddenException("This account is not linked to a department.");
    const filters: any[] = [];
    if (actor.role === "EMPLOYEE") filters.push(eq(leaveRequests.employeeId, actor.employeeId ?? ""));
    if (actor.role === "DEPARTMENT_HEAD") filters.push(eq(employees.departmentId, actor.departmentId ?? ""));
    const rows = await this.database.db.select({ employeeId: employees.employeeId, fullName: employees.fullName, department: departments.name, startEtYear: leaveRequests.startEtYear, startEtMonth: leaveRequests.startEtMonth, startEtDay: leaveRequests.startEtDay, returnEtYear: leaveRequests.returnEtYear, returnEtMonth: leaveRequests.returnEtMonth, returnEtDay: leaveRequests.returnEtDay, requestedDays: leaveRequests.requestedDays, status: leaveRequests.status, reason: leaveRequests.reason, submittedAt: leaveRequests.submittedAt }).from(leaveRequests).innerJoin(employees, eq(leaveRequests.employeeId, employees.id)).innerJoin(departments, eq(employees.departmentId, departments.id)).where(filters.length ? and(...filters) : undefined);
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Annual Leave");
    sheet.columns = [
      { header: "Employee ID", key: "employeeId", width: 18 }, { header: "Employee", key: "fullName", width: 28 }, { header: "Department", key: "department", width: 24 },
      { header: "Start date (E.C.)", key: "start", width: 20 }, { header: "Return date (E.C.)", key: "return", width: 20 }, { header: "Working days", key: "requestedDays", width: 14 },
      { header: "Status", key: "status", width: 22 }, { header: "Reason", key: "reason", width: 44 }, { header: "Submitted", key: "submittedAt", width: 24 },
    ];
    for (const row of rows) sheet.addRow({ ...row, start: `${row.startEtYear}-${String(row.startEtMonth).padStart(2, "0")}-${String(row.startEtDay).padStart(2, "0")} E.C.`, return: `${row.returnEtYear}-${String(row.returnEtMonth).padStart(2, "0")}-${String(row.returnEtDay).padStart(2, "0")} E.C.` });
    sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF183448" } };
    sheet.views = [{ state: "frozen", ySplit: 1 }];
    return Buffer.from(await workbook.xlsx.writeBuffer());
  }

  async credentialsWorkbook(actor: ActorContext) {
    if (actor.role === "EMPLOYEE" && !actor.employeeId) throw new ForbiddenException("This account is not linked to an employee profile.");
    if (actor.role === "DEPARTMENT_HEAD" && !actor.departmentId) throw new ForbiddenException("This account is not linked to a department.");
    const filters: SQL[] = [];
    if (actor.role === "EMPLOYEE") filters.push(eq(certificates.employeeId, actor.employeeId ?? ""));
    if (actor.role === "DEPARTMENT_HEAD") filters.push(eq(employees.departmentId, actor.departmentId ?? ""));
    const rows = await this.database.db.select({
      employeeId: employees.employeeId, fullName: employees.fullName, department: departments.name,
      certificateName: certificates.certificateName, category: certificates.category, qualificationTitle: certificates.qualificationTitle,
      issuingInstitution: certificates.issuingInstitution, certificateNumber: certificates.certificateNumber,
      issueEtYear: certificates.issueEtYear, issueEtMonth: certificates.issueEtMonth, issueEtDay: certificates.issueEtDay,
      expiresEtYear: certificates.expiresEtYear, expiresEtMonth: certificates.expiresEtMonth, expiresEtDay: certificates.expiresEtDay,
      status: certificates.status, originalFileName: certificates.originalFileName,
    }).from(certificates).innerJoin(employees, eq(certificates.employeeId, employees.id)).innerJoin(departments, eq(employees.departmentId, departments.id)).where(filters.length ? and(...filters) : undefined).orderBy(certificates.expiresOn);
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Professional Credentials");
    sheet.columns = [
      { header: "Employee ID", key: "employeeId", width: 18 }, { header: "Employee", key: "fullName", width: 28 }, { header: "Department", key: "department", width: 24 },
      { header: "Credential", key: "certificateName", width: 30 }, { header: "Category", key: "category", width: 32 }, { header: "Qualification", key: "qualificationTitle", width: 28 },
      { header: "Issuing institution", key: "issuingInstitution", width: 28 }, { header: "Certificate number", key: "certificateNumber", width: 22 },
      { header: "Issue date (E.C.)", key: "issueDate", width: 20 }, { header: "Expiry date (E.C.)", key: "expiryDate", width: 20 }, { header: "Status", key: "status", width: 16 }, { header: "File name", key: "originalFileName", width: 32 },
    ];
    for (const row of rows) sheet.addRow({ ...row, issueDate: `${row.issueEtYear}-${String(row.issueEtMonth).padStart(2, "0")}-${String(row.issueEtDay).padStart(2, "0")} E.C.`, expiryDate: row.expiresEtYear && row.expiresEtMonth && row.expiresEtDay ? `${row.expiresEtYear}-${String(row.expiresEtMonth).padStart(2, "0")}-${String(row.expiresEtDay).padStart(2, "0")} E.C.` : "No expiry" });
    sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF183448" } };
    sheet.views = [{ state: "frozen", ySplit: 1 }];
    return Buffer.from(await workbook.xlsx.writeBuffer());
  }

  async auditTrail(actor: ActorContext, limit = 200) {
    const safeLimit = Math.min(Math.max(limit, 1), 500);
    if (actor.role === "EMPLOYEE") {
      if (!actor.employeeId) throw new ForbiddenException("This account is not linked to an employee profile.");
      const [requestIds, certIds, allocationIds] = await Promise.all([
        this.database.db.select({ id: leaveRequests.id }).from(leaveRequests).where(eq(leaveRequests.employeeId, actor.employeeId)),
        this.database.db.select({ id: certificates.id }).from(certificates).where(eq(certificates.employeeId, actor.employeeId)),
        this.database.db.select({ id: leaveAllocations.id }).from(leaveAllocations).where(eq(leaveAllocations.employeeId, actor.employeeId)),
      ]);
      const entityIds = [actor.userId, actor.employeeId, ...requestIds.map((r) => r.id), ...certIds.map((c) => c.id), ...allocationIds.map((a) => a.id)];
      return this.database.db.select().from(auditLogs)
        .where(or(eq(auditLogs.actorId, actor.userId), inArray(auditLogs.entityId, entityIds)))
        .orderBy(sql`${auditLogs.createdAt} DESC`)
        .limit(safeLimit);
    }
    if (actor.role === "DEPARTMENT_HEAD") throw new ForbiddenException("Department heads do not have access to system audit logs.");
    return this.database.db.select().from(auditLogs).orderBy(sql`${auditLogs.createdAt} DESC`).limit(safeLimit);
  }
}
