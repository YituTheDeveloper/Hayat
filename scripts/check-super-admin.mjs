import { Pool } from "pg";

try { process.loadEnvFile(".env"); } catch { /* CI can inject these values directly. */ }

const connectionString = process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL;
const loginId = (process.env.INITIAL_SUPER_ADMIN_ID || "HH/SUPER/001").trim();
const password = process.env.INITIAL_SUPER_ADMIN_PASSWORD;

if (!connectionString) throw new Error("Set DATABASE_URL_DIRECT or DATABASE_URL before checking.");
if (!loginId || !password) throw new Error("Set INITIAL_SUPER_ADMIN_ID and INITIAL_SUPER_ADMIN_PASSWORD in .env");

const pool = new Pool({ connectionString, max: 1, application_name: "hayat-super-admin-check" });

try {
  const result = await pool.query(
    "SELECT id, login_id, role, active, password_hash FROM users WHERE lower(login_id) = lower($1)",
    [loginId]
  );

  if (result.rows.length === 0) {
    console.log(`❌ No account found with Login ID: ${loginId}`);
    console.log("Run: pnpm run db:seed to create the super admin account");
  } else {
    const user = result.rows[0];
    console.log(`✅ Account found:`);
    console.log(`   Login ID: ${user.login_id}`);
    console.log(`   Role: ${user.role}`);
    console.log(`   Active: ${user.active}`);
    console.log(`   Password Hash: ${user.password_hash.substring(0, 30)}...`);
    
    if (!user.active) {
      console.log(`⚠️  Account is INACTIVE. This will cause login to fail.`);
    }
  }
} catch (error) {
  console.error("Error checking super admin:", error.message);
} finally {
  await pool.end();
}
