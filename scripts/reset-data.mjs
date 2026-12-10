import { Pool } from "pg";

// Removes every application record so the system can be reseeded with the
// HH/<ROLE>/<number> ID scheme. Departments, leave policies and holidays are
// configuration and are truncated too — the seed scripts restore them.
try { process.loadEnvFile(".env"); } catch { /* CI can inject these values directly. */ }

const connectionString = process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL;
if (!connectionString) throw new Error("Set DATABASE_URL_DIRECT or DATABASE_URL before resetting data.");
if ([process.env.NODE_ENV, process.env.APP_ENV].some((value) => (value ?? "").toLowerCase() === "production")) {
  throw new Error("Refusing to reset data in a production environment.");
}

const tables = [
  "import_rows", "import_batches", "leave_transactions", "leave_deductions",
  "leave_reservations", "leave_request_approvals", "leave_requests",
  "leave_allocations", "notifications", "audit_logs", "certificates",
  "users", "employees", "leave_holidays", "leave_policies", "departments",
  "processed_jobs",
];

const pool = new Pool({ connectionString, max: 1, application_name: "hayat-data-reset" });
try {
  await pool.query(`TRUNCATE TABLE ${tables.join(", ")} RESTART IDENTITY CASCADE`);
  process.stdout.write(`Truncated ${tables.length} tables. Run pnpm db:seed (and pnpm db:seed:demo for sample data) to rebuild with the new ID scheme.\n`);
} finally {
  await pool.end();
}
