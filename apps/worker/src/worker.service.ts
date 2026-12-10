import { Pool } from "pg";
import { and, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import {
  auditLogs, certificates, departments, employees, leaveAllocations, leaveDeductions,
  leaveRequests, leaveReservations, leaveTransactions, notifications, users,
} from "@hayat/database";
import { addEthiopianYears, completedEthiopianServiceYears, ethiopianToGregorian, ethiopianToJdn, formatGregorianIso, isExpiredOn, todayInAddisAbaba } from "@hayat/ethiopian-calendar";
import { DEFAULT_EXPIRATION_YEARS, entitlementForServiceYear } from "@hayat/shared";

export class WorkerService {
  private readonly pool: Pool;
  private readonly db: ReturnType<typeof drizzle>;

  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString, max: 4, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 10_000, application_name: "hayat-worker-jobs" });
    this.db = drizzle(this.pool);
  }

  async close() { await this.pool.end(); }

  async runDailyOperations() {
    const today = todayInAddisAbaba();
    const todayGregorian = formatGregorianIso(ethiopianToGregorian(today));
    await this.expireAllocations(today, todayGregorian);
    await this.expireCertificates(today, todayGregorian);
    await this.earnAnnualLeave(today);
    await this.notifyUpcomingExpirations(today);
    await this.processLeaveStarts(todayGregorian);
    await this.completeLeave(todayGregorian);
    return { processedAt: new Date().toISOString(), etDate: today, success: true };
  }

  private async expireAllocations(today: ReturnType<typeof todayInAddisAbaba>, todayGregorian: string) {
    const candidates = await this.db.select().from(leaveAllocations).where(and(eq(leaveAllocations.status, "ACTIVE"), lte(leaveAllocations.expiresOn, todayGregorian)));
    for (const allocation of candidates) {
      const expires = { year: allocation.expiresEtYear, month: allocation.expiresEtMonth, day: allocation.expiresEtDay };
      if (!isExpiredOn(expires, today)) continue;
      await this.db.transaction(async (tx) => {
        const [updated] = await tx.update(leaveAllocations).set({
          status: "EXPIRED", expiredDays: sql`${leaveAllocations.expiredDays} + ${leaveAllocations.remainingDays}`,
          remainingDays: "0.00", updatedAt: new Date(),
        }).where(and(eq(leaveAllocations.id, allocation.id), eq(leaveAllocations.status, "ACTIVE"))).returning();
        if (!updated) return;
        if (Number(allocation.remainingDays) > 0) await tx.insert(leaveTransactions).values({ allocationId: allocation.id, employeeId: allocation.employeeId, type: "EXPIRATION", amountDays: `-${allocation.remainingDays}`, reason: "Leave allocation expired after its inclusive Ethiopian calendar validity date.", idempotencyKey: `allocation-expiry:${allocation.id}`, metadata: { expiresOn: allocation.expiresOn } }).onConflictDoNothing();
        await tx.insert(auditLogs).values({ action: "LEAVE_ALLOCATION_EXPIRED", entityType: "leave_allocation", entityId: allocation.id, previousState: { remainingDays: allocation.remainingDays }, newState: { remainingDays: "0.00", status: "EXPIRED" }, reason: "Scheduled Ethiopian date expiration." });
      });
    }
  }

  private async expireCertificates(today: ReturnType<typeof todayInAddisAbaba>, todayGregorian: string) {
    const candidates = await this.db.select().from(certificates).where(and(eq(certificates.status, "VERIFIED"), lte(certificates.expiresOn, todayGregorian)));
    for (const certificate of candidates) {
      const expiry = certificate.expiresEtYear && certificate.expiresEtMonth && certificate.expiresEtDay
        ? { year: certificate.expiresEtYear, month: certificate.expiresEtMonth, day: certificate.expiresEtDay } : null;
      if (!expiry || !isExpiredOn(expiry, today)) continue;
      await this.db.transaction(async (tx) => {
        const [updated] = await tx.update(certificates).set({ status: "EXPIRED", updatedAt: new Date() }).where(and(eq(certificates.id, certificate.id), eq(certificates.status, "VERIFIED"))).returning();
        if (!updated) return;
        await tx.insert(auditLogs).values({ action: "CERTIFICATE_EXPIRED", entityType: "certificate", entityId: certificate.id, previousState: { status: "VERIFIED" }, newState: { status: "EXPIRED" } });
      });
    }
  }

  private async earnAnnualLeave(today: ReturnType<typeof todayInAddisAbaba>) {
    const expirationYears = DEFAULT_EXPIRATION_YEARS;
    const activeEmployees = await this.db.select().from(employees).where(and(inArray(employees.employmentStatus, ["ACTIVE", "ON_LEAVE"]), isNull(employees.deletedAt)));
    const existingAllocations = await this.db.select({ employeeId: leaveAllocations.employeeId, serviceYear: leaveAllocations.serviceYear }).from(leaveAllocations);
    const serviceYearsByEmployee = new Map<string, Set<number>>();
    for (const allocation of existingAllocations) {
      const years = serviceYearsByEmployee.get(allocation.employeeId) ?? new Set<number>();
      years.add(allocation.serviceYear);
      serviceYearsByEmployee.set(allocation.employeeId, years);
    }
    const reviewedEmployees = new Set((await this.db.select({ entityId: auditLogs.entityId }).from(auditLogs).where(and(
      eq(auditLogs.action, "LEAVE_HISTORY_REVIEW_REQUIRED"), eq(auditLogs.entityType, "employee"),
    ))).map((row) => row.entityId));
    for (const employee of activeEmployees) {
      const hire = { year: employee.employmentEtYear, month: employee.employmentEtMonth, day: employee.employmentEtDay };
      const completedYears = completedEthiopianServiceYears(hire, today);
      if (completedYears === 0) continue;
      const serviceYear = completedYears;
      const earnedEt = addEthiopianYears(hire, serviceYear);
      const expiryEt = addEthiopianYears(earnedEt, expirationYears);
      const days = entitlementForServiceYear(serviceYear);
      const earnedDate = formatGregorianIso(ethiopianToGregorian(earnedEt));
      const expiresOn = formatGregorianIso(ethiopianToGregorian(expiryEt));
      await this.db.transaction(async (tx) => {
        const [created] = await tx.insert(leaveAllocations).values({
          employeeId: employee.id, serviceYear, etEntitlementYear: earnedEt.year,
          earnedDate, earnedEtYear: earnedEt.year, earnedEtMonth: earnedEt.month, earnedEtDay: earnedEt.day,
          originalDays: days.toFixed(2), remainingDays: days.toFixed(2), expiresOn,
          expiresEtYear: expiryEt.year, expiresEtMonth: expiryEt.month, expiresEtDay: expiryEt.day,
        }).onConflictDoNothing().returning();
        if (!created) return;
        await tx.insert(leaveTransactions).values({ allocationId: created.id, employeeId: employee.id, type: "ENTITLEMENT", amountDays: days.toFixed(2), reason: `Completed service year ${serviceYear} annual leave entitlement.`, idempotencyKey: `entitlement:${employee.id}:${serviceYear}`, metadata: { algorithm: "16 + floor((serviceYear - 1) / 2)", earnedEt, expiresEt: expiryEt } }).onConflictDoNothing();
        await tx.insert(auditLogs).values({ action: "LEAVE_ENTITLEMENT_EARNED", entityType: "leave_allocation", entityId: created.id, newState: { serviceYear, days, earnedEt, expiresEt: expiryEt } });
      });
      const knownYears = serviceYearsByEmployee.get(employee.id) ?? new Set<number>();
      knownYears.add(serviceYear);
      serviceYearsByEmployee.set(employee.id, knownYears);
      const missingHistoricalYears = Array.from({ length: Math.max(0, serviceYear - 1) }, (_, index) => index + 1).filter((year) => !knownYears.has(year));
      if (missingHistoricalYears.length && !reviewedEmployees.has(employee.id)) {
        await this.db.insert(auditLogs).values({
          action: "LEAVE_HISTORY_REVIEW_REQUIRED", entityType: "employee", entityId: employee.id,
          newState: { ruleVersion: "annual-leave-two-year-v1", completedYears: serviceYear, missingServiceYears: missingHistoricalYears },
          reason: "Historical service-year buckets were absent. No leave entitlement or consumption was fabricated; HR should reconcile the paper record before backfilling.",
        });
        reviewedEmployees.add(employee.id);
      }
    }
  }

  private expirationMilestone(daysRemaining: number): number | null {
    if (daysRemaining < 0 || daysRemaining > 90) return null;
    if (daysRemaining === 0) return 0;
    for (const threshold of [7, 15, 30, 60, 90]) {
      if (daysRemaining <= threshold) return threshold;
    }
    return null;
  }

  private async notifyUpcomingExpirations(today: ReturnType<typeof todayInAddisAbaba>) {
    const employeeAccounts = await this.db.select({ userId: users.id, employeeId: employees.id, employeeName: employees.fullName }).from(users)
      .innerJoin(employees, eq(users.employeeId, employees.id)).where(eq(users.active, true));
    const hrAccounts = await this.db.select({ id: users.id }).from(users).where(and(inArray(users.role, ["HR_ADMIN", "SUPER_ADMIN"]), eq(users.active, true)));
    const employeeAccountMap = new Map(employeeAccounts.map((account) => [account.employeeId, account]));
    const allocations = await this.db.select({
      allocation: leaveAllocations,
      employeeName: employees.fullName,
      employeeNumber: employees.employeeId,
      departmentName: departments.name,
    }).from(leaveAllocations)
      .innerJoin(employees, eq(leaveAllocations.employeeId, employees.id))
      .innerJoin(departments, eq(employees.departmentId, departments.id))
      .where(and(eq(leaveAllocations.status, "ACTIVE"), sql`${leaveAllocations.remainingDays} > 0`));
    for (const { allocation, employeeName, employeeNumber, departmentName } of allocations) {
      const remainingDays = ethiopianToJdn({ year: allocation.expiresEtYear, month: allocation.expiresEtMonth, day: allocation.expiresEtDay }) - ethiopianToJdn(today);
      const milestone = this.expirationMilestone(remainingDays);
      if (milestone === null) continue;
      const expiryLabel = `${String(allocation.expiresEtDay).padStart(2, "0")}/${String(allocation.expiresEtMonth).padStart(2, "0")}/${allocation.expiresEtYear} E.C.`;
      const employee = employeeAccountMap.get(allocation.employeeId);
      const recipients = [...(employee ? [employee] : []), ...hrAccounts.map(({ id }) => ({ userId: id, employeeId: allocation.employeeId, employeeName }))];
      const title = remainingDays === 0 ? "Annual leave balance expires today" : "Annual leave balance expires soon";
      const timing = remainingDays === 0 ? "today" : `in ${remainingDays} day(s)`;
      const message = `${employeeName} (${employeeNumber}, ${departmentName}) has ${Number(allocation.remainingDays).toFixed(2)} unused day(s) from ${allocation.etEntitlementYear} E.C. (original ${Number(allocation.originalDays).toFixed(2)}, used ${Number(allocation.usedDays).toFixed(2)}) expiring ${timing} on ${expiryLabel}.`;
      for (const recipient of recipients) await this.insertNotification({ recipientId: recipient.userId, employeeId: allocation.employeeId, type: "LEAVE_EXPIRATION", title, message, eventKey: `allocation:${allocation.id}:expires:${milestone}:${recipient.userId}`, payload: { allocationId: allocation.id, daysUntilExpiry: remainingDays, milestone, expiresOnEt: { year: allocation.expiresEtYear, month: allocation.expiresEtMonth, day: allocation.expiresEtDay } } });
    }
    const certRows = await this.db.select().from(certificates).where(and(eq(certificates.status, "VERIFIED"), sql`${certificates.expiresOn} IS NOT NULL`));
    for (const certificate of certRows) {
      if (!certificate.expiresEtYear || !certificate.expiresEtMonth || !certificate.expiresEtDay) continue;
      const days = ethiopianToJdn({ year: certificate.expiresEtYear, month: certificate.expiresEtMonth, day: certificate.expiresEtDay }) - ethiopianToJdn(today);
      const milestone = this.expirationMilestone(days);
      if (milestone === null) continue;
      const recipients = [...(employeeAccountMap.has(certificate.employeeId) ? [employeeAccountMap.get(certificate.employeeId)!] : []), ...hrAccounts.map(({ id }) => ({ userId: id, employeeId: certificate.employeeId, employeeName: "Employee" }))];
      const title = days === 0 ? "Professional credential expires today" : "Professional credential expires soon";
      for (const recipient of recipients) await this.insertNotification({ recipientId: recipient.userId, employeeId: certificate.employeeId, type: "CERTIFICATE_EXPIRATION", title, message: `${certificate.certificateName} expires ${days === 0 ? "today" : `in ${days} day(s)`}.`, eventKey: `certificate:${certificate.id}:expires:${milestone}:${recipient.userId}`, payload: { certificateId: certificate.id, daysUntilExpiry: days, milestone, expiresOn: certificate.expiresOn } });
    }
  }

  private async processLeaveStarts(todayGregorian: string) {
    const dueRequests = await this.db.select().from(leaveRequests).where(and(eq(leaveRequests.status, "FINAL_APPROVED"), lte(leaveRequests.startDate, todayGregorian), isNull(leaveRequests.deductedAt)));
    for (const request of dueRequests) await this.db.transaction(async (tx) => {
      const [current] = await tx.select().from(leaveRequests).where(and(eq(leaveRequests.id, request.id), eq(leaveRequests.status, "FINAL_APPROVED"), isNull(leaveRequests.deductedAt))).limit(1);
      if (!current) return;
      const reservations = await tx.select().from(leaveReservations).where(and(eq(leaveReservations.requestId, current.id), eq(leaveReservations.status, "RESERVED")));
      const total = reservations.reduce((sum, reservation) => sum + Number(reservation.days), 0);
      if (Math.round(total * 100) !== Math.round(Number(current.requestedDays) * 100)) throw new Error(`Reserved leave balance mismatch for request ${current.id}.`);
      for (const reservation of reservations) {
        const [allocation] = await tx.select().from(leaveAllocations).where(eq(leaveAllocations.id, reservation.allocationId)).limit(1);
        if (!allocation || Number(allocation.remainingDays) < Number(reservation.days)) throw new Error(`Insufficient allocation for approved request ${current.id}.`);
        const [updated] = await tx.update(leaveAllocations).set({ usedDays: sql`${leaveAllocations.usedDays} + ${reservation.days}`, remainingDays: sql`${leaveAllocations.remainingDays} - ${reservation.days}`, updatedAt: new Date() }).where(eq(leaveAllocations.id, allocation.id)).returning();
        await tx.insert(leaveDeductions).values({ requestId: current.id, allocationId: allocation.id, days: reservation.days }).onConflictDoNothing();
        await tx.update(leaveReservations).set({ status: "DEDUCTED", updatedAt: new Date() }).where(eq(leaveReservations.id, reservation.id));
        await tx.insert(leaveTransactions).values({ allocationId: allocation.id, employeeId: current.employeeId, requestId: current.id, type: "DEDUCTION", amountDays: `-${reservation.days}`, reason: `Leave taken from request ${current.id} using oldest eligible allocation first.`, idempotencyKey: `leave-deduction:${current.id}:${allocation.id}`, metadata: { allocationRemaining: updated.remainingDays } }).onConflictDoNothing();
      }
      await tx.update(leaveRequests).set({ deductedAt: new Date(), updatedAt: new Date() }).where(eq(leaveRequests.id, current.id));
      await tx.update(employees).set({ employmentStatus: "ON_LEAVE", updatedAt: new Date() }).where(and(eq(employees.id, current.employeeId), eq(employees.employmentStatus, "ACTIVE")));
    });
  }

  private async completeLeave(todayGregorian: string) {
    const completed = await this.db.update(leaveRequests).set({ status: "COMPLETED", updatedAt: new Date() })
      .where(and(eq(leaveRequests.status, "FINAL_APPROVED"), lte(leaveRequests.returnDate, todayGregorian), sql`${leaveRequests.deductedAt} IS NOT NULL`)).returning();
    for (const request of completed) await this.db.insert(auditLogs).values({ action: "LEAVE_REQUEST_COMPLETED", entityType: "leave_request", entityId: request.id, newState: { status: "COMPLETED" } });
    const employeeIds = [...new Set(completed.map((request) => request.employeeId))];
    for (const employeeId of employeeIds) {
      const [activeLeave] = await this.db.select({ id: leaveRequests.id }).from(leaveRequests).where(and(eq(leaveRequests.employeeId, employeeId), eq(leaveRequests.status, "FINAL_APPROVED"), lte(leaveRequests.startDate, todayGregorian), sql`${leaveRequests.returnDate} > ${todayGregorian}`)).limit(1);
      if (!activeLeave) await this.db.update(employees).set({ employmentStatus: "ACTIVE", updatedAt: new Date() }).where(and(eq(employees.id, employeeId), eq(employees.employmentStatus, "ON_LEAVE")));
    }
  }

  private async insertNotification(input: { recipientId: string; employeeId: string; type: "LEAVE_EXPIRATION" | "CERTIFICATE_EXPIRATION"; title: string; message: string; eventKey: string; payload: Record<string, unknown> }) {
    await this.db.insert(notifications).values(input).onConflictDoNothing();
  }
}
