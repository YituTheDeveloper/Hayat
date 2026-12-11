DROP INDEX "users_login_id_lower_unique";--> statement-breakpoint
CREATE UNIQUE INDEX "users_login_id_unique" ON "users" USING btree ("login_id");