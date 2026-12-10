import { BadRequestException, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { eq, or, sql } from "drizzle-orm";
import { auditLogs, certificates, employees, leaveAllocations, notifications, users } from "@hayat/database";
import type { UserRole } from "@hayat/shared";
import { ethiopianToJdn, todayInAddisAbaba } from "@hayat/ethiopian-calendar";
import { DatabaseService } from "../../database/database.module.js";
import { hashPassword, verifyPassword } from "../../common/password.js";
import { generateTemporaryPassword, isAdminRole, passwordPolicyError } from "../../common/password-policy.js";
import type { UpdateCredentialsDto } from "./auth.dto.js";

const DUMMY_HASH = "scrypt$00000000000000000000000000000000$00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000";

export interface SessionUser {
  id: string;
  loginId: string;
  role: UserRole;
  employeeId: string | null;
}

@Injectable()
export class AuthService {
  constructor(private readonly database: DatabaseService, private readonly jwt: JwtService) {}

  async login(identifier: string, password: string): Promise<{ token: string; user: SessionUser }> {
    const normalized = identifier.trim().toLowerCase();
    if (!normalized || !/^\d{6}$/.test(password)) {
      throw new UnauthorizedException("ID or password is incorrect.");
    }
    const [record] = await this.database.db.select({
      user: users,
      employeeNumber: employees.employeeId,
    }).from(users)
      .leftJoin(employees, eq(users.employeeId, employees.id))
      .where(or(
        sql`lower(${users.loginId}) = ${normalized}`,
        sql`lower(${employees.employeeId}) = ${normalized}`,
      ))
      .limit(1);
    const passwordOk = await verifyPassword(password, record?.user.passwordHash ?? DUMMY_HASH);
    if (!record || !record.user.active || !passwordOk) {
      if (record) {
        await this.database.db.insert(auditLogs).values({
          actorId: record.user.id,
          actorRole: record.user.role,
          action: "LOGIN_FAILED",
          entityType: "user",
          entityId: record.user.id,
          reason: !record.user.active ? "Account is inactive." : "Invalid password.",
        }).catch(() => undefined);
      }
      throw new UnauthorizedException("ID or password is incorrect.");
    }
    const user = record.user;
    const effectiveLoginId = user.loginId || record.employeeNumber || "";
    const token = await this.jwt.signAsync({ sub: user.id, role: user.role, employeeId: user.employeeId });
    await this.database.db.transaction(async (tx) => {
      await tx.update(users).set({ lastLoginAt: new Date(), updatedAt: new Date() }).where(eq(users.id, user.id));
      await tx.insert(auditLogs).values({
        actorId: user.id,
        actorRole: user.role,
        action: "LOGIN_SUCCEEDED",
        entityType: "user",
        entityId: user.id,
        newState: { loginId: effectiveLoginId },
      });
    });
    const loginSummary = ["EMPLOYEE", "DEPARTMENT_HEAD"].includes(user.role) && user.employeeId
      ? await this.createEmployeeLoginSummary(user.id, user.employeeId).catch(() => undefined)
      : undefined;
    return {
      token,
      user: { id: user.id, loginId: effectiveLoginId, role: user.role, employeeId: user.employeeId },
      ...(loginSummary ? { loginSummary } : {}),
    };
  }

  private async createEmployeeLoginSummary(userId: string, employeeId: string): Promise<string> {
    const today = todayInAddisAbaba();
    const todayKey = `${String(today.year).padStart(4, "0")}-${String(today.month).padStart(2, "0")}-${String(today.day).padStart(2, "0")}`;
    const allocations = await this.database.db.select({
      usedDays: leaveAllocations.usedDays,
      expiredDays: leaveAllocations.expiredDays,
      remainingDays: leaveAllocations.remainingDays,
      status: leaveAllocations.status,
      expiresEtYear: leaveAllocations.expiresEtYear,
      expiresEtMonth: leaveAllocations.expiresEtMonth,
      expiresEtDay: leaveAllocations.expiresEtDay,
    }).from(leaveAllocations).where(eq(leaveAllocations.employeeId, employeeId));
    const usedDays = allocations.reduce((sum, row) => sum + Number(row.usedDays), 0);
    const expiredDays = allocations.reduce((sum, row) => {
      const expiry = { year: row.expiresEtYear, month: row.expiresEtMonth, day: row.expiresEtDay };
      const isPastExpiry = ethiopianToJdn(expiry) < ethiopianToJdn(today);
      return sum + Number(row.expiredDays) + (isPastExpiry && row.status === "ACTIVE" ? Number(row.remainingDays) : 0);
    }, 0);

    const credentialRows = await this.database.db.select({
      status: certificates.status,
      expiresEtYear: certificates.expiresEtYear,
      expiresEtMonth: certificates.expiresEtMonth,
      expiresEtDay: certificates.expiresEtDay,
    }).from(certificates).where(eq(certificates.employeeId, employeeId));
    const expiring = credentialRows.flatMap((row) => {
      if (!row.expiresEtYear || !row.expiresEtMonth || !row.expiresEtDay || ["ARCHIVED", "REJECTED"].includes(row.status)) return [];
      const daysRemaining = ethiopianToJdn({ year: row.expiresEtYear, month: row.expiresEtMonth, day: row.expiresEtDay }) - ethiopianToJdn(today);
      return [{ status: row.status, daysRemaining }];
    });
    const expiredCredentials = expiring.filter((row) => row.status === "EXPIRED" || row.daysRemaining < 0).length;
    const upcomingCredentials = expiring.filter((row) => row.status === "VERIFIED" && row.daysRemaining >= 0 && row.daysRemaining <= 90);
    const nearestCredentialDays = upcomingCredentials.length ? Math.min(...upcomingCredentials.map((row) => row.daysRemaining)) : null;
    const message = `Annual leave: ${usedDays.toFixed(2)} day(s) used and ${expiredDays.toFixed(2)} day(s) expired. Professional credentials: ${expiredCredentials} expired and ${upcomingCredentials.length} expiring within 90 days${nearestCredentialDays === null ? "" : `; the next expires in ${nearestCredentialDays} day(s)`}.`;

    await this.database.db.insert(notifications).values({
      recipientId: userId,
      employeeId,
      type: "LOGIN_SUMMARY",
      eventKey: `employee-login-summary:${employeeId}:${todayKey}`,
      title: "Your leave and credential summary",
      message,
      payload: { usedLeaveDays: Number(usedDays.toFixed(2)), expiredLeaveDays: Number(expiredDays.toFixed(2)), expiredCredentials, credentialsExpiringWithin90Days: upcomingCredentials.length, nearestCredentialDays },
    }).onConflictDoNothing();
    return message;
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    if (currentPassword === newPassword) throw new BadRequestException("Choose a password different from your current one.");
    const [user] = await this.database.db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user || !user.active || !(await verifyPassword(currentPassword, user.passwordHash))) throw new UnauthorizedException("Current password is incorrect.");
    const policyError = passwordPolicyError(user.role, newPassword);
    if (policyError) throw new BadRequestException(policyError);
    const passwordHash = await hashPassword(newPassword);
    await this.database.db.transaction(async (tx) => {
      await tx.update(users).set({ passwordHash, passwordChangedAt: new Date(), updatedAt: new Date() }).where(eq(users.id, user.id));
      await tx.insert(auditLogs).values({ actorId: user.id, actorRole: user.role, action: "ACCOUNT_PASSWORD_CHANGED", entityType: "user", entityId: user.id });
    });
    return { success: true };
  }

  async updateCredentials(userId: string, input: UpdateCredentialsDto) {
    const [user] = await this.database.db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user || !user.active || !(await verifyPassword(input.currentPassword, user.passwordHash))) throw new UnauthorizedException("Current password is incorrect.");
    if (input.loginId && !isAdminRole(user.role)) throw new ForbiddenException("Only administrator accounts can change their own login ID here.");
    const nextLoginId = input.loginId?.trim();
    const loginIdChanged = Boolean(nextLoginId && nextLoginId !== user.loginId);
    if (!loginIdChanged && !input.newPassword) throw new BadRequestException("Enter a new login ID or six-digit password.");
    if (input.newPassword === input.currentPassword) throw new BadRequestException("Choose a password different from your current one.");
    if (input.newPassword) {
      const policyError = passwordPolicyError(user.role, input.newPassword);
      if (policyError) throw new BadRequestException(policyError);
    }
    try {
      const [updated] = await this.database.db.transaction(async (tx) => {
        const [record] = await tx.update(users).set({
          ...(loginIdChanged ? { loginId: nextLoginId! } : {}),
          ...(input.newPassword ? { passwordHash: await hashPassword(input.newPassword), passwordChangedAt: new Date() } : {}),
          updatedAt: new Date(),
        }).where(eq(users.id, user.id)).returning({ id: users.id, loginId: users.loginId, role: users.role, employeeId: users.employeeId });
        await tx.insert(auditLogs).values({
          actorId: user.id, actorRole: user.role, action: "ACCOUNT_CREDENTIALS_UPDATED", entityType: "user", entityId: user.id,
          previousState: { loginId: user.loginId }, newState: { loginId: record.loginId, passwordChanged: Boolean(input.newPassword) },
        });
        return [record];
      });
      return { success: true, user: updated };
    } catch (error) {
      const pgError = error as { code?: string; cause?: { code?: string } };
      if ((pgError.code ?? pgError.cause?.code) === "23505") throw new BadRequestException("That login ID is already in use.");
      throw error;
    }
  }

  async regenerateOwnCredentials(userId: string) {
    const [user] = await this.database.db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user || !user.active) throw new UnauthorizedException("Account is inactive.");
    if (!isAdminRole(user.role)) throw new ForbiddenException("Only administrator accounts can regenerate their own credentials.");
    const temporaryPassword = generateTemporaryPassword(user.role);
    const passwordHash = await hashPassword(temporaryPassword);
    await this.database.db.transaction(async (tx) => {
      await tx.update(users).set({ passwordHash, passwordChangedAt: new Date(), updatedAt: new Date() }).where(eq(users.id, user.id));
      await tx.insert(auditLogs).values({
        actorId: user.id,
        actorRole: user.role,
        action: "ACCOUNT_CREDENTIALS_REGENERATED",
        entityType: "user",
        entityId: user.id,
        newState: { loginId: user.loginId, role: user.role },
      });
    });
    return { success: true, loginId: user.loginId, role: user.role, temporaryPassword };
  }
}
