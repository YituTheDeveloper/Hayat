DROP INDEX "users_email_lower_unique";--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "login_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "email";