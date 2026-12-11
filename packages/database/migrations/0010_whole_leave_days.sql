ALTER TABLE "leave_allocations" DROP CONSTRAINT "leave_allocations_balance_check";--> statement-breakpoint
UPDATE "leave_allocations"
SET "original_days" = round("original_days"),
    "adjusted_days" = round("adjusted_days"),
    "used_days" = round("used_days");--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "leave_allocations"
    WHERE "original_days" + "adjusted_days" < "used_days"
  ) THEN
    RAISE EXCEPTION 'Whole-day conversion would make a leave allocation negative.';
  END IF;
END $$;--> statement-breakpoint
UPDATE "leave_allocations"
SET "expired_days" = CASE WHEN "status" = 'EXPIRED'
      THEN "original_days" + "adjusted_days" - "used_days"
      ELSE 0 END,
    "remaining_days" = CASE WHEN "status" = 'EXPIRED'
      THEN 0
      ELSE "original_days" + "adjusted_days" - "used_days" END;--> statement-breakpoint
UPDATE "leave_transactions" AS lt
SET "amount_days" = CASE WHEN lt."type" = 'EXPIRATION'
      THEN -allocation."expired_days"
      ELSE round(lt."amount_days") END
FROM "leave_allocations" AS allocation
WHERE lt."allocation_id" = allocation."id";--> statement-breakpoint
UPDATE "leave_transactions"
SET "amount_days" = round("amount_days")
WHERE "allocation_id" IS NULL;--> statement-breakpoint
ALTER TABLE "leave_allocations" ALTER COLUMN "original_days" SET DATA TYPE integer USING round("original_days")::integer;--> statement-breakpoint
ALTER TABLE "leave_allocations" ALTER COLUMN "adjusted_days" SET DATA TYPE integer USING round("adjusted_days")::integer;--> statement-breakpoint
ALTER TABLE "leave_allocations" ALTER COLUMN "used_days" SET DATA TYPE integer USING round("used_days")::integer;--> statement-breakpoint
ALTER TABLE "leave_allocations" ALTER COLUMN "expired_days" SET DATA TYPE integer USING round("expired_days")::integer;--> statement-breakpoint
ALTER TABLE "leave_allocations" ALTER COLUMN "remaining_days" SET DATA TYPE integer USING round("remaining_days")::integer;--> statement-breakpoint
ALTER TABLE "leave_deductions" ALTER COLUMN "days" SET DATA TYPE integer USING round("days")::integer;--> statement-breakpoint
ALTER TABLE "leave_deductions" ALTER COLUMN "reversed_days" SET DATA TYPE integer USING round("reversed_days")::integer;--> statement-breakpoint
ALTER TABLE "leave_policies" ALTER COLUMN "first_year_entitlement" SET DATA TYPE integer USING round("first_year_entitlement")::integer;--> statement-breakpoint
ALTER TABLE "leave_policies" ALTER COLUMN "first_year_entitlement" SET DEFAULT 16;--> statement-breakpoint
ALTER TABLE "leave_policies" ALTER COLUMN "expiration_years" SET DEFAULT 2;--> statement-breakpoint
ALTER TABLE "leave_requests" ALTER COLUMN "requested_days" SET DATA TYPE integer USING round("requested_days")::integer;--> statement-breakpoint
ALTER TABLE "leave_reservations" ALTER COLUMN "days" SET DATA TYPE integer USING round("days")::integer;--> statement-breakpoint
ALTER TABLE "leave_transactions" ALTER COLUMN "amount_days" SET DATA TYPE integer USING round("amount_days")::integer;--> statement-breakpoint
ALTER TABLE "leave_allocations" ADD CONSTRAINT "leave_allocations_balance_check"
CHECK ("remaining_days" = "original_days" + "adjusted_days" - "used_days" - "expired_days");
