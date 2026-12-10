import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, eq } from "drizzle-orm";
import { auditLogs, departments, leaveHolidays, leavePolicies } from "@hayat/database";
import { DEFAULT_EXPIRATION_YEARS, type ActorContext, type EntitlementSchedule } from "@hayat/shared";
import { ethiopianToGregorian, formatGregorianIso } from "@hayat/ethiopian-calendar";
import { DatabaseService } from "../../database/database.module.js";
import { parseEthiopianDate } from "../../common/ethiopian-date.js";
import type { UpdateLeavePolicyDto, UpsertHolidayDto } from "./settings.dto.js";

@Injectable()
export class SettingsService {
  constructor(private readonly database: DatabaseService) {}

  async getPolicy() {
    const [policy] = await this.database.db.select().from(leavePolicies).where(eq(leavePolicies.active, true)).limit(1);
    return policy ?? { name: "Hospital Annual Leave Policy", entitlementSchedule: "PROGRESSIVE_16_17_18", firstYearEntitlement: "16.00", expirationYears: DEFAULT_EXPIRATION_YEARS, weeklyRestDays: [0, 6], approvalStages: ["DEPARTMENT", "HR", "FINAL"] };
  }

  async updatePolicy(input: UpdateLeavePolicyDto, actor: ActorContext) {
    if (input.weeklyRestDays && new Set(input.weeklyRestDays).size !== input.weeklyRestDays.length) throw new BadRequestException("Rest days cannot be repeated.");
    if (input.approvalStages && new Set(input.approvalStages).size !== input.approvalStages.length) throw new BadRequestException("Approval stages cannot be repeated.");
    const existing = await this.getPolicy();
    const data = {
      entitlementSchedule: (input.entitlementSchedule ?? existing.entitlementSchedule) as EntitlementSchedule,
      expirationYears: input.expirationYears ?? existing.expirationYears,
      weeklyRestDays: input.weeklyRestDays ?? existing.weeklyRestDays,
      approvalStages: input.approvalStages ?? existing.approvalStages,
      updatedAt: new Date(),
    };
    return this.database.db.transaction(async (tx) => {
      const [active] = await tx.select().from(leavePolicies).where(eq(leavePolicies.active, true)).limit(1);
      const [updated] = active
        ? await tx.update(leavePolicies).set(data).where(eq(leavePolicies.id, active.id)).returning()
        : await tx.insert(leavePolicies).values({ ...data, active: true }).returning();
      await tx.insert(auditLogs).values({ actorId: actor.userId, actorRole: actor.role, action: "LEAVE_POLICY_UPDATED", entityType: "leave_policy", entityId: updated.id, previousState: existing as Record<string, unknown>, newState: data as Record<string, unknown> });
      return updated;
    });
  }

  async holidayList() { return this.database.db.select().from(leaveHolidays).orderBy(asc(leaveHolidays.date)); }

  async addHoliday(input: UpsertHolidayDto, actor: ActorContext) {
    const et = parseEthiopianDate(input.dateEt, "Holiday date");
    const [holiday] = await this.database.db.insert(leaveHolidays).values({ name: input.name.trim(), date: formatGregorianIso(ethiopianToGregorian(et)), etYear: et.year, etMonth: et.month, etDay: et.day, createdBy: actor.userId }).returning();
    await this.database.db.insert(auditLogs).values({ actorId: actor.userId, actorRole: actor.role, action: "HOLIDAY_ADDED", entityType: "holiday", entityId: holiday.id, newState: { name: holiday.name, dateEt: input.dateEt } });
    return holiday;
  }

  async removeHoliday(id: string, actor: ActorContext) {
    const [holiday] = await this.database.db.update(leaveHolidays).set({ active: false }).where(eq(leaveHolidays.id, id)).returning();
    if (!holiday) throw new NotFoundException("Holiday not found.");
    await this.database.db.insert(auditLogs).values({ actorId: actor.userId, actorRole: actor.role, action: "HOLIDAY_DEACTIVATED", entityType: "holiday", entityId: id, newState: { active: false } });
    return holiday;
  }

  listDepartments() { return this.database.db.select().from(departments).orderBy(asc(departments.name)); }
}
