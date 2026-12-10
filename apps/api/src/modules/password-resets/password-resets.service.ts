import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { isEmail } from "class-validator";
import { and, desc, eq, or } from "drizzle-orm";
import { auditLogs, employees, passwordResetRequests, users } from "@hayat/database";
import type { ActorContext } from "@hayat/shared";
import { DatabaseService } from "../../database/database.module.js";
import { hashPassword } from "../../common/password.js";
import { generateTemporaryPassword } from "../../common/password-policy.js";
import type { ReviewResetRequestDto, SubmitResetRequestDto } from "./password-resets.dto.js";

@Injectable()
export class PasswordResetsService {
  constructor(private readonly database: DatabaseService) {}

  async submitRequest(input: SubmitResetRequestDto) {
    const contactAddress = input.contactAddress.trim();
    if (input.contactMethod === "EMAIL" && !isEmail(contactAddress)) throw new BadRequestException("Enter a valid email address.");
    if (input.contactMethod === "TELEGRAM" && !/^@?[A-Za-z0-9_]{5,32}$/.test(contactAddress)) throw new BadRequestException("Enter a valid Telegram username (5–32 letters, numbers, or underscores).");
    const [employee] = await this.database.db.select({ id: employees.id, fullName: employees.fullName }).from(employees).where(eq(employees.employeeId, input.employeeId)).limit(1);
    if (!employee) {
      return { success: true, message: "If your employee ID is valid, your request has been submitted for review." };
    }
    const [existingUser] = await this.database.db.select({ id: users.id }).from(users).where(eq(users.employeeId, employee.id)).limit(1);
    if (!existingUser) {
      return { success: true, message: "If your employee ID is valid, your request has been submitted for review." };
    }
    const [existingPending] = await this.database.db.select({ id: passwordResetRequests.id }).from(passwordResetRequests).where(and(eq(passwordResetRequests.employeeId, employee.id), eq(passwordResetRequests.status, "PENDING"))).limit(1);
    if (existingPending) {
      return { success: true, message: "A reset request is already pending. Please wait for administrator review." };
    }
    await this.database.db.insert(passwordResetRequests).values({
      employeeId: employee.id,
      contactMethod: input.contactMethod,
      contactAddress,
      status: "PENDING",
      requestedBy: existingUser.id,
    });
    return { success: true, message: "Your request has been submitted for review." };
  }

  async listRequests(actor: ActorContext) {
    return this.database.db.select({
      id: passwordResetRequests.id,
      employeeId: employees.employeeId,
      employeeName: employees.fullName,
      contactMethod: passwordResetRequests.contactMethod,
      contactAddress: passwordResetRequests.contactAddress,
      status: passwordResetRequests.status,
      createdAt: passwordResetRequests.createdAt,
      reviewedAt: passwordResetRequests.reviewedAt,
    }).from(passwordResetRequests).innerJoin(employees, eq(passwordResetRequests.employeeId, employees.id)).orderBy(desc(passwordResetRequests.createdAt)).limit(100);
  }

  async reviewRequest(id: string, input: ReviewResetRequestDto, actor: ActorContext) {
    const [request] = await this.database.db.select({ id: passwordResetRequests.id, status: passwordResetRequests.status, employeeId: passwordResetRequests.employeeId }).from(passwordResetRequests).where(eq(passwordResetRequests.id, id)).limit(1);
    if (!request) throw new NotFoundException("Reset request not found.");
    if (request.status !== "PENDING") throw new BadRequestException("This request has already been reviewed.");
    await this.database.db.transaction(async (tx) => {
      await tx.update(passwordResetRequests).set({
        status: input.status,
        reviewedBy: actor.userId,
        reviewedAt: new Date(),
        remarks: input.remarks ?? null,
        updatedAt: new Date(),
      }).where(eq(passwordResetRequests.id, id));
      await tx.insert(auditLogs).values({
        actorId: actor.userId,
        actorRole: actor.role,
        action: input.status === "APPROVED" ? "PASSWORD_RESET_APPROVED" : "PASSWORD_RESET_REJECTED",
        entityType: "password_reset_request",
        entityId: id,
        newState: { status: input.status, remarks: input.remarks },
      });
    });
    return { success: true, message: `Request ${input.status.toLowerCase()}.` };
  }

  async generatePassword(id: string, actor: ActorContext) {
    const [request] = await this.database.db.select({ id: passwordResetRequests.id, status: passwordResetRequests.status, employeeId: passwordResetRequests.employeeId }).from(passwordResetRequests).where(eq(passwordResetRequests.id, id)).limit(1);
    if (!request) throw new NotFoundException("Reset request not found.");
    if (request.status !== "APPROVED") throw new BadRequestException("Request must be approved before generating a password.");
    const [user] = await this.database.db.select({ id: users.id, role: users.role }).from(users).where(eq(users.employeeId, request.employeeId)).limit(1);
    if (!user) throw new BadRequestException("No account found for this employee.");
    const temporaryPassword = generateTemporaryPassword(user.role);
    const passwordHash = await hashPassword(temporaryPassword);
    await this.database.db.transaction(async (tx) => {
      await tx.update(users).set({ passwordHash, passwordChangedAt: new Date(), updatedAt: new Date() }).where(eq(users.id, user.id));
      await tx.update(passwordResetRequests).set({ passwordGeneratedAt: new Date(), updatedAt: new Date() }).where(eq(passwordResetRequests.id, id));
      await tx.insert(auditLogs).values({
        actorId: actor.userId,
        actorRole: actor.role,
        action: "PASSWORD_RESET_GENERATED",
        entityType: "password_reset_request",
        entityId: id,
        newState: { userId: user.id },
      });
    });
    return { temporaryPassword };
  }

  async markSent(id: string, actor: ActorContext) {
    const [request] = await this.database.db.select({ id: passwordResetRequests.id, status: passwordResetRequests.status, passwordGeneratedAt: passwordResetRequests.passwordGeneratedAt }).from(passwordResetRequests).where(eq(passwordResetRequests.id, id)).limit(1);
    if (!request) throw new NotFoundException("Reset request not found.");
    if (request.status !== "APPROVED") throw new BadRequestException("Only an approved reset request can be marked as sent.");
    if (!request.passwordGeneratedAt) throw new BadRequestException("Generate a password before marking as sent.");
    await this.database.db.transaction(async (tx) => {
      await tx.update(passwordResetRequests).set({ status: "COMPLETED", sentAt: new Date(), updatedAt: new Date() }).where(eq(passwordResetRequests.id, id));
      await tx.insert(auditLogs).values({
        actorId: actor.userId,
        actorRole: actor.role,
        action: "PASSWORD_RESET_SENT",
        entityType: "password_reset_request",
        entityId: id,
      });
    });
    return { success: true, message: "Request marked as completed." };
  }
}
