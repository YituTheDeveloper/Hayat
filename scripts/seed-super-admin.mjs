import { scrypt as scryptCallback, randomBytes } from "node:crypto";
import { promisify } from "node:util";
import { Pool } from "pg";

try { process.loadEnvFile(".env"); } catch { /* CI can inject these values directly. */ }

const scrypt = promisify(scryptCallback);
const connectionString = process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL;
const loginId = (process.env.INITIAL_SUPER_ADMIN_ID || "HH/SUPER/001").trim();
const password = process.env.INITIAL_SUPER_ADMIN_PASSWORD;
if (!connectionString) throw new Error("Set DATABASE_URL_DIRECT or DATABASE_URL before seeding.");
if (!loginId || !/^[A-Za-z]+\/[A-Za-z]+\/\d+$/.test(loginId) || !password || !/^\d{6}$/.test(password)) throw new Error("Set INITIAL_SUPER_ADMIN_ID in HH/<ROLE>/<number> format (e.g. HH/SUPER/001) and a six-digit INITIAL_SUPER_ADMIN_PASSWORD in the local environment before seeding.");

const pool = new Pool({ connectionString, max: 1, application_name: "hayat-initial-seed" });
const departments = ["Anesthesia", "OR Department", "Surgical Ward", "Pediatric Ward", "Medical Ward", "Emergency Department", "Intensive Care Unit", "Maternity Ward", "Neonatal Unit", "Laboratory", "Radiology", "Pharmacy", "Outpatient Department", "Administration", "ICT"];
try {
  await pool.query("BEGIN");
  for (const name of departments) await pool.query("INSERT INTO departments (name) VALUES ($1) ON CONFLICT (name) DO NOTHING", [name]);
  await pool.query("INSERT INTO leave_policies (name, active, entitlement_schedule, first_year_entitlement, expiration_years, weekly_rest_days, approval_stages) VALUES ('Hospital Annual Leave Policy', true, 'PROGRESSIVE_16_17_18', 16.00, 2, '[0,6]'::jsonb, '[\"DEPARTMENT\",\"HR\",\"FINAL\"]'::jsonb) ON CONFLICT (active) WHERE active = true DO NOTHING");
  const [salt] = [randomBytes(16).toString("hex")];
  const derived = await scrypt(password, salt, 64, { N: 16_384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  const passwordHash = `scrypt$${salt}$${Buffer.from(derived).toString("hex")}`;
  const result = await pool.query("INSERT INTO users (login_id, password_hash, role) VALUES ($1, $2, 'SUPER_ADMIN') ON CONFLICT (lower(login_id)) DO NOTHING RETURNING id", [loginId, passwordHash]);
  await pool.query("COMMIT");
  process.stdout.write(result.rowCount ? `Initial Super Admin account created (Login ID: ${loginId}).\n` : `An account already uses Login ID ${loginId}; no account was changed.\n`);
  process.stdout.write(`${departments.length} default departments checked; active leave policy checked.\n`);
} catch (error) {
  await pool.query("ROLLBACK").catch(() => undefined);
  throw error;
} finally {
  await pool.end();
}
