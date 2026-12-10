import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  customType,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type {
  EntitlementSchedule,
  UserRole,
} from "@hayat/shared";

export const userRoleEnum = pgEnum("user_role", ["EMPLOYEE", "DEPARTMENT_HEAD", "HR_ADMIN", "ADMIN", "SUPER_ADMIN"]);
export const employmentStatusEnum = pgEnum("employment_status", ["ACTIVE", "ON_LEAVE", "SUSPENDED", "TERMINATED"]);
export const leaveRequestStatusEnum = pgEnum("leave_request_status", [
  "PENDING", "DEPARTMENT_APPROVED", "HR_APPROVED", "FINAL_APPROVED", "REJECTED", "CANCELLED", "COMPLETED",
]);
export const approvalStageEnum = pgEnum("approval_stage", ["DEPARTMENT", "HR", "FINAL"]);
export const approvalActionEnum = pgEnum("approval_action", ["APPROVED", "REJECTED"]);
export const allocationStatusEnum = pgEnum("allocation_status", ["ACTIVE", "EXPIRED"]);
export const leaveTransactionTypeEnum = pgEnum("leave_transaction_type", [
  "ENTITLEMENT", "PROPORTIONAL_ACCRUAL", "DEDUCTION", "EXPIRATION", "ADJUSTMENT", "REVERSAL", "IMPORT",
]);
export const certificateCategoryEnum = pgEnum("certificate_category", [
  "EDUCATION", "PROFESSIONAL_LICENSE", "CLINICAL_TRAINING", "FIRST_AID_NURSING_ANESTHESIA_LAB", "OTHER",
]);
export const certificateStatusEnum = pgEnum("certificate_status", ["PENDING", "VERIFIED", "REJECTED", "EXPIRED", "ARCHIVED"]);
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });
export const notificationTypeEnum = pgEnum("notification_type", [
  "LEAVE_EXPIRATION", "CERTIFICATE_EXPIRATION", "LEAVE_REQUEST", "APPROVAL_UPDATE", "SYSTEM", "LOGIN_SUMMARY",
]);
export const importStatusEnum = pgEnum("import_status", ["PREVIEW", "COMMITTED", "ABORTED"]);

export const departments = pgTable("departments", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull().unique(),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const employees = pgTable("employees", {
  id: uuid("id").defaultRandom().primaryKey(),
  employeeId: text("employee_id").notNull().unique(),
  fullName: text("full_name").notNull(),
  gender: text("gender").notNull(),
  employmentDate: date("employment_date", { mode: "string" }).notNull(),
  employmentEtYear: integer("employment_et_year").notNull(),
  employmentEtMonth: integer("employment_et_month").notNull(),
  employmentEtDay: integer("employment_et_day").notNull(),
  departmentId: uuid("department_id").notNull().references(() => departments.id),
  profession: text("profession").notNull(),
  education: text("education"),
  specialization: text("specialization"),
  telephone: text("telephone"),
  employmentStatus: employmentStatusEnum("employment_status").notNull().default("ACTIVE"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
}, (table) => [
  index("employees_department_idx").on(table.departmentId),
  index("employees_full_name_idx").on(table.fullName),
  check("employees_et_month_check", sql`${table.employmentEtMonth} BETWEEN 1 AND 13`),
  check("employees_et_day_check", sql`${table.employmentEtDay} BETWEEN 1 AND 30`),
]);

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  loginId: text("login_id").notNull(),
  passwordHash: text("password_hash").notNull(),
  role: userRoleEnum("role").notNull(),
  employeeId: uuid("employee_id").references(() => employees.id),
  active: boolean("active").notNull().default(true),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  passwordChangedAt: timestamp("password_changed_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("users_login_id_lower_unique").on(sql`lower(${table.loginId})`),
  uniqueIndex("users_employee_unique").on(table.employeeId),
]);

export const leavePolicies = pgTable("leave_policies", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull().default("Hospital Annual Leave Policy"),
  active: boolean("active").notNull().default(false),
  entitlementSchedule: text("entitlement_schedule").$type<EntitlementSchedule>().notNull().default("PROGRESSIVE_16_17_18"),
  firstYearEntitlement: numeric("first_year_entitlement", { precision: 8, scale: 2 }).notNull().default("16.00"),
  expirationYears: integer("expiration_years").notNull().default(2),
  weeklyRestDays: jsonb("weekly_rest_days").$type<number[]>().notNull().default([0, 6]),
  approvalStages: jsonb("approval_stages").$type<("DEPARTMENT" | "HR" | "FINAL")[]>().notNull().default(["DEPARTMENT", "HR", "FINAL"]),
  effectiveEtYear: integer("effective_et_year").notNull().default(2019),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("leave_policies_single_active_idx").on(table.active).where(sql`${table.active} = true`),
  check("leave_policies_expiration_check", sql`${table.expirationYears} BETWEEN 1 AND 10`),
]);

export const leaveHolidays = pgTable("leave_holidays", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  date: date("date", { mode: "string" }).notNull(),
  etYear: integer("et_year").notNull(),
  etMonth: integer("et_month").notNull(),
  etDay: integer("et_day").notNull(),
  active: boolean("active").notNull().default(true),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("leave_holidays_date_name_unique").on(table.date, table.name),
  index("leave_holidays_date_idx").on(table.date),
]);

export const leaveAllocations = pgTable("leave_allocations", {
  id: uuid("id").defaultRandom().primaryKey(),
  employeeId: uuid("employee_id").notNull().references(() => employees.id),
  serviceYear: integer("service_year").notNull(),
  etEntitlementYear: integer("et_entitlement_year").notNull(),
  earnedDate: date("earned_date", { mode: "string" }).notNull(),
  earnedEtYear: integer("earned_et_year").notNull(),
  earnedEtMonth: integer("earned_et_month").notNull(),
  earnedEtDay: integer("earned_et_day").notNull(),
  originalDays: numeric("original_days", { precision: 8, scale: 2 }).notNull(),
  adjustedDays: numeric("adjusted_days", { precision: 8, scale: 2 }).notNull().default("0.00"),
  usedDays: numeric("used_days", { precision: 8, scale: 2 }).notNull().default("0.00"),
  expiredDays: numeric("expired_days", { precision: 8, scale: 2 }).notNull().default("0.00"),
  remainingDays: numeric("remaining_days", { precision: 8, scale: 2 }).notNull(),
  expiresOn: date("expires_on", { mode: "string" }).notNull(),
  expiresEtYear: integer("expires_et_year").notNull(),
  expiresEtMonth: integer("expires_et_month").notNull(),
  expiresEtDay: integer("expires_et_day").notNull(),
  status: allocationStatusEnum("status").notNull().default("ACTIVE"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("leave_allocations_employee_service_year_unique").on(table.employeeId, table.serviceYear),
  index("leave_allocations_fifo_idx").on(table.employeeId, table.earnedDate, table.expiresOn),
  check("leave_allocations_service_year_check", sql`${table.serviceYear} >= 1`),
  check("leave_allocations_nonnegative_check", sql`${table.originalDays} >= 0 AND ${table.usedDays} >= 0 AND ${table.expiredDays} >= 0 AND ${table.remainingDays} >= 0`),
  check("leave_allocations_balance_check", sql`${table.remainingDays} = ${table.originalDays} + ${table.adjustedDays} - ${table.usedDays} - ${table.expiredDays}`),
]);

export const leaveRequests = pgTable("leave_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  employeeId: uuid("employee_id").notNull().references(() => employees.id),
  startDate: date("start_date", { mode: "string" }).notNull(),
  startEtYear: integer("start_et_year").notNull(),
  startEtMonth: integer("start_et_month").notNull(),
  startEtDay: integer("start_et_day").notNull(),
  returnDate: date("return_date", { mode: "string" }).notNull(),
  returnEtYear: integer("return_et_year").notNull(),
  returnEtMonth: integer("return_et_month").notNull(),
  returnEtDay: integer("return_et_day").notNull(),
  requestedDays: numeric("requested_days", { precision: 8, scale: 2 }).notNull(),
  approvalStages: jsonb("approval_stages").$type<("DEPARTMENT" | "HR" | "FINAL")[]>().notNull().default(["DEPARTMENT", "HR", "FINAL"]),
  reason: text("reason").notNull(),
  status: leaveRequestStatusEnum("status").notNull().default("PENDING"),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
  deductedAt: timestamp("deducted_at", { withTimezone: true }),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("leave_requests_employee_status_idx").on(table.employeeId, table.status),
  index("leave_requests_start_date_idx").on(table.startDate, table.status),
  check("leave_requests_days_positive_check", sql`${table.requestedDays} > 0`),
  check("leave_requests_date_range_check", sql`${table.returnDate} >= ${table.startDate}`),
]);

export const leaveRequestApprovals = pgTable("leave_request_approvals", {
  id: uuid("id").defaultRandom().primaryKey(),
  requestId: uuid("request_id").notNull().references(() => leaveRequests.id),
  stage: approvalStageEnum("stage").notNull(),
  action: approvalActionEnum("action").notNull(),
  reviewerId: uuid("reviewer_id").notNull().references(() => users.id),
  remarks: text("remarks"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("leave_request_approvals_request_idx").on(table.requestId, table.createdAt),
  uniqueIndex("leave_request_approvals_request_stage_unique").on(table.requestId, table.stage),
]);

export const leaveReservations = pgTable("leave_reservations", {
  id: uuid("id").defaultRandom().primaryKey(),
  requestId: uuid("request_id").notNull().references(() => leaveRequests.id),
  allocationId: uuid("allocation_id").notNull().references(() => leaveAllocations.id),
  days: numeric("days", { precision: 8, scale: 2 }).notNull(),
  status: text("status").notNull().default("RESERVED"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("leave_reservations_request_allocation_unique").on(table.requestId, table.allocationId),
  index("leave_reservations_status_idx").on(table.status, table.requestId),
  check("leave_reservations_days_positive_check", sql`${table.days} > 0`),
]);

export const leaveDeductions = pgTable("leave_deductions", {
  id: uuid("id").defaultRandom().primaryKey(),
  requestId: uuid("request_id").notNull().references(() => leaveRequests.id),
  allocationId: uuid("allocation_id").notNull().references(() => leaveAllocations.id),
  days: numeric("days", { precision: 8, scale: 2 }).notNull(),
  reversedDays: numeric("reversed_days", { precision: 8, scale: 2 }).notNull().default("0.00"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("leave_deductions_request_allocation_unique").on(table.requestId, table.allocationId),
  check("leave_deductions_days_check", sql`${table.days} > 0 AND ${table.reversedDays} BETWEEN 0 AND ${table.days}`),
]);

export const leaveTransactions = pgTable("leave_transactions", {
  id: uuid("id").defaultRandom().primaryKey(),
  allocationId: uuid("allocation_id").references(() => leaveAllocations.id),
  employeeId: uuid("employee_id").notNull().references(() => employees.id),
  requestId: uuid("request_id").references(() => leaveRequests.id),
  type: leaveTransactionTypeEnum("type").notNull(),
  amountDays: numeric("amount_days", { precision: 8, scale: 2 }).notNull(),
  reason: text("reason").notNull(),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  actorId: uuid("actor_id").references(() => users.id),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("leave_transactions_employee_time_idx").on(table.employeeId, table.createdAt),
  index("leave_transactions_allocation_idx").on(table.allocationId, table.createdAt),
]);

export const certificates = pgTable("certificates", {
  id: uuid("id").defaultRandom().primaryKey(),
  employeeId: uuid("employee_id").notNull().references(() => employees.id),
  certificateName: text("certificate_name").notNull(),
  category: certificateCategoryEnum("category").notNull(),
  qualificationTitle: text("qualification_title").notNull(),
  issuingInstitution: text("issuing_institution").notNull(),
  issuingAuthority: text("issuing_authority").notNull(),
  certificateNumber: text("certificate_number").notNull(),
  issueDate: date("issue_date", { mode: "string" }).notNull(),
  issueEtYear: integer("issue_et_year").notNull(),
  issueEtMonth: integer("issue_et_month").notNull(),
  issueEtDay: integer("issue_et_day").notNull(),
  expiresOn: date("expires_on", { mode: "string" }),
  expiresEtYear: integer("expires_et_year"),
  expiresEtMonth: integer("expires_et_month"),
  expiresEtDay: integer("expires_et_day"),
  status: certificateStatusEnum("status").notNull().default("PENDING"),
  remarks: text("remarks"),
  storageBackend: text("storage_backend").notNull().default("R2"),
  fileData: bytea("file_data"),
  objectKey: text("object_key").notNull(),
  originalFileName: text("original_file_name").notNull(),
  mimeType: text("mime_type").notNull(),
  fileSize: integer("file_size").notNull(),
  sha256: text("sha256").notNull(),
  supersedesId: uuid("supersedes_id"),
  verifiedBy: uuid("verified_by").references(() => users.id),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("certificates_employee_status_idx").on(table.employeeId, table.status),
  index("certificates_expiry_idx").on(table.expiresOn, table.status),
  uniqueIndex("certificates_object_key_unique").on(table.objectKey),
  check("certificates_file_size_check", sql`${table.fileSize} > 0`),
  check("certificates_storage_backend_check", sql`${table.storageBackend} IN ('R2', 'DATABASE')`),
  check("certificates_storage_data_check", sql`
    (${table.storageBackend} = 'R2' AND ${table.fileData} IS NULL)
    OR (${table.storageBackend} = 'DATABASE' AND ${table.fileData} IS NOT NULL)
  `),
  check("certificates_expiry_components_check", sql`
    (${table.expiresOn} IS NULL AND ${table.expiresEtYear} IS NULL AND ${table.expiresEtMonth} IS NULL AND ${table.expiresEtDay} IS NULL)
    OR (${table.expiresOn} IS NOT NULL AND ${table.expiresEtYear} IS NOT NULL AND ${table.expiresEtMonth} BETWEEN 1 AND 13 AND ${table.expiresEtDay} BETWEEN 1 AND 30)
  `),
]);

export const notifications = pgTable("notifications", {
  id: uuid("id").defaultRandom().primaryKey(),
  recipientId: uuid("recipient_id").notNull().references(() => users.id),
  employeeId: uuid("employee_id").references(() => employees.id),
  type: notificationTypeEnum("type").notNull(),
  eventKey: text("event_key").notNull().unique(),
  title: text("title").notNull(),
  message: text("message").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
  readAt: timestamp("read_at", { withTimezone: true }),
  dismissedAt: timestamp("dismissed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("notifications_recipient_created_idx").on(table.recipientId, table.createdAt),
  index("notifications_unread_idx").on(table.recipientId, table.readAt, table.dismissedAt),
]);

export const auditLogs = pgTable("audit_logs", {
  id: uuid("id").defaultRandom().primaryKey(),
  actorId: uuid("actor_id").references(() => users.id),
  actorRole: userRoleEnum("actor_role"),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  previousState: jsonb("previous_state").$type<Record<string, unknown> | null>(),
  newState: jsonb("new_state").$type<Record<string, unknown> | null>(),
  reason: text("reason"),
  requestId: text("request_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("audit_logs_entity_idx").on(table.entityType, table.entityId, table.createdAt),
  index("audit_logs_actor_idx").on(table.actorId, table.createdAt),
]);

export const importBatches = pgTable("import_batches", {
  id: uuid("id").defaultRandom().primaryKey(),
  type: text("type").notNull(),
  status: importStatusEnum("status").notNull().default("PREVIEW"),
  fileName: text("file_name").notNull(),
  preview: jsonb("preview").$type<Record<string, unknown>>().notNull(),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  committedAt: timestamp("committed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("import_batches_user_created_idx").on(table.createdBy, table.createdAt)]);

export const importRows = pgTable("import_rows", {
  id: uuid("id").defaultRandom().primaryKey(),
  batchId: uuid("batch_id").notNull().references(() => importBatches.id),
  rowNumber: integer("row_number").notNull(),
  rowData: jsonb("row_data").$type<Record<string, unknown>>().notNull(),
  errors: jsonb("errors").$type<string[]>().notNull().default([]),
  reconciliation: jsonb("reconciliation").$type<Record<string, unknown> | null>(),
  committedEntityId: uuid("committed_entity_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("import_rows_batch_row_unique").on(table.batchId, table.rowNumber),
  index("import_rows_batch_idx").on(table.batchId),
]);

export const processedJobs = pgTable("processed_jobs", {
  id: uuid("id").defaultRandom().primaryKey(),
  jobKey: text("job_key").notNull().unique(),
  jobName: text("job_name").notNull(),
  processedAt: timestamp("processed_at", { withTimezone: true }).notNull().defaultNow(),
});

export const contactMethodEnum = pgEnum("contact_method", ["TELEGRAM", "EMAIL"]);
export const resetRequestStatusEnum = pgEnum("reset_request_status", ["PENDING", "APPROVED", "REJECTED", "COMPLETED"]);

export const passwordResetRequests = pgTable("password_reset_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  employeeId: uuid("employee_id").notNull().references(() => employees.id),
  contactMethod: contactMethodEnum("contact_method").notNull(),
  contactAddress: text("contact_address").notNull(),
  status: resetRequestStatusEnum("status").notNull().default("PENDING"),
  newPassword: text("new_password"),
  passwordGeneratedAt: timestamp("password_generated_at", { withTimezone: true }),
  requestedBy: uuid("requested_by").notNull().references(() => users.id),
  reviewedBy: uuid("reviewed_by").references(() => users.id),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  remarks: text("remarks"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("password_reset_requests_employee_status_idx").on(table.employeeId, table.status),
  index("password_reset_requests_status_created_idx").on(table.status, table.createdAt),
]);

export type UserRecord = typeof users.$inferSelect & { role: UserRole };
export type NewEmployee = typeof employees.$inferInsert;
export type NewCertificate = typeof certificates.$inferInsert;
