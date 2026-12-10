import { Pool } from "pg";
import { ethiopianToGregorian, formatGregorianIso, addEthiopianYears } from "@hayat/ethiopian-calendar";

try { process.loadEnvFile(".env"); } catch { /* CI can inject these values directly. */ }

const connectionString = process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL;
if (!connectionString) throw new Error("Set DATABASE_URL_DIRECT or DATABASE_URL before migrating.");

const pool = new Pool({ connectionString, max: 1, application_name: "hayat-leave-migration" });

// New algorithm: 16 + floor((serviceYear - 1) / 2)
function entitlementForServiceYear(serviceYear) {
  if (!Number.isInteger(serviceYear) || serviceYear < 1) {
    throw new RangeError("Service year must be a positive integer.");
  }
  return 16 + Math.floor((serviceYear - 1) / 2);
}

try {
  console.log("Starting annual leave algorithm migration...");
  
  // Get the active leave policy
  const policyResult = await pool.query("SELECT * FROM leave_policies WHERE active = true LIMIT 1");
  if (policyResult.rows.length === 0) {
    console.log("No active leave policy found. Skipping migration.");
    return;
  }
  
  const policy = policyResult.rows[0];
  const oldExpirationYears = policy.expiration_years;
  const newExpirationYears = 2; // New business rule: 2-year validity
  
  console.log(`Old expiration years: ${oldExpirationYears}`);
  console.log(`New expiration years: ${newExpirationYears}`);
  
  // Update the policy to use 2-year expiration
  await pool.query("UPDATE leave_policies SET expiration_years = $1, updated_at = NOW() WHERE id = $2", [newExpirationYears, policy.id]);
  console.log("✅ Updated leave policy expiration years to 2");
  
  // Get all employees with leave allocations
  const employeesResult = await pool.query(`
    SELECT DISTINCT e.id, e.employee_id, e.full_name, e.employment_et_year, e.employment_et_month, e.employment_et_day
    FROM employees e
    JOIN leave_allocations la ON e.id = la.employee_id
    WHERE e.deleted_at IS NULL
  `);
  
  console.log(`Found ${employeesResult.rows.length} employees with leave allocations`);
  
  let migratedCount = 0;
  let flaggedCount = 0;
  
  for (const employee of employeesResult.rows) {
    try {
      // Get all allocations for this employee
      const allocationsResult = await pool.query(`
        SELECT * FROM leave_allocations 
        WHERE employee_id = $1 
        ORDER BY service_year
      `, [employee.id]);
      
      if (allocationsResult.rows.length === 0) continue;
      
      // Check if any allocations need migration
      let needsMigration = false;
      const hireDate = { year: employee.employment_et_year, month: employee.employment_et_month, day: employee.employment_et_day };
      
      for (const allocation of allocationsResult.rows) {
        const serviceYear = allocation.service_year;
        const correctEntitlement = entitlementForServiceYear(serviceYear);
        const currentOriginalDays = parseFloat(allocation.original_days);
        
        // Check if entitlement is incorrect
        if (Math.abs(currentOriginalDays - correctEntitlement) > 0.01) {
          needsMigration = true;
          break;
        }
        
        // Check if expiration is incorrect
        const earnedEt = { year: allocation.earned_et_year, month: allocation.earned_et_month, day: allocation.earned_et_day };
        const correctExpiryEt = addEthiopianYears(earnedEt, newExpirationYears);
        const correctExpiryGregorian = formatGregorianIso(ethiopianToGregorian(correctExpiryEt));
        
        if (allocation.expires_on !== correctExpiryGregorian) {
          needsMigration = true;
          break;
        }
      }
      
      if (!needsMigration) {
        console.log(`  ⏭️  ${employee.full_name} (${employee.employee_id}): No migration needed`);
        continue;
      }
      
      console.log(`  🔄 ${employee.full_name} (${employee.employee_id}): Migrating allocations...`);
      
      // Migrate each allocation
      for (const allocation of allocationsResult.rows) {
        const serviceYear = allocation.service_year;
        const correctEntitlement = entitlementForServiceYear(serviceYear);
        const currentOriginalDays = parseFloat(allocation.original_days);
        const currentUsedDays = parseFloat(allocation.used_days);
        const currentExpiredDays = parseFloat(allocation.expired_days);
        const currentAdjustedDays = parseFloat(allocation.adjusted_days);
        
        // Calculate correct remaining days
        const correctRemainingDays = correctEntitlement + currentAdjustedDays - currentUsedDays - currentExpiredDays;
        
        // Only migrate if entitlement or expiration changed
        const earnedEt = { year: allocation.earned_et_year, month: allocation.earned_et_month, day: allocation.earned_et_day };
        const correctExpiryEt = addEthiopianYears(earnedEt, newExpirationYears);
        const correctExpiryGregorian = formatGregorianIso(ethiopianToGregorian(correctExpiryEt));
        
        if (Math.abs(currentOriginalDays - correctEntitlement) > 0.01 || allocation.expires_on !== correctExpiryGregorian) {
          // Check if employee has reservations on this allocation
          const reservationsResult = await pool.query(`
            SELECT COUNT(*) as count, COALESCE(SUM(days), 0) as total_days
            FROM leave_reservations
            WHERE allocation_id = $1 AND status = 'RESERVED'
          `, [allocation.id]);
          
          const reservedDays = parseFloat(reservationsResult.rows[0]?.total_days || 0);
          
          if (correctRemainingDays < reservedDays) {
            console.log(`    ⚠️  Allocation ${allocation.id}: Corrected remaining (${correctRemainingDays.toFixed(2)}) < reserved (${reservedDays.toFixed(2)}). Flagging for review.`);
            flaggedCount++;
            continue;
          }
          
          // Update the allocation
          await pool.query(`
            UPDATE leave_allocations 
            SET original_days = $1,
                remaining_days = $2,
                expires_on = $3,
                expires_et_year = $4,
                expires_et_month = $5,
                expires_et_day = $6,
                updated_at = NOW()
            WHERE id = $7
          `, [
            correctEntitlement.toFixed(2),
            correctRemainingDays.toFixed(2),
            correctExpiryGregorian,
            correctExpiryEt.year,
            correctExpiryEt.month,
            correctExpiryEt.day,
            allocation.id
          ]);
          
          // Insert a migration transaction record
          await pool.query(`
            INSERT INTO leave_transactions (allocation_id, employee_id, type, amount_days, reason, idempotency_key, metadata)
            VALUES ($1, $2, 'ADJUSTMENT', $3, $4, $5, $6)
            ON CONFLICT (idempotency_key) DO NOTHING
          `, [
            allocation.id,
            employee.id,
            (correctEntitlement - currentOriginalDays).toFixed(2),
            `Migration: Updated entitlement from ${currentOriginalDays.toFixed(2)} to ${correctEntitlement.toFixed(2)} days and expiration from ${allocation.expires_on} to ${correctExpiryGregorian}.`,
            `migration:${allocation.id}:${Date.now()}`,
            JSON.stringify({
              oldOriginalDays: currentOriginalDays,
              newOriginalDays: correctEntitlement,
              oldExpiresOn: allocation.expires_on,
              newExpiresOn: correctExpiryGregorian,
              serviceYear: serviceYear
            })
          ]);
          
          console.log(`    ✅ Allocation ${allocation.id}: Updated entitlement ${currentOriginalDays.toFixed(2)} → ${correctEntitlement.toFixed(2)}, expiration ${allocation.expires_on} → ${correctExpiryGregorian}`);
        }
      }
      
      migratedCount++;
    } catch (error) {
      console.error(`  ❌ Error migrating ${employee.full_name}:`, error.message);
      flaggedCount++;
    }
  }
  
  console.log(`\n✅ Migration complete!`);
  console.log(`   Employees migrated: ${migratedCount}`);
  console.log(`   Employees flagged for review: ${flaggedCount}`);
  console.log(`\n⚠️  IMPORTANT: Review flagged employees to ensure leave balances are correct.`);
  
} catch (error) {
  console.error("Migration failed:", error);
  throw error;
} finally {
  await pool.end();
}
