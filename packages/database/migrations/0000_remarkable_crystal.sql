CREATE TYPE "public"."allocation_status" AS ENUM('ACTIVE', 'EXPIRED');--> statement-breakpoint
CREATE TYPE "public"."approval_action" AS ENUM('APPROVED', 'REJECTED');--> statement-breakpoint
CREATE TYPE "public"."approval_stage" AS ENUM('DEPARTMENT', 'HR', 'FINAL');--> statement-breakpoint
CREATE TYPE "public"."certificate_category" AS ENUM('EDUCATION', 'PROFESSIONAL_LICENSE', 'CLINICAL_TRAINING', 'FIRST_AID_NURSING_ANESTHESIA_LAB', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."certificate_status" AS ENUM('PENDING', 'VERIFIED', 'REJECTED', 'EXPIRED', 'ARCHIVED');--> statement-breakpoint
CREATE TYPE "public"."employment_status" AS ENUM('ACTIVE', 'ON_LEAVE', 'SUSPENDED', 'TERMINATED');--> statement-breakpoint
CREATE TYPE "public"."import_status" AS ENUM('PREVIEW', 'COMMITTED', 'ABORTED');--> statement-breakpoint
CREATE TYPE "public"."leave_request_status" AS ENUM('PENDING', 'DEPARTMENT_APPROVED', 'HR_APPROVED', 'FINAL_APPROVED', 'REJECTED', 'CANCELLED', 'COMPLETED');--> statement-breakpoint
CREATE TYPE "public"."leave_transaction_type" AS ENUM('ENTITLEMENT', 'PROPORTIONAL_ACCRUAL', 'DEDUCTION', 'EXPIRATION', 'ADJUSTMENT', 'REVERSAL', 'IMPORT');--> statement-breakpoint
CREATE TYPE "public"."notification_type" AS ENUM('LEAVE_EXPIRATION', 'CERTIFICATE_EXPIRATION', 'LEAVE_REQUEST', 'APPROVAL_UPDATE', 'SYSTEM');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('EMPLOYEE', 'DEPARTMENT_HEAD', 'HR_ADMIN', 'SUPER_ADMIN');--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_id" uuid,
	"actor_role" "user_role",
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"previous_state" jsonb,
	"new_state" jsonb,
	"reason" text,
	"request_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "certificates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"employee_id" uuid NOT NULL,
	"certificate_name" text NOT NULL,
	"category" "certificate_category" NOT NULL,
	"qualification_title" text NOT NULL,
	"issuing_institution" text NOT NULL,
	"issuing_authority" text NOT NULL,
	"certificate_number" text NOT NULL,
	"issue_date" date NOT NULL,
	"issue_et_year" integer NOT NULL,
	"issue_et_month" integer NOT NULL,
	"issue_et_day" integer NOT NULL,
	"expires_on" date,
	"expires_et_year" integer,
	"expires_et_month" integer,
	"expires_et_day" integer,
	"status" "certificate_status" DEFAULT 'PENDING' NOT NULL,
	"remarks" text,
	"object_key" text NOT NULL,
	"original_file_name" text NOT NULL,
	"mime_type" text NOT NULL,
	"file_size" integer NOT NULL,
	"sha256" text NOT NULL,
	"supersedes_id" uuid,
	"verified_by" uuid,
	"verified_at" timestamp with time zone,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "certificates_file_size_check" CHECK ("certificates"."file_size" > 0),
	CONSTRAINT "certificates_expiry_components_check" CHECK (
    ("certificates"."expires_on" IS NULL AND "certificates"."expires_et_year" IS NULL AND "certificates"."expires_et_month" IS NULL AND "certificates"."expires_et_day" IS NULL)
    OR ("certificates"."expires_on" IS NOT NULL AND "certificates"."expires_et_year" IS NOT NULL AND "certificates"."expires_et_month" BETWEEN 1 AND 13 AND "certificates"."expires_et_day" BETWEEN 1 AND 30)
  )
);
--> statement-breakpoint
CREATE TABLE "departments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "departments_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "employees" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"employee_id" text NOT NULL,
	"full_name" text NOT NULL,
	"gender" text NOT NULL,
	"employment_date" date NOT NULL,
	"employment_et_year" integer NOT NULL,
	"employment_et_month" integer NOT NULL,
	"employment_et_day" integer NOT NULL,
	"department_id" uuid NOT NULL,
	"profession" text NOT NULL,
	"education" text,
	"specialization" text,
	"telephone" text,
	"employment_status" "employment_status" DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "employees_employee_id_unique" UNIQUE("employee_id"),
	CONSTRAINT "employees_et_month_check" CHECK ("employees"."employment_et_month" BETWEEN 1 AND 13),
	CONSTRAINT "employees_et_day_check" CHECK ("employees"."employment_et_day" BETWEEN 1 AND 30)
);
--> statement-breakpoint
CREATE TABLE "import_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" text NOT NULL,
	"status" "import_status" DEFAULT 'PREVIEW' NOT NULL,
	"file_name" text NOT NULL,
	"preview" jsonb NOT NULL,
	"created_by" uuid NOT NULL,
	"committed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "import_rows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"batch_id" uuid NOT NULL,
	"row_number" integer NOT NULL,
	"row_data" jsonb NOT NULL,
	"errors" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"reconciliation" jsonb,
	"committed_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "leave_allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"employee_id" uuid NOT NULL,
	"service_year" integer NOT NULL,
	"et_entitlement_year" integer NOT NULL,
	"earned_date" date NOT NULL,
	"earned_et_year" integer NOT NULL,
	"earned_et_month" integer NOT NULL,
	"earned_et_day" integer NOT NULL,
	"original_days" numeric(8, 2) NOT NULL,
	"used_days" numeric(8, 2) DEFAULT '0.00' NOT NULL,
	"expired_days" numeric(8, 2) DEFAULT '0.00' NOT NULL,
	"remaining_days" numeric(8, 2) NOT NULL,
	"expires_on" date NOT NULL,
	"expires_et_year" integer NOT NULL,
	"expires_et_month" integer NOT NULL,
	"expires_et_day" integer NOT NULL,
	"status" "allocation_status" DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "leave_allocations_service_year_check" CHECK ("leave_allocations"."service_year" >= 1),
	CONSTRAINT "leave_allocations_nonnegative_check" CHECK ("leave_allocations"."original_days" >= 0 AND "leave_allocations"."used_days" >= 0 AND "leave_allocations"."expired_days" >= 0 AND "leave_allocations"."remaining_days" >= 0),
	CONSTRAINT "leave_allocations_balance_check" CHECK ("leave_allocations"."remaining_days" = "leave_allocations"."original_days" - "leave_allocations"."used_days" - "leave_allocations"."expired_days")
);
--> statement-breakpoint
CREATE TABLE "leave_deductions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"allocation_id" uuid NOT NULL,
	"days" numeric(8, 2) NOT NULL,
	"reversed_days" numeric(8, 2) DEFAULT '0.00' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "leave_deductions_days_check" CHECK ("leave_deductions"."days" > 0 AND "leave_deductions"."reversed_days" BETWEEN 0 AND "leave_deductions"."days")
);
--> statement-breakpoint
CREATE TABLE "leave_holidays" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"date" date NOT NULL,
	"et_year" integer NOT NULL,
	"et_month" integer NOT NULL,
	"et_day" integer NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "leave_policies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text DEFAULT 'Hospital Annual Leave Policy' NOT NULL,
	"active" boolean DEFAULT false NOT NULL,
	"entitlement_schedule" text DEFAULT 'PROGRESSIVE_16_17_18' NOT NULL,
	"first_year_entitlement" numeric(8, 2) DEFAULT '16.00' NOT NULL,
	"expiration_years" integer DEFAULT 3 NOT NULL,
	"weekly_rest_days" jsonb DEFAULT '[0,6]'::jsonb NOT NULL,
	"approval_stages" jsonb DEFAULT '["DEPARTMENT","HR","FINAL"]'::jsonb NOT NULL,
	"effective_et_year" integer DEFAULT 2019 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "leave_policies_expiration_check" CHECK ("leave_policies"."expiration_years" BETWEEN 1 AND 10)
);
--> statement-breakpoint
CREATE TABLE "leave_request_approvals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"stage" "approval_stage" NOT NULL,
	"action" "approval_action" NOT NULL,
	"reviewer_id" uuid NOT NULL,
	"remarks" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "leave_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"employee_id" uuid NOT NULL,
	"start_date" date NOT NULL,
	"start_et_year" integer NOT NULL,
	"start_et_month" integer NOT NULL,
	"start_et_day" integer NOT NULL,
	"return_date" date NOT NULL,
	"return_et_year" integer NOT NULL,
	"return_et_month" integer NOT NULL,
	"return_et_day" integer NOT NULL,
	"requested_days" numeric(8, 2) NOT NULL,
	"reason" text NOT NULL,
	"status" "leave_request_status" DEFAULT 'PENDING' NOT NULL,
	"created_by" uuid NOT NULL,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deducted_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "leave_requests_days_positive_check" CHECK ("leave_requests"."requested_days" > 0),
	CONSTRAINT "leave_requests_date_range_check" CHECK ("leave_requests"."return_date" >= "leave_requests"."start_date")
);
--> statement-breakpoint
CREATE TABLE "leave_reservations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"allocation_id" uuid NOT NULL,
	"days" numeric(8, 2) NOT NULL,
	"status" text DEFAULT 'RESERVED' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "leave_reservations_days_positive_check" CHECK ("leave_reservations"."days" > 0)
);
--> statement-breakpoint
CREATE TABLE "leave_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"allocation_id" uuid,
	"employee_id" uuid NOT NULL,
	"request_id" uuid,
	"type" "leave_transaction_type" NOT NULL,
	"amount_days" numeric(8, 2) NOT NULL,
	"reason" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"actor_id" uuid,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "leave_transactions_idempotency_key_unique" UNIQUE("idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recipient_id" uuid NOT NULL,
	"employee_id" uuid,
	"type" "notification_type" NOT NULL,
	"event_key" text NOT NULL,
	"title" text NOT NULL,
	"message" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"read_at" timestamp with time zone,
	"dismissed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notifications_event_key_unique" UNIQUE("event_key")
);
--> statement-breakpoint
CREATE TABLE "processed_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_key" text NOT NULL,
	"job_name" text NOT NULL,
	"processed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "processed_jobs_job_key_unique" UNIQUE("job_key")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"role" "user_role" NOT NULL,
	"employee_id" uuid,
	"active" boolean DEFAULT true NOT NULL,
	"last_login_at" timestamp with time zone,
	"password_changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_verified_by_users_id_fk" FOREIGN KEY ("verified_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_batch_id_import_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."import_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_allocations" ADD CONSTRAINT "leave_allocations_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_deductions" ADD CONSTRAINT "leave_deductions_request_id_leave_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."leave_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_deductions" ADD CONSTRAINT "leave_deductions_allocation_id_leave_allocations_id_fk" FOREIGN KEY ("allocation_id") REFERENCES "public"."leave_allocations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_holidays" ADD CONSTRAINT "leave_holidays_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_request_approvals" ADD CONSTRAINT "leave_request_approvals_request_id_leave_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."leave_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_request_approvals" ADD CONSTRAINT "leave_request_approvals_reviewer_id_users_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_reservations" ADD CONSTRAINT "leave_reservations_request_id_leave_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."leave_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_reservations" ADD CONSTRAINT "leave_reservations_allocation_id_leave_allocations_id_fk" FOREIGN KEY ("allocation_id") REFERENCES "public"."leave_allocations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_transactions" ADD CONSTRAINT "leave_transactions_allocation_id_leave_allocations_id_fk" FOREIGN KEY ("allocation_id") REFERENCES "public"."leave_allocations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_transactions" ADD CONSTRAINT "leave_transactions_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_transactions" ADD CONSTRAINT "leave_transactions_request_id_leave_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."leave_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_transactions" ADD CONSTRAINT "leave_transactions_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_recipient_id_users_id_fk" FOREIGN KEY ("recipient_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_logs_entity_idx" ON "audit_logs" USING btree ("entity_type","entity_id","created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_actor_idx" ON "audit_logs" USING btree ("actor_id","created_at");--> statement-breakpoint
CREATE INDEX "certificates_employee_status_idx" ON "certificates" USING btree ("employee_id","status");--> statement-breakpoint
CREATE INDEX "certificates_expiry_idx" ON "certificates" USING btree ("expires_on","status");--> statement-breakpoint
CREATE UNIQUE INDEX "certificates_object_key_unique" ON "certificates" USING btree ("object_key");--> statement-breakpoint
CREATE INDEX "employees_department_idx" ON "employees" USING btree ("department_id");--> statement-breakpoint
CREATE INDEX "employees_full_name_idx" ON "employees" USING btree ("full_name");--> statement-breakpoint
CREATE INDEX "import_batches_user_created_idx" ON "import_batches" USING btree ("created_by","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "import_rows_batch_row_unique" ON "import_rows" USING btree ("batch_id","row_number");--> statement-breakpoint
CREATE INDEX "import_rows_batch_idx" ON "import_rows" USING btree ("batch_id");--> statement-breakpoint
CREATE UNIQUE INDEX "leave_allocations_employee_service_year_unique" ON "leave_allocations" USING btree ("employee_id","service_year");--> statement-breakpoint
CREATE INDEX "leave_allocations_fifo_idx" ON "leave_allocations" USING btree ("employee_id","earned_date","expires_on");--> statement-breakpoint
CREATE UNIQUE INDEX "leave_deductions_request_allocation_unique" ON "leave_deductions" USING btree ("request_id","allocation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "leave_holidays_date_name_unique" ON "leave_holidays" USING btree ("date","name");--> statement-breakpoint
CREATE INDEX "leave_holidays_date_idx" ON "leave_holidays" USING btree ("date");--> statement-breakpoint
CREATE UNIQUE INDEX "leave_policies_single_active_idx" ON "leave_policies" USING btree ("active") WHERE "leave_policies"."active" = true;--> statement-breakpoint
CREATE INDEX "leave_request_approvals_request_idx" ON "leave_request_approvals" USING btree ("request_id","created_at");--> statement-breakpoint
CREATE INDEX "leave_requests_employee_status_idx" ON "leave_requests" USING btree ("employee_id","status");--> statement-breakpoint
CREATE INDEX "leave_requests_start_date_idx" ON "leave_requests" USING btree ("start_date","status");--> statement-breakpoint
CREATE UNIQUE INDEX "leave_reservations_request_allocation_unique" ON "leave_reservations" USING btree ("request_id","allocation_id");--> statement-breakpoint
CREATE INDEX "leave_reservations_status_idx" ON "leave_reservations" USING btree ("status","request_id");--> statement-breakpoint
CREATE INDEX "leave_transactions_employee_time_idx" ON "leave_transactions" USING btree ("employee_id","created_at");--> statement-breakpoint
CREATE INDEX "leave_transactions_allocation_idx" ON "leave_transactions" USING btree ("allocation_id","created_at");--> statement-breakpoint
CREATE INDEX "notifications_recipient_created_idx" ON "notifications" USING btree ("recipient_id","created_at");--> statement-breakpoint
CREATE INDEX "notifications_unread_idx" ON "notifications" USING btree ("recipient_id","read_at","dismissed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_lower_unique" ON "users" USING btree (lower("email"));--> statement-breakpoint
CREATE UNIQUE INDEX "users_employee_unique" ON "users" USING btree ("employee_id");