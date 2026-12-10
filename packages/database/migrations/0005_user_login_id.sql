ALTER TABLE "users" ADD COLUMN "login_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "users_login_id_lower_unique" ON "users" USING btree (lower("login_id"));