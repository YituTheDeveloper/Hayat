import pg from "pg";
import { addEthiopianYears, ethiopianToGregorian, formatGregorianIso, isExpiredOn, todayInAddisAbaba } from "../packages/ethiopian-calendar/dist/index.js";
import { entitlementForServiceYear } from "../packages/shared/dist/index.js";

try { process.loadEnvFile(".env"); } catch { /* CI may inject env directly */ }

const connectionString = process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL;
if (!connectionString) throw new Error("Set DATABASE_URL_DIRECT or DATABASE_URL before running recalculation.");

const pool = new pg.Pool({ connectionString, max: 1, application_name: "hayat-leave-recalculation" });
const todayEt = todayInAddisAbaba();

let updatedCount = 0;
let expiredCount = 0;
let flaggedCount = 0;

try {
  await pool.query("BEGIN");
  await pool.query("UPDATE leave_policies SET expiration_years = 2, updated_at = now() WHERE active = true AND expiration_years <> 2");

  const { rows: allocations } = await pool.query(
    `SELECT id, employee_id, service_year, earned_et_year, earned_et_month, earned_et_day,
            original_days, adjusted_days, used_days, expired_days, remaining_days, status
     FROM leave_allocations
     ORDER BY employee_id, service_year`,
  );

  for (const row of allocations) {
    const newOriginal = entitlementForServiceYear(Number(row.service_year), "PROGRESSIVE_16_17_18");
    const adjusted = Number(row.adjusted_days);
    const used = Number(row.used_days);
    const netAvailable = Math.round((newOriginal + adjusted - used) * 100) / 100;

    if (netAvailable < 0) {
      flaggedCount += 1;
      await pool.query(
        `INSERT INTO audit_logs (action, entity_type, entity_id, previous_state, new_state, reason)
         VALUES ('LEAVE_RECALCULATION_REVIEW_REQUIRED', 'leave_allocation', $1, $2::jsonb, $3::jsonb, $4)`,
        [
          row.id,
          JSON.stringify({ originalDays: row.original_days, adjustedDays: row.adjusted_days, usedDays: row.used_days, remainingDays: row.remaining_days }),
          JSON.stringify({ expectedOriginalDays: newOriginal, netAvailable }),
          "Used leave exceeds recalculated 2-year increment entitlement; requires HR administrative verification.",
        ],
      );
      continue;
    }

    const earnedEt = { year: Number(row.earned_et_year), month: Number(row.earned_et_month), day: Number(row.earned_et_day) };
    const expiryEt = addEthiopianYears(earnedEt, 2);
    const expiresOn = formatGregorianIso(ethiopianToGregorian(expiryEt));
    const expired = isExpiredOn(expiryEt, todayEt);
    const nextStatus = expired ? "EXPIRED" : "ACTIVE";
    const nextExpired = expired ? netAvailable : 0;
    const nextRemaining = expired ? 0 : netAvailable;

    const changed =
      Number(row.original_days) !== newOriginal ||
      Number(row.expired_days) !== nextExpired ||
      Number(row.remaining_days) !== nextRemaining ||
      row.status !== nextStatus;

    if (!changed) continue;

    await pool.query(
      `UPDATE leave_allocations
       SET original_days = $1,
           expires_on = $2,
           expires_et_year = $3,
           expires_et_month = $4,
           expires_et_day = $5,
           expired_days = $6,
           remaining_days = $7,
           status = $8,
           updated_at = now()
       WHERE id = $9`,
      [
        newOriginal.toFixed(2),
        expiresOn,
        expiryEt.year,
        expiryEt.month,
        expiryEt.day,
        nextExpired.toFixed(2),
        nextRemaining.toFixed(2),
        nextStatus,
        row.id,
      ],
    );

    if (expired && row.status !== "EXPIRED") {
      expiredCount += 1;
    }
    updatedCount += 1;

    await pool.query(
      `INSERT INTO audit_logs (action, entity_type, entity_id, previous_state, new_state, reason)
       VALUES ('LEAVE_BUCKET_RECALCULATED', 'leave_allocation', $1, $2::jsonb, $3::jsonb, $4)`,
      [
        row.id,
        JSON.stringify({ originalDays: row.original_days, expiredDays: row.expired_days, remainingDays: row.remaining_days, status: row.status }),
        JSON.stringify({ originalDays: newOriginal.toFixed(2), expiredDays: nextExpired.toFixed(2), remainingDays: nextRemaining.toFixed(2), status: nextStatus, expiresOn }),
        "Recalculated to 2-year increment entitlement and 2-year validity window.",
      ],
    );
  }

  await pool.query("COMMIT");
  process.stdout.write(`Recalculation complete: ${updatedCount} allocation(s) updated, ${expiredCount} newly expired, ${flaggedCount} flagged for HR review.\n`);
} catch (error) {
  await pool.query("ROLLBACK").catch(() => undefined);
  throw error;
} finally {
  await pool.end();
}
