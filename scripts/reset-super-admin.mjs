import { scrypt as scryptCallback, randomBytes } from "node:crypto";
import { promisify } from "node:util";
import { Pool } from "pg";

try { process.loadEnvFile(".env"); } catch { /* CI can inject these values directly. */ }

const scrypt = promisify(scryptCallback);
const connectionString = process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL;
const loginId = (process.env.INITIAL_SUPER_ADMIN_ID || "HH/SUPER/001").trim();
const password = process.env.INITIAL_SUPER_ADMIN_PASSWORD;

if (!connectionString) throw new Error("Set DATABASE_URL_DIRECT or DATABASE_URL before resetting.");
if (!loginId || !password || !/^\d{6}$/.test(password)) throw new Error("Set INITIAL_SUPER_ADMIN_ID and a six-digit INITIAL_SUPER_ADMIN_PASSWORD in .env");

const pool = new Pool({ connectionString, max: 1, application_name: "hayat-super-admin-reset" });

try {
  const salt = randomBytes(16).toString("hex");
  const derived = await scrypt(password, salt, 64, { N: 16_384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  const passwordHash = `scrypt$${salt}$${Buffer.from(derived).toString("hex")}`;

  const result = await pool.query(
    `UPDATE users 
     SET password_hash = $1, active = true, updated_at = NOW() 
     WHERE lower(login_id) = lower($2) 
     RETURNING id, login_id, role, active`,
    [passwordHash, loginId]
  );

  if (result.rows.length === 0) {
    console.log(`❌ No account found with Login ID: ${loginId}`);
    console.log("Run: pnpm run db:seed to create the super admin account first");
  } else {
    const user = result.rows[0];
    console.log(`✅ Super admin password reset successfully:`);
    console.log(`   Login ID: ${user.login_id}`);
    console.log(`   Role: ${user.role}`);
    console.log(`   Active: ${user.active}`);
    console.log(`   New Password: ${password}`);
    console.log(`\nYou can now login with these credentials.`);
  }
} catch (error) {
  console.error("Error resetting super admin:", error.message);
} finally {
  await pool.end();
}
