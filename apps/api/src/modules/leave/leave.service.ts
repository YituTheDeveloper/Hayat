import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, desc, eq, gt, gte, inArray, isNull, lte, ne, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import {
  auditLogs, departments, employees, leaveAllocations, leaveDeductions, leaveHolidays, leavePolicies,
  leaveRequestApprovals, leaveRequests, leaveReservations, leaveTransactions, notifications, users,
} from "@hayat/database";
import { allocateFifoReservations, computeLeaveBucketStatus, countWorkingDays, ethiopianPublicHolidayKeysForRange, type ActorContext } from "@hayat/shared";
import { addEthiopianDays, addEthiopianYears, compareEthiopianDates, ethiopianToGregorian, ethiopianToJdn, formatGregorianIso, isExpiredOn, todayInAddisAbaba, type EthiopianDate } from "@hayat/ethiopian-calendar";
import { DatabaseService } from "../../database/database.module.js";
import { parseEthiopianDate } from "../../common/ethiopian-date.js";
import type { AdjustLeaveAllocationDto, CancelLeaveRequestDto, CreateLeaveRequestDto, ReviewLeaveRequestDto } from "./leave.dto.js";

const stageStatus = { DEPARTMENT: "DEPARTMENT_APPROVED", HR: "HR_APPROVED", FINAL: "FINAL_APPROVED" } as const;
@Injectable()
export class LeaveService {
  constructor(private readonly database: DatabaseService) {}

  async list(actor: ActorContext, status?: string) {
    const filters: any[] = [];
    if (actor.role === "EMPLOYEE") {
      if (!actor.employeeId) throw new ForbiddenException("This account is not linked to an employee profile.");
      filters.push(eq(leaveRequests.employeeId, actor.employeeId));
    } else if (actor.role === "DEPARTMENT_HEAD") {
      if (!actor.departmentId) throw new ForbiddenException("This account is not linked to a department.");
      filters.push(eq(employees.departmentId, actor.departmentId));
    }
    if (status) filters.push(eq(leaveRequests.status, status as typeof leaveRequests.$inferSelect.status));
    const rows = await this.database.db.select({
      request: leaveRequests,
      employeeId: employees.employeeId,
      employeeName: employees.fullName,
      departmentName: departments.name,
    }).from(leaveRequests).innerJoin(employees, eq(leaveRequests.employeeId, employees.id))
      .innerJoin(departments, eq(employees.departmentId, departments.id))
      .where(filters.length ? and(...filters) : undefined)
      .orderBy(desc(leaveRequests.submittedAt)).limit(500);
    if (!rows.length) return [];
    const approvalRows = await this.database.db.select({
      requestId: leaveRequestApprovals.requestId,
      stage: leaveRequestApprovals.stage,
      action: leaveRequestApprovals.action,
      remarks: leaveRequestApprovals.remarks,
      reviewedAt: leaveRequestApprovals.createdAt,
      reviewerLoginId: users.loginId,
      reviewerName: employees.fullName,
    }).from(leaveRequestApprovals)
      .innerJoin(users, eq(leaveRequestApprovals.reviewerId, users.id))
      .leftJoin(employees, eq(users.employeeId, employees.id))
      .where(inArray(leaveRequestApprovals.requestId, rows.map((row) => row.request.id)))
      .orderBy(asc(leaveRequestApprovals.createdAt));
    const approvalsByRequest = new Map<string, Array<{ stage: string; action: string; remarks: string | null; reviewedAt: Date; reviewerName: string }>>();
    for (const approval of approvalRows) {
      const list = approvalsByRequest.get(approval.requestId) ?? [];
      list.push({
        stage: approval.stage,
        action: approval.action,
        remarks: approval.remarks,
        reviewedAt: approval.reviewedAt,
        reviewerName: approval.reviewerName ?? approval.reviewerLoginId,
      });
      approvalsByRequest.set(approval.requestId, list);
    }
    return rows.map((row) => ({ ...row, approvals: approvalsByRequest.get(row.request.id) ?? [] }));
  }

  private async prepareLeavePlan(input: CreateLeaveRequestDto, actor: ActorContext) {
    const targetEmployeeId = actor.role === "EMPLOYEE" ? actor.employeeId : input.employeeId ?? actor.employeeId;
    if (!targetEmployeeId) throw new ForbiddenException("Select an employee record for this leave request.");
    if (actor.role === "DEPARTMENT_HEAD") throw new ForbiddenException("Department heads review leave requests; employees submit their own.");
    const start = parseEthiopianDate(input.startDateEt, "Leave start date");
    const returnDate = parseEthiopianDate(input.returnDateEt, "Return date");
    if (compareEthiopianDates(returnDate, start) <= 0) {
      throw new BadRequestException("Return date must be after the first leave date.");
    }
    if (compareEthiopianDates(start, todayInAddisAbaba()) < 0) throw new BadRequestException("Leave requests cannot start in the past.");
    const end = addEthiopianDays(returnDate, -1);
    const [employee] = await this.database.db.select().from(employees)
      .where(and(eq(employees.id, targetEmployeeId), isNull(employees.deletedAt), inArray(employees.employmentStatus, ["ACTIVE", "ON_LEAVE"]))).limit(1);
    if (!employee) throw new BadRequestException("Only active employees can request leave.");
    const [policy] = await this.database.db.select().from(leavePolicies).where(eq(leavePolicies.active, true)).limit(1);
    const approvalStages = policy?.approvalStages ?? ["DEPARTMENT", "HR", "FINAL"];
    const restDays = new Set(policy?.weeklyRestDays ?? [0]);
    const holidayKeys = await this.holidayKeysForRange(start, end);
    const requestedDays = countWorkingDays(start, end, restDays, holidayKeys);
    if (requestedDays <= 0) throw new BadRequestException("The selected date range contains no working days.");
    return {
      employee,
      start,
      end,
      returnDate,
      startGregorian: formatGregorianIso(ethiopianToGregorian(start)),
      endGregorian: formatGregorianIso(ethiopianToGregorian(end)),
      returnGregorian: formatGregorianIso(ethiopianToGregorian(returnDate)),
      approvalStages,
      requestedDays,
    };
  }

  private async holidayKeysForRange(start: EthiopianDate, end: EthiopianDate) {
    const holidayRows = await this.database.db.select({ etYear: leaveHolidays.etYear, etMonth: leaveHolidays.etMonth, etDay: leaveHolidays.etDay })
      .from(leaveHolidays).where(and(
        eq(leaveHolidays.active, true),
        gte(leaveHolidays.date, formatGregorianIso(ethiopianToGregorian(start))),
        lte(leaveHolidays.date, formatGregorianIso(ethiopianToGregorian(end))),
      ));
    const keys = new Set(holidayRows.map((row) => `${row.etYear}-${String(row.etMonth).padStart(2, "0")}-${String(row.etDay).padStart(2, "0")}`));
    for (const key of ethiopianPublicHolidayKeysForRange(start, end)) keys.add(key);
    return keys;
  }

  async preview(input: CreateLeaveRequestDto, actor: ActorContext) {
    const plan = await this.prepareLeavePlan(input, actor);
    const [overlap] = await this.database.db.select({ id: leaveRequests.id }).from(leaveRequests).where(and(
      eq(leaveRequests.employeeId, plan.employee.id),
      ne(leaveRequests.status, "REJECTED"), ne(leaveRequests.status, "CANCELLED"),
      sql`${leaveRequests.startDate} < ${plan.returnGregorian}`,
      sql`${leaveRequests.returnDate} > ${plan.startGregorian}`,
    )).limit(1);
    if (overlap) throw new BadRequestException("This employee already has a leave request that overlaps those dates.");
    const capacity = await this.database.db.select({
      allocation: leaveAllocations,
      reservedDays: sql<string>`coalesce(sum(case when ${leaveReservations.status} = 'RESERVED' then ${leaveReservations.days} else 0 end), 0)`,
    }).from(leaveAllocations).leftJoin(leaveReservations, eq(leaveReservations.allocationId, leaveAllocations.id))
      .where(and(
        eq(leaveAllocations.employeeId, plan.employee.id), eq(leaveAllocations.status, "ACTIVE"),
        gt(leaveAllocations.expiresOn, plan.endGregorian),
      )).groupBy(leaveAllocations.id).orderBy(asc(leaveAllocations.earnedDate));
    const allocationMap = new Map(capacity.map((item) => [item.allocation.id, item.allocation]));
    const planned = allocateFifoReservations(plan.requestedDays, capacity.map((item) => ({
      allocationId: item.allocation.id, earnedDate: item.allocation.earnedDate,
      expiresOn: item.allocation.expiresOn, remainingDays: Number(item.allocation.remainingDays),
      reservedDays: Number(item.reservedDays), active: item.allocation.status === "ACTIVE",
    })), plan.endGregorian);
    return {
      requestedDays: plan.requestedDays,
      sufficient: planned.uncoveredDays === 0,
      uncoveredDays: planned.uncoveredDays,
      allocations: planned.reservations.map((reservation) => {
        const allocation = allocationMap.get(reservation.allocationId)!;
        return {
          allocationId: reservation.allocationId,
          serviceYear: allocation.serviceYear,
          etEntitlementYear: allocation.etEntitlementYear,
          expiresEtYear: allocation.expiresEtYear,
          expiresEtMonth: allocation.expiresEtMonth,
          expiresEtDay: allocation.expiresEtDay,
          days: reservation.days,
        };
      }),
    };
  }

  async create(input: CreateLeaveRequestDto, actor: ActorContext) {
    const { employee, start, end, returnDate, startGregorian, endGregorian, returnGregorian, approvalStages, requestedDays } = await this.prepareLeavePlan(input, actor);
    return this.database.db.transaction(async (tx) => {
      const [overlap] = await tx.select({ id: leaveRequests.id }).from(leaveRequests).where(and(
        eq(leaveRequests.employeeId, employee.id),
        ne(leaveRequests.status, "REJECTED"), ne(leaveRequests.status, "CANCELLED"),
        sql`${leaveRequests.startDate} < ${returnGregorian}`,
        sql`${leaveRequests.returnDate} > ${startGregorian}`,
      )).limit(1);
      if (overlap) throw new BadRequestException("This employee already has a leave request that overlaps those dates.");
      const capacity = await tx.select({
        allocation: leaveAllocations,
        reservedDays: sql<string>`coalesce(sum(case when ${leaveReservations.status} = 'RESERVED' then ${leaveReservations.days} else 0 end), 0)`,
      }).from(leaveAllocations).leftJoin(leaveReservations, eq(leaveReservations.allocationId, leaveAllocations.id))
        .where(and(
          eq(leaveAllocations.employeeId, employee.id), eq(leaveAllocations.status, "ACTIVE"),
          gt(leaveAllocations.expiresOn, endGregorian),
        )).groupBy(leaveAllocations.id).orderBy(asc(leaveAllocations.earnedDate));
      const planned = allocateFifoReservations(requestedDays, capacity.map((item) => ({
        allocationId: item.allocation.id, earnedDate: item.allocation.earnedDate,
        expiresOn: item.allocation.expiresOn, remainingDays: Number(item.allocation.remainingDays),
        reservedDays: Number(item.reservedDays), active: item.allocation.status === "ACTIVE",
      })), endGregorian);
      if (planned.uncoveredDays > 0) {
        if (planned.reservations.length === 0) throw new BadRequestException("You have no available annual leave days for the selected dates.");
        throw new BadRequestException(`Insufficient available leave balance; short by ${planned.uncoveredDays} day(s).`);
      }
      const reservations = planned.reservations.map((reservation) => ({ allocationId: reservation.allocationId, days: reservation.days }));

      const [request] = await tx.insert(leaveRequests).values({
        employeeId: employee.id,
        startDate: startGregorian, startEtYear: start.year, startEtMonth: start.month, startEtDay: start.day,
        returnDate: returnGregorian, returnEtYear: returnDate.year, returnEtMonth: returnDate.month, returnEtDay: returnDate.day,
        requestedDays, approvalStages, reason: input.reason.trim(), createdBy: actor.userId,
      }).returning();
      if (reservations.length) await tx.insert(leaveReservations).values(reservations.map((reservation) => ({ requestId: request.id, ...reservation })));
      await tx.insert(auditLogs).values({ actorId: actor.userId, actorRole: actor.role, action: "LEAVE_REQUEST_SUBMITTED", entityType: "leave_request", entityId: request.id, newState: { requestedDays, approvalStages, startDateEt: input.startDateEt, returnDateEt: input.returnDateEt } });
      const [employeeAccount] = await tx.select({ id: users.id }).from(users).where(eq(users.employeeId, employee.id)).limit(1);
      const recipientId = actor.role === "EMPLOYEE" ? actor.userId : employeeAccount?.id;
      if (recipientId) await this.notifyEmployee(tx, recipientId, employee.id, "LEAVE_REQUEST", "Leave request submitted", `Your ${requestedDays} working-day request is pending approval.`, `leave:${request.id}:submitted:${employee.id}`);
      await this.notifyStage(tx, request.id, approvalStages[0], employee.departmentId, employee.id, employee.fullName);
      return { ...request, reservations };
    }, { isolationLevel: "serializable" });
  }

  async review(requestId: string, input: ReviewLeaveRequestDto, actor: ActorContext) {
    const [record] = await this.database.db.select({ request: leaveRequests, employee: employees })
      .from(leaveRequests).innerJoin(employees, eq(leaveRequests.employeeId, employees.id)).where(eq(leaveRequests.id, requestId)).limit(1);
    if (!record) throw new NotFoundException("Leave request not found.");
    if (["REJECTED", "CANCELLED", "COMPLETED", "FINAL_APPROVED"].includes(record.request.status)) throw new BadRequestException("This request is no longer awaiting approval.");
    const configuredStages = record.request.approvalStages;
    const completedApprovals = await this.database.db.select({ stage: leaveRequestApprovals.stage }).from(leaveRequestApprovals).where(and(eq(leaveRequestApprovals.requestId, requestId), eq(leaveRequestApprovals.action, "APPROVED")));
    const completedStages = new Set(completedApprovals.map((approval) => approval.stage));
    const stage = configuredStages.find((candidate) => !completedStages.has(candidate));
    if (!stage) throw new BadRequestException("This request has completed all configured approval stages.");
    if (stage === "DEPARTMENT" && (actor.role !== "DEPARTMENT_HEAD" || actor.departmentId !== record.employee.departmentId)) throw new ForbiddenException();
    if (stage === "HR" && actor.role !== "HR_ADMIN" && actor.role !== "SUPER_ADMIN") throw new ForbiddenException();
    if (stage === "FINAL" && actor.role !== "SUPER_ADMIN") throw new ForbiddenException("Final approval requires a Super Admin.");
    const laterStages = configuredStages.filter((candidate) => candidate !== stage && !completedStages.has(candidate));
    const status = input.decision === "REJECT" ? "REJECTED" : (laterStages.length ? stageStatus[stage] : "FINAL_APPROVED");
    return this.database.db.transaction(async (tx) => {
      const [priorStage] = await tx.select({ id: leaveRequestApprovals.id }).from(leaveRequestApprovals).where(and(eq(leaveRequestApprovals.requestId, requestId), eq(leaveRequestApprovals.stage, stage))).limit(1);
      if (priorStage) throw new BadRequestException("This approval stage has already been reviewed.");
      await tx.insert(leaveRequestApprovals).values({ requestId, stage, action: input.decision === "APPROVE" ? "APPROVED" : "REJECTED", reviewerId: actor.userId, remarks: input.remarks?.trim() || null });
      const [updated] = await tx.update(leaveRequests).set({ status, updatedAt: new Date() }).where(eq(leaveRequests.id, requestId)).returning();
      if (status === "REJECTED") await tx.update(leaveReservations).set({ status: "RELEASED", updatedAt: new Date() }).where(and(eq(leaveReservations.requestId, requestId), eq(leaveReservations.status, "RESERVED")));
      await tx.insert(auditLogs).values({ actorId: actor.userId, actorRole: actor.role, action: input.decision === "APPROVE" ? `LEAVE_${stage}_APPROVED` : `LEAVE_${stage}_REJECTED`, entityType: "leave_request", entityId: requestId, previousState: { status: record.request.status }, newState: { status }, reason: input.remarks?.trim() || null });
      const [employeeAccount] = await tx.select({ id: users.id }).from(users).where(eq(users.employeeId, record.employee.id)).limit(1);
      if (employeeAccount) await this.notifyEmployee(tx, employeeAccount.id, record.employee.id, "APPROVAL_UPDATE", `Leave request ${status.toLowerCase().replaceAll("_", " ")}`, input.remarks?.trim() || `Your leave request is now ${status.toLowerCase().replaceAll("_", " ")}.`, `leave:${requestId}:${stage}:${status}`);
      const next = laterStages[0];
      if (input.decision === "APPROVE" && next) await this.notifyStage(tx, requestId, next as "DEPARTMENT" | "HR" | "FINAL", record.employee.departmentId, record.employee.id, record.employee.fullName);
      return updated;
    });
  }

  async cancel(requestId: string, input: CancelLeaveRequestDto, actor: ActorContext) {
    const [record] = await this.database.db.select().from(leaveRequests).where(eq(leaveRequests.id, requestId)).limit(1);
    if (!record) throw new NotFoundException("Leave request not found.");
    if (actor.role === "EMPLOYEE" && actor.employeeId !== record.employeeId) throw new ForbiddenException();
    if (!["PENDING", "DEPARTMENT_APPROVED", "HR_APPROVED", "FINAL_APPROVED"].includes(record.status)) throw new BadRequestException("This leave request cannot be cancelled.");
    const start = parseEthiopianDate(`${record.startEtYear}-${String(record.startEtMonth).padStart(2, "0")}-${String(record.startEtDay).padStart(2, "0")}`, "Leave start date");
    const today = (await import("@hayat/ethiopian-calendar")).todayInAddisAbaba();
    if (start.year < today.year || (start.year === today.year && (start.month < today.month || (start.month === today.month && start.day < today.day))) || record.deductedAt) throw new BadRequestException("Leave can only be cancelled before it starts and is deducted.");
    return this.database.db.transaction(async (tx) => {
      const [updated] = await tx.update(leaveRequests).set({ status: "CANCELLED", cancelledAt: new Date(), updatedAt: new Date() }).where(eq(leaveRequests.id, requestId)).returning();
      await tx.update(leaveReservations).set({ status: "RELEASED", updatedAt: new Date() }).where(and(eq(leaveReservations.requestId, requestId), eq(leaveReservations.status, "RESERVED")));
      await tx.insert(auditLogs).values({ actorId: actor.userId, actorRole: actor.role, action: "LEAVE_REQUEST_CANCELLED", entityType: "leave_request", entityId: requestId, previousState: { status: record.status }, newState: { status: "CANCELLED" }, reason: input.reason.trim() });
      return updated;
    });
  }

  async balance(actor: ActorContext, employeeId?: string) {
    const target = actor.role === "EMPLOYEE" ? actor.employeeId : employeeId;
    if (!target) throw new BadRequestException("Select an employee to view their balance.");
    if (actor.role === "EMPLOYEE" && target !== actor.employeeId) throw new ForbiddenException();
    const [employee] = await this.database.db.select().from(employees).where(and(eq(employees.id, target), isNull(employees.deletedAt))).limit(1);
    if (!employee) throw new NotFoundException("Employee not found.");
    if (actor.role === "DEPARTMENT_HEAD" && employee.departmentId !== actor.departmentId) throw new ForbiddenException();
    const todayEt = todayInAddisAbaba();
    const [policy] = await this.database.db.select().from(leavePolicies).where(eq(leavePolicies.active, true)).limit(1);
    const restDays = new Set<number>(policy?.weeklyRestDays ?? [0]);
    const allocations = await this.database.db.select({
      allocation: leaveAllocations,
      reservedDays: sql<string>`coalesce(sum(case when ${leaveReservations.status} = 'RESERVED' then ${leaveReservations.days} else 0 end), 0)`,
    }).from(leaveAllocations).leftJoin(leaveReservations, eq(leaveReservations.allocationId, leaveAllocations.id))
      .where(eq(leaveAllocations.employeeId, target)).groupBy(leaveAllocations.id).orderBy(asc(leaveAllocations.earnedDate));
    const closedDaysByAllocation = new Map<string, number>();
    const deductionRows = await this.database.db.select({
      allocationId: leaveDeductions.allocationId,
      days: leaveDeductions.days,
      reversedDays: leaveDeductions.reversedDays,
      requestedDays: leaveRequests.requestedDays,
      startEtYear: leaveRequests.startEtYear,
      startEtMonth: leaveRequests.startEtMonth,
      startEtDay: leaveRequests.startEtDay,
      returnEtYear: leaveRequests.returnEtYear,
      returnEtMonth: leaveRequests.returnEtMonth,
      returnEtDay: leaveRequests.returnEtDay,
    }).from(leaveDeductions).innerJoin(leaveRequests, eq(leaveDeductions.requestId, leaveRequests.id))
      .where(eq(leaveRequests.employeeId, target));
    for (const row of deductionRows) {
      const netDays = row.days - row.reversedDays;
      if (netDays <= 0 || row.requestedDays <= 0) continue;
      const start: EthiopianDate = { year: row.startEtYear, month: row.startEtMonth, day: row.startEtDay };
      const end = addEthiopianDays({ year: row.returnEtYear, month: row.returnEtMonth, day: row.returnEtDay }, -1);
      const holidayKeys = await this.holidayKeysForRange(start, end);
      const closedDays = (ethiopianToJdn(end) - ethiopianToJdn(start) + 1) - countWorkingDays(start, end, restDays, holidayKeys);
      if (closedDays <= 0) continue;
      const share = closedDays * (netDays / row.requestedDays);
      closedDaysByAllocation.set(row.allocationId, (closedDaysByAllocation.get(row.allocationId) ?? 0) + share);
    }
    const enriched = allocations.map((row) => {
      const availableFromEt = { year: row.allocation.earnedEtYear, month: row.allocation.earnedEtMonth, day: row.allocation.earnedEtDay };
      const earningStartEt = addEthiopianYears(availableFromEt, -1);
      const expiryEt = { year: row.allocation.expiresEtYear, month: row.allocation.expiresEtMonth, day: row.allocation.expiresEtDay };
      const expired = row.allocation.status === "EXPIRED" || isExpiredOn(expiryEt, todayEt);
      const effectiveRemaining = expired ? 0 : Number(row.allocation.remainingDays);
      const effectiveExpired = expired && row.allocation.status === "ACTIVE"
        ? Number(row.allocation.expiredDays) + Number(row.allocation.remainingDays)
        : Number(row.allocation.expiredDays);
      const availableDays = expired ? 0 : Math.max(0, effectiveRemaining - Number(row.reservedDays));
      const bucketStatus = computeLeaveBucketStatus({
        availableFromEt,
        expiryEt,
        todayEt,
        entitlementDays: Number(row.allocation.originalDays) + Number(row.allocation.adjustedDays),
        usedDays: Number(row.allocation.usedDays),
        remainingDays: effectiveRemaining,
        dbStatus: row.allocation.status,
      });
      return {
        ...row.allocation,
        earningStartEtYear: earningStartEt.year,
        earningStartEtMonth: earningStartEt.month,
        earningStartEtDay: earningStartEt.day,
        reservedDays: row.reservedDays,
        closedDays: Math.round(closedDaysByAllocation.get(row.allocation.id) ?? 0),
        expiredDays: effectiveExpired,
        remainingDays: effectiveRemaining,
        availableDays,
        bucketStatus,
        isExpired: expired,
      };
    });
    const activeBuckets = enriched.filter((item) => !item.isExpired && item.bucketStatus !== "UPCOMING");
    const currentYearEntitlement = activeBuckets.length ? Number(activeBuckets[activeBuckets.length - 1].availableDays) : 0;
    const carryForward = activeBuckets.length > 1
      ? activeBuckets.slice(0, -1).reduce((sum, item) => sum + Number(item.availableDays), 0)
      : 0;
    const totals = enriched.reduce((sum, row) => ({
      earned: sum.earned + Number(row.originalDays) + Number(row.adjustedDays),
      used: sum.used + Number(row.usedDays),
      expired: sum.expired + Number(row.expiredDays),
      reserved: sum.reserved + (row.isExpired ? 0 : Number(row.reservedDays)),
      available: sum.available + Number(row.availableDays),
      currentYearEntitlement,
      carryForward,
    }), { earned: 0, used: 0, expired: 0, reserved: 0, available: 0, currentYearEntitlement, carryForward });
    return { employeeId: target, allocations: enriched, totals };
  }

  async adjustAllocation(allocationId: string, input: AdjustLeaveAllocationDto, actor: ActorContext) {
    if (!Number.isInteger(input.amountDays) || input.amountDays === 0) throw new BadRequestException("Adjustment must be a non-zero whole number of days.");
    return this.database.db.transaction(async (tx) => {
      const [allocation] = await tx.select().from(leaveAllocations).where(eq(leaveAllocations.id, allocationId)).limit(1);
      if (!allocation) throw new NotFoundException("Leave allocation not found.");
      if (allocation.status !== "ACTIVE") throw new BadRequestException("Expired allocations cannot be adjusted.");
      const [reserved] = await tx.select({ days: sql<string>`coalesce(sum(${leaveReservations.days}),0)` }).from(leaveReservations)
        .where(and(eq(leaveReservations.allocationId, allocationId), eq(leaveReservations.status, "RESERVED")));
      const nextRemaining = Number(allocation.remainingDays) + input.amountDays;
      if (nextRemaining < Number(reserved.days)) throw new BadRequestException("Adjustment would reduce the balance below leave already reserved for requests.");
      if (nextRemaining < 0) throw new BadRequestException("Adjustment would make the leave balance negative.");
      const [updated] = await tx.update(leaveAllocations).set({
        adjustedDays: sql`${leaveAllocations.adjustedDays} + ${input.amountDays}`,
        remainingDays: nextRemaining, updatedAt: new Date(),
      }).where(eq(leaveAllocations.id, allocationId)).returning();
      await tx.insert(leaveTransactions).values({ allocationId, employeeId: allocation.employeeId, type: "ADJUSTMENT", amountDays: input.amountDays, reason: input.reason.trim(), idempotencyKey: `manual-adjustment:${randomUUID()}`, actorId: actor.userId, metadata: { previousRemaining: allocation.remainingDays, remainingDays: updated.remainingDays } });
      await tx.insert(auditLogs).values({ actorId: actor.userId, actorRole: actor.role, action: "LEAVE_BALANCE_ADJUSTED", entityType: "leave_allocation", entityId: allocationId, previousState: { adjustedDays: allocation.adjustedDays, remainingDays: allocation.remainingDays }, newState: { adjustedDays: updated.adjustedDays, remainingDays: updated.remainingDays }, reason: input.reason.trim() });
      return updated;
    }, { isolationLevel: "serializable" });
  }

  private async notifyEmployee(tx: any, recipientId: string, employeeId: string, type: "LEAVE_REQUEST" | "APPROVAL_UPDATE", title: string, message: string, eventKey: string) {
    await tx.insert(notifications).values({ recipientId, employeeId, type, title, message, eventKey }).onConflictDoNothing();
  }

  private async notifyStage(tx: any, requestId: string, stage: "DEPARTMENT" | "HR" | "FINAL", departmentId: string, employeeId: string, employeeName: string) {
    const recipients = stage === "DEPARTMENT"
      ? await tx.select({ id: users.id }).from(users).innerJoin(employees, eq(users.employeeId, employees.id)).where(and(eq(users.role, "DEPARTMENT_HEAD"), eq(employees.departmentId, departmentId), eq(users.active, true)))
      : await tx.select({ id: users.id }).from(users).where(and(inArray(users.role, stage === "HR" ? ["HR_ADMIN", "SUPER_ADMIN"] : ["SUPER_ADMIN"]), eq(users.active, true)));
    for (const recipient of recipients) await tx.insert(notifications).values({ recipientId: recipient.id, employeeId, type: "LEAVE_REQUEST", title: "Leave request needs review", message: `${employeeName} submitted a leave request awaiting ${stage.toLowerCase()} review.`, eventKey: `leave:${requestId}:review:${stage}:${recipient.id}` }).onConflictDoNothing();
  }
}
