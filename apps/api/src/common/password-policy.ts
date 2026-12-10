import { randomInt } from "node:crypto";
import type { UserRole } from "@hayat/shared";

export const isAdminRole = (role: UserRole): boolean => role === "HR_ADMIN" || role === "SUPER_ADMIN";

export function passwordPolicyError(_role: UserRole, password: string): string | null {
  return /^\d{6}$/.test(password) ? null : "Passwords must contain exactly six digits.";
}

export function generateTemporaryPassword(_role: UserRole): string {
  return String(randomInt(100_000, 1_000_000));
}
