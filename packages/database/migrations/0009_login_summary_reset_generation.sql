ALTER TYPE "notification_type" ADD VALUE IF NOT EXISTS 'LOGIN_SUMMARY';--> statement-breakpoint
ALTER TABLE "password_reset_requests" ADD COLUMN IF NOT EXISTS "password_generated_at" timestamp with time zone;--> statement-breakpoint
UPDATE "password_reset_requests"
SET "password_generated_at" = COALESCE("password_generated_at", "updated_at"), "new_password" = NULL
WHERE "new_password" IS NOT NULL;
