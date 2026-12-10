import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { asc, eq } from "drizzle-orm";
import { auditLogs, employees, users } from "@hayat/database";
import type { ActorContext, UserRole } from "@hayat/shared";
import { DatabaseService } from "../../database/database.module.js";
import { hashPassword } from "../../common/password.js";
import { generateTemporaryPassword, passwordPolicyError } from "../../common/password-policy.js";
import type { CreateAccountDto, UpdateAccountDto } from "./accounts.dto.js";

@Injectable()
export class AccountsService {
  constructor(private readonly database: DatabaseService) {}

  list() {
    return this.database.db.select({ id: users.id, loginId: users.loginId, role: users.role, employeeId: users.employeeId, employeeNumber: employees.employeeId, employeeName: employees.fullName, active: users.active, lastLoginAt: users.lastLoginAt, createdAt: users.createdAt }).from(users).leftJoin(employees, eq(users.employeeId, employees.id)).orderBy(asc(users.loginId)).limit(1000);
  }

  async nextLoginId(role: UserRole) {
    const prefix = role === "SUPER_ADMIN" ? "HH/SUPER/" : (role === "ADMIN" || role === "HR_ADMIN") ? "HH/ADMIN/" : "HH/EMP/";
    const existing = await this.database.db.select({ loginId: users.loginId }).from(users);
    let maxNum = 0;
    for (const row of existing) {
      if (!row.loginId.startsWith(prefix)) continue;
      const match = row.loginId.slice(prefix.length).match(/^(\d+)$/);
      if (match) maxNum = Math.max(maxNum, Number(match[1]));
    }
    const nextNum = maxNum + 1;
    const loginId = `${prefix}${String(nextNum).padStart(3, "0")}`;
    return { loginId };
  }

  async create(input: CreateAccountDto, actor: ActorContext) {
    // Only SUPER_ADMIN can create another SUPER_ADMIN, and only if none exists
    if (input.role === "SUPER_ADMIN") {
      if (actor.role !== "SUPER_ADMIN") throw new BadRequestException("Only a Super Admin can provision another Super Admin account.");
      const existingSuperAdmins = await this.database.db.select({ id: users.id }).from(users).where(eq(users.role, "SUPER_ADMIN"));
      if (existingSuperAdmins.length > 0) throw new BadRequestException("A Super Admin account already exists. The system allows only one Super Admin.");
    }
    // Only SUPER_ADMIN can create ADMIN accounts
    if (input.role === "ADMIN" && actor.role !== "SUPER_ADMIN") throw new BadRequestException("Only a Super Admin can provision an Admin account.");
    // ADMIN cannot create other ADMIN or SUPER_ADMIN accounts
    if (["SUPER_ADMIN", "ADMIN"].includes(input.role) && actor.role === "ADMIN") throw new BadRequestException("Admins cannot create other admin accounts.");
    const passwordError = passwordPolicyError(input.role, input.temporaryPassword);
    if (passwordError) throw new BadRequestException(passwordError);
    if (["EMPLOYEE", "DEPARTMENT_HEAD"].includes(input.role) && !input.employeeId) throw new BadRequestException("Employee and department head accounts must link to an employee record.");
    let employeeNumber: string | null = null;
    if (input.employeeId) {
      const [employee] = await this.database.db.select({ id: employees.id, employeeNumber: employees.employeeId }).from(employees).where(eq(employees.id, input.employeeId)).limit(1);
      if (!employee) throw new BadRequestException("The selected employee record does not exist.");
      employeeNumber = employee.employeeNumber;
    }
    const resolvedLoginId = input.loginId?.trim() || employeeNumber;
    if (!resolvedLoginId) throw new BadRequestException("Enter a Login ID for this administrator account.");
    try {
      return await this.database.db.transaction(async (tx) => {
        const [created] = await tx.insert(users).values({ loginId: resolvedLoginId, passwordHash: await hashPassword(input.temporaryPassword), role: input.role, employeeId: input.employeeId ?? null }).returning({ id: users.id, loginId: users.loginId, role: users.role, employeeId: users.employeeId, active: users.active, createdAt: users.createdAt });
        await tx.insert(auditLogs).values({ actorId: actor.userId, actorRole: actor.role, action: "ACCOUNT_CREATED", entityType: "user", entityId: created.id, newState: { loginId: created.loginId, role: created.role, employeeId: created.employeeId } });
        return created;
      });
    } catch (error) {
      const pgError = (error as { code?: string; constraint?: string; cause?: { code?: string; constraint?: string } });
      const code = pgError.code ?? pgError.cause?.code;
      const constraint = pgError.constraint ?? pgError.cause?.constraint;
      if (code === "23505") {
        if (constraint === "users_employee_unique") throw new BadRequestException("This employee already has a portal account. Use Manage on their existing account instead.");
        if (constraint === "users_login_id_lower_unique") throw new BadRequestException("An account already uses this Login ID.");
        throw new BadRequestException("An account already uses this Login ID or employee record.");
      }
      throw error;
    }
  }

  async update(id: string, input: UpdateAccountDto, actor: ActorContext) {
    const [existing] = await this.database.db.select().from(users).where(eq(users.id, id)).limit(1);
    if (!existing) throw new NotFoundException("Account not found.");
    if (input.role === "SUPER_ADMIN" && actor.role !== "SUPER_ADMIN") throw new BadRequestException("Only a Super Admin can grant the Super Admin role.");
    if (input.role === "ADMIN" && actor.role !== "SUPER_ADMIN") throw new BadRequestException("Only a Super Admin can grant the Admin role.");
    if (existing.role === "SUPER_ADMIN" && actor.role !== "SUPER_ADMIN") throw new BadRequestException("Only a Super Admin can manage another Super Admin account.");
    if (["SUPER_ADMIN", "ADMIN"].includes(input.role || existing.role) && actor.role === "ADMIN") throw new BadRequestException("Admins cannot manage other admin accounts.");
    const effectiveRole = input.role ?? existing.role;
    if ((input.role && input.role !== existing.role) && !input.temporaryPassword) throw new BadRequestException("Set a new password when changing an account’s role so it meets that role’s password policy.");
    if (input.temporaryPassword) {
      const passwordError = passwordPolicyError(effectiveRole, input.temporaryPassword);
      if (passwordError) throw new BadRequestException(passwordError);
    }
    if (effectiveRole === "EMPLOYEE" || effectiveRole === "DEPARTMENT_HEAD") {
      if (!existing.employeeId) throw new BadRequestException("Link an employee record before assigning this role.");
    }
    const [updated] = await this.database.db.update(users).set({ ...(input.role ? { role: input.role } : {}), ...(input.temporaryPassword ? { passwordHash: await hashPassword(input.temporaryPassword), passwordChangedAt: new Date() } : {}), updatedAt: new Date() }).where(eq(users.id, id)).returning({ id: users.id, loginId: users.loginId, role: users.role, employeeId: users.employeeId, active: users.active });
    await this.database.db.insert(auditLogs).values({ actorId: actor.userId, actorRole: actor.role, action: input.temporaryPassword ? "ACCOUNT_PASSWORD_RESET" : "ACCOUNT_ROLE_UPDATED", entityType: "user", entityId: id, previousState: { role: existing.role }, newState: { role: updated.role } });
    return updated;
  }

  async setActive(id: string, active: boolean, actor: ActorContext) {
    if (id === actor.userId && !active) throw new BadRequestException("You cannot deactivate your own account.");
    const [existing] = await this.database.db.select({ role: users.role }).from(users).where(eq(users.id, id)).limit(1);
    if (!existing) throw new NotFoundException("Account not found.");
    if (existing.role === "SUPER_ADMIN" && actor.role !== "SUPER_ADMIN") throw new BadRequestException("Only a Super Admin can manage another Super Admin account.");
    if (["SUPER_ADMIN", "ADMIN"].includes(existing.role) && actor.role === "ADMIN") throw new BadRequestException("Admins cannot manage other admin accounts.");
    const [updated] = await this.database.db.update(users).set({ active, updatedAt: new Date() }).where(eq(users.id, id)).returning({ id: users.id, loginId: users.loginId, role: users.role, active: users.active });
    if (!updated) throw new NotFoundException("Account not found.");
    await this.database.db.insert(auditLogs).values({ actorId: actor.userId, actorRole: actor.role, action: active ? "ACCOUNT_ACTIVATED" : "ACCOUNT_DEACTIVATED", entityType: "user", entityId: id, newState: { active } });
    return updated;
  }

  async regeneratePassword(id: string, actor: ActorContext) {
    const [existing] = await this.database.db.select({ id: users.id, loginId: users.loginId, role: users.role }).from(users).where(eq(users.id, id)).limit(1);
    if (!existing) throw new NotFoundException("Account not found.");
    if (existing.role === "SUPER_ADMIN" && actor.role !== "SUPER_ADMIN") {
      throw new BadRequestException("Only a Super Admin can manage another Super Admin account.");
    }
    if (["SUPER_ADMIN", "ADMIN"].includes(existing.role) && actor.role === "ADMIN") throw new BadRequestException("Admins cannot manage other admin accounts.");
    const temporaryPassword = generateTemporaryPassword(existing.role);
    const passwordHash = await hashPassword(temporaryPassword);
    await this.database.db.transaction(async (tx) => {
      await tx.update(users).set({ passwordHash, passwordChangedAt: new Date(), updatedAt: new Date() }).where(eq(users.id, id));
      await tx.insert(auditLogs).values({
        actorId: actor.userId,
        actorRole: actor.role,
        action: "ACCOUNT_PASSWORD_REGENERATED",
        entityType: "user",
        entityId: id,
        newState: { loginId: existing.loginId, role: existing.role },
      });
    });
    return { id: existing.id, loginId: existing.loginId, role: existing.role, temporaryPassword };
  }
}
