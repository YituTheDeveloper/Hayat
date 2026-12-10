ALTER TABLE "certificates" ADD COLUMN "storage_backend" text DEFAULT 'R2' NOT NULL;--> statement-breakpoint
ALTER TABLE "certificates" ADD COLUMN "file_data" "bytea";--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_storage_backend_check" CHECK ("certificates"."storage_backend" IN ('R2', 'DATABASE'));--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_storage_data_check" CHECK (
    ("certificates"."storage_backend" = 'R2' AND "certificates"."file_data" IS NULL)
    OR ("certificates"."storage_backend" = 'DATABASE' AND "certificates"."file_data" IS NOT NULL)
  );