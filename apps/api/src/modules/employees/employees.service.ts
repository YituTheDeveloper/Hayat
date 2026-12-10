import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, eq, ilike, isNull, or, sql } from "drizzle-orm";
import { auditLogs, certificates, departments, employees, leaveAllocations, leaveRequests, leaveReservations, users } from "@hayat/database";
import type { ActorContext } from "@hayat/shared";
import { ethiopianToGregorian, formatGregorianIso } from "@hayat/ethiopian-calendar";
import { DatabaseService } from "../../database/database.module.js";
import { parseEthiopianDate, rejectFutureEthiopianDate } from "../../common/ethiopian-date.js";
import { nextEmployeeId } from "../../common/employee-id.js";
import type { CreateEmployeeDto, EmployeeQueryDto, UpdateEmployeeDto } from "./employees.dto.js";

@Injectable()
export class EmployeesService {
  constructor(private readonly database: DatabaseService) {}

  async list(actor: ActorContext, filters: EmployeeQueryDto) {
    const scopes = [isNull(employees.deletedAt)];
    if (actor.role === "EMPLOYEE") {
      if (!actor.employeeId) throw new ForbiddenException("This account is not linked to an employee profile.");
      scopes.push(eq(employees.id, actor.employeeId));
    } else if (actor.role === "DEPARTMENT_HEAD") {
      if (!actor.departmentId) throw new ForbiddenException("This account is not linked to a department.");
      scopes.push(eq(employees.departmentId, actor.departmentId));
    }
    if (filters.departmentId && actor.role !== "DEPARTMENT_HEAD" && actor.role !== "EMPLOYEE") {
      scopes.push(eq(employees.departmentId, filters.departmentId));
    }
    if (filters.employmentStatus) scopes.push(eq(employees.employmentStatus, filters.employmentStatus));
    if (filters.q?.trim()) {
      const search = `%${filters.q.trim()}%`;
      scopes.push(or(ilike(employees.fullName, search), ilike(employees.employeeId, search), ilike(employees.profession, search))!);
    }
    return this.database.db.select({
      id: employees.id,
      employeeId: employees.employeeId,
      fullName: employees.fullName,
      gender: employees.gender,
      employmentDate: employees.employmentDate,
      employmentEtYear: employees.employmentEtYear,
      employmentEtMonth: employees.employmentEtMonth,
      employmentEtDay: employees.employmentEtDay,
      departmentId: employees.departmentId,
      departmentName: departments.name,
      profession: employees.profession,
      education: employees.education,
      specialization: employees.specialization,
      telephone: employees.telephone,
      employmentStatus: employees.employmentStatus,
    }).from(employees).innerJoin(departments, eq(employees.departmentId, departments.id))
      .where(and(...scopes)).orderBy(asc(employees.fullName)).limit(500);
  }

  async getProfile(id: string, actor: ActorContext) {
    const [employee] = await this.database.db.select({
      employee: employees,
      departmentName: departments.name,
    }).from(employees).innerJoin(departments, eq(employees.departmentId, departments.id))
      .where(and(eq(employees.id, id), isNull(employees.deletedAt))).limit(1);
    if (!employee) throw new NotFoundException("Employee not found.");
    this.assertCanView(employee.employee, actor);
    const [allocations, requests, employeeCertificates, account, reservations] = await Promise.all([
      this.database.db.select().from(leaveAllocations).where(eq(leaveAllocations.employeeId, id)).orderBy(asc(leaveAllocations.serviceYear)),
      this.database.db.select().from(leaveRequests).where(eq(leaveRequests.employeeId, id)).orderBy(asc(leaveRequests.submittedAt)),
      this.database.db.select({
        id: certificates.id,
        certificateName: certificates.certificateName,
        category: certificates.category,
        qualificationTitle: certificates.qualificationTitle,
        issuingInstitution: certificates.issuingInstitution,
        certificateNumber: certificates.certificateNumber,
        issueDate: certificates.issueDate,
        issueEtYear: certificates.issueEtYear,
        issueEtMonth: certificates.issueEtMonth,
        issueEtDay: certificates.issueEtDay,
        expiresOn: certificates.expiresOn,
        expiresEtYear: certificates.expiresEtYear,
        expiresEtMonth: certificates.expiresEtMonth,
        expiresEtDay: certificates.expiresEtDay,
        status: certificates.status,
        mimeType: certificates.mimeType,
        fileSize: certificates.fileSize,
        supersedesId: certificates.supersedesId,
        createdAt: certificates.createdAt,
      }).from(certificates).where(eq(certificates.employeeId, id)).orderBy(asc(certificates.expiresOn)),
      this.database.db.select({ id: users.id, loginId: users.loginId, role: users.role, active: users.active })
        .from(users).where(eq(users.employeeId, id)).limit(1),
      this.database.db.select({ days: leaveReservations.days }).from(leaveReservations)
        .where(and(eq(leaveReservations.status, "RESERVED"), sql`${leaveReservations.requestId} IN (SELECT id FROM leave_requests WHERE employee_id = ${id} AND status NOT IN ('CANCELLED','REJECTED'))`)),
    ]);
    const totalEarned = allocations.reduce((sum, row) => sum + Number(row.originalDays) + Number(row.adjustedDays), 0);
    const totalUsed = allocations.reduce((sum, row) => sum + Number(row.usedDays), 0);
    const totalExpired = allocations.reduce((sum, row) => sum + Number(row.expiredDays), 0);
    const totalReserved = reservations.reduce((sum, row) => sum + Number(row.days), 0);
    const totalRemaining = allocations.reduce((sum, row) => sum + Number(row.remainingDays), 0) - totalReserved;
    return {
      ...employee.employee,
      departmentName: employee.departmentName,
      allocations,
      requests,
      certificates: employeeCertificates,
      account: account[0] ?? null,
      summary: { totalEarned, totalUsed, totalExpired, totalReserved, totalRemaining },
    };
  }

  async create(input: CreateEmployeeDto, actor: ActorContext) {
    const etDate = parseEthiopianDate(input.employmentDateEt, "Employment date");
    rejectFutureEthiopianDate(etDate, "Employment date");
    const gregorian = ethiopianToGregorian(etDate);
    const [department] = await this.database.db.select().from(departments)
      .where(and(eq(departments.id, input.departmentId), eq(departments.active, true))).limit(1);
    if (!department) throw new BadRequestException("Choose an active department.");
    return this.database.db.transaction(async (tx) => {
      const employeeId = await nextEmployeeId(tx);
      const [created] = await tx.insert(employees).values({
        employeeId,
        fullName: input.fullName.trim(),
        gender: input.gender.trim(),
        employmentDate: formatGregorianIso(gregorian),
        employmentEtYear: etDate.year,
        employmentEtMonth: etDate.month,
        employmentEtDay: etDate.day,
        departmentId: input.departmentId,
        profession: input.profession.trim(),
        education: input.education?.trim() || null,
        specialization: input.specialization?.trim() || null,
        telephone: input.telephone?.trim() || null,
      }).returning();
      await tx.insert(auditLogs).values({
        actorId: actor.userId,
        actorRole: actor.role,
        action: "EMPLOYEE_CREATED",
        entityType: "employee",
        entityId: created.id,
        newState: { employeeId: created.employeeId, fullName: created.fullName, departmentId: created.departmentId },
      });
      return created;
    });
  }

  async update(id: string, input: UpdateEmployeeDto, actor: ActorContext) {
    const [existing] = await this.database.db.select().from(employees)
      .where(and(eq(employees.id, id), isNull(employees.deletedAt))).limit(1);
    if (!existing) throw new NotFoundException("Employee not found.");
    if (input.departmentId) {
      const [department] = await this.database.db.select({ id: departments.id }).from(departments)
        .where(and(eq(departments.id, input.departmentId), eq(departments.active, true))).limit(1);
      if (!department) throw new BadRequestException("Choose an active department.");
    }
    return this.database.db.transaction(async (tx) => {
      const [updated] = await tx.update(employees).set({
        ...(input.fullName !== undefined ? { fullName: input.fullName.trim() } : {}),
        ...(input.gender !== undefined ? { gender: input.gender.trim() } : {}),
        ...(input.departmentId !== undefined ? { departmentId: input.departmentId } : {}),
        ...(input.profession !== undefined ? { profession: input.profession.trim() } : {}),
        ...(input.education !== undefined ? { education: input.education?.trim() || null } : {}),
        ...(input.specialization !== undefined ? { specialization: input.specialization?.trim() || null } : {}),
        ...(input.telephone !== undefined ? { telephone: input.telephone?.trim() || null } : {}),
        ...(input.employmentStatus !== undefined ? { employmentStatus: input.employmentStatus } : {}),
        updatedAt: new Date(),
      }).where(eq(employees.id, id)).returning();
      await tx.insert(auditLogs).values({
        actorId: actor.userId,
        actorRole: actor.role,
        action: "EMPLOYEE_UPDATED",
        entityType: "employee",
        entityId: id,
        previousState: { fullName: existing.fullName, departmentId: existing.departmentId, profession: existing.profession, employmentStatus: existing.employmentStatus },
        newState: { fullName: updated.fullName, departmentId: updated.departmentId, profession: updated.profession, employmentStatus: updated.employmentStatus },
      });
      return updated;
    });
  }

  async softDelete(id: string, actor: ActorContext, reason: string) {
    const [existing] = await this.database.db.select().from(employees).where(and(eq(employees.id, id), isNull(employees.deletedAt))).limit(1);
    if (!existing) throw new NotFoundException("Employee not found.");
    await this.database.db.transaction(async (tx) => {
      await tx.update(employees).set({ deletedAt: new Date(), updatedAt: new Date() }).where(eq(employees.id, id));
      await tx.insert(auditLogs).values({
        actorId: actor.userId,
        actorRole: actor.role,
        action: "EMPLOYEE_SOFT_DELETED",
        entityType: "employee",
        entityId: id,
        previousState: { deletedAt: null },
        newState: { deletedAt: new Date().toISOString() },
        reason,
      });
    });
    return { success: true };
  }

  private assertCanView(employee: typeof employees.$inferSelect, actor: ActorContext): void {
    if (actor.role === "EMPLOYEE" && actor.employeeId !== employee.id) throw new ForbiddenException();
    if (actor.role === "DEPARTMENT_HEAD" && actor.departmentId !== employee.departmentId) throw new ForbiddenException();
  }
}
