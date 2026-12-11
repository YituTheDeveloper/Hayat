import { createHash, randomUUID } from "node:crypto";
import pg from "pg";
import {
  addEthiopianYears,
  completedEthiopianServiceYears,
  ethiopianToGregorian,
  formatGregorianIso,
  isExpiredOn,
  todayInAddisAbaba,
} from "../packages/ethiopian-calendar/dist/index.js";

try { process.loadEnvFile(".env"); } catch { /* CI may inject database settings. */ }

const apply = process.argv.includes("--apply");
const connectionString = process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL;
if (!connectionString) throw new Error("Set DATABASE_URL_DIRECT or DATABASE_URL before rebuilding leave QA balances.");
if (apply && [process.env.NODE_ENV, process.env.APP_ENV].some((value) => (value ?? "").toLowerCase() === "production")) {
  throw new Error("Refusing to apply synthetic QA balance data when NODE_ENV or APP_ENV is production.");
}

const pool = new pg.Pool({ connectionString, max: 1, application_name: "hayat-annual-leave-qa-rebuild" });
const client = await pool.connect();
const roundDays = (value) => Math.round(value);
const money = (value) => roundDays(value).toString();
const entitlement = (serviceYear) => {
  if (!Number.isInteger(serviceYear) || serviceYear < 1) throw new RangeError("Service year must be a positive integer.");
  return 16 + Math.floor((serviceYear - 1) / 2);
};
const ratioFor = (allocation, expired) => {
  const choices = expired ? [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9] : [0, 0.1, 0.25, 0.35, 0.5, 0.6, 0.7];
  const seed = createHash("sha256").update(`hayat-leave-qa-v1:${allocation.employeeId}:${allocation.serviceYear}`).digest().readUInt32BE(0);
  return choices[seed % choices.length];
};
const isSynthetic = (transaction) => Boolean(
  transaction.metadata?.syntheticDemo || transaction.metadata?.syntheticScenario || transaction.metadata?.syntheticQA
  || /^(demo|scenario|qa)-/.test(transaction.idempotency_key ?? ""),
);
const mapSum = (map) => [...map.values()].reduce((sum, value) => sum + value, 0);

async function loadData(lockRows) {
  const lock = lockRows ? " FOR UPDATE" : "";
  const policyResult = await client.query(`SELECT id, entitlement_schedule, expiration_years, first_year_entitlement FROM leave_policies WHERE active = true LIMIT 1${lock}`);
  const employeesResult = await client.query(`SELECT id, employment_et_year, employment_et_month, employment_et_day, employment_status FROM employees WHERE deleted_at IS NULL ORDER BY id${lock}`);
  const allocationsResult = await client.query(`SELECT id, employee_id, service_year, et_entitlement_year, earned_date::text, earned_et_year, earned_et_month, earned_et_day, original_days::numeric, adjusted_days::numeric, used_days::numeric, expired_days::numeric, remaining_days::numeric, expires_on::text, expires_et_year, expires_et_month, expires_et_day, status FROM leave_allocations ORDER BY employee_id, service_year${lock}`);
  const requestsResult = await client.query(`SELECT id, employee_id, start_date::text, return_date::text, submitted_at, status, requested_days::numeric FROM leave_requests ORDER BY submitted_at, id${lock}`);
  const deductionsResult = await client.query(`SELECT id, request_id, allocation_id, days::numeric, reversed_days::numeric FROM leave_deductions ORDER BY request_id, id${lock}`);
  const reservationsResult = await client.query(`SELECT id, request_id, allocation_id, days::numeric, status FROM leave_reservations ORDER BY request_id, id${lock}`);
  const transactionsResult = await client.query(`SELECT id, allocation_id, employee_id, request_id, type, amount_days::numeric, idempotency_key, metadata FROM leave_transactions ORDER BY id${lock}`);
  const adminResult = await client.query("SELECT id FROM users WHERE active = true AND role = 'SUPER_ADMIN' ORDER BY created_at LIMIT 1");
  if (!policyResult.rows[0]) throw new Error("No active leave policy exists; cannot reconcile the policy safely.");
  return {
    policy: policyResult.rows[0], employees: employeesResult.rows, allocations: allocationsResult.rows,
    requests: requestsResult.rows, deductions: deductionsResult.rows, reservations: reservationsResult.rows,
    transactions: transactionsResult.rows, actorId: adminResult.rows[0]?.id ?? null,
  };
}

function buildPlan(data) {
  const todayEt = todayInAddisAbaba();
  const todayGregorian = formatGregorianIso(ethiopianToGregorian(todayEt));
  const employeeById = new Map(data.employees.map((employee) => [employee.id, employee]));
  const allocationById = new Map();
  const allocationsByEmployee = new Map();
  const activeReservedRequests = data.requests.filter((request) => ["PENDING", "DEPARTMENT_APPROVED", "HR_APPROVED", "FINAL_APPROVED"].includes(request.status));
  const currentReservationRows = data.reservations.filter((row) => row.status === "RESERVED");
  const currentReservedByRequest = new Map();
  const reservationsByRequest = new Map();
  const transactionsByAllocationAndType = new Map();
  const linkedDeductionTransactionsByRequest = new Map();
  const externalUsageByAllocation = new Map();

  for (const row of data.allocations) {
    const employee = employeeById.get(row.employee_id);
    if (!employee) throw new Error(`Allocation ${row.id} has no current employee record.`);
    const hire = { year: Number(employee.employment_et_year), month: Number(employee.employment_et_month), day: Number(employee.employment_et_day) };
    const serviceYear = Number(row.service_year);
    const completedYears = completedEthiopianServiceYears(hire, todayEt);
    if (serviceYear > completedYears) throw new Error(`Allocation ${row.id} is for an uncompleted service year (${serviceYear} > ${completedYears}).`);
    const availableEt = addEthiopianYears(hire, serviceYear);
    const expiryEt = addEthiopianYears(availableEt, 2);
    const allocation = {
      id: row.id, employeeId: row.employee_id, serviceYear,
      employeeStatus: employee.employment_status,
      availableEt, expiryEt,
      earnedDate: formatGregorianIso(ethiopianToGregorian(availableEt)),
      expiresOn: formatGregorianIso(ethiopianToGregorian(expiryEt)),
      originalDays: entitlement(serviceYear), adjustedDays: Number(row.adjusted_days),
      expired: isExpiredOn(expiryEt, todayEt), old: row,
    };
    allocation.baseDays = roundDays(allocation.originalDays + allocation.adjustedDays);
    if (allocation.baseDays < 0) throw new Error(`Allocation ${row.id} has a negative adjusted entitlement.`);
    allocationById.set(allocation.id, allocation);
    const list = allocationsByEmployee.get(allocation.employeeId) ?? [];
    list.push(allocation);
    allocationsByEmployee.set(allocation.employeeId, list);
    const key = `${allocation.id}:ENTITLEMENT`;
    transactionsByAllocationAndType.set(key, []);
  }
  const reconstructedHistory = [];
  const newAllocations = [];
  for (const employee of data.employees) {
    if (!["ACTIVE", "ON_LEAVE"].includes(employee.employment_status)) continue;
    const hire = { year: Number(employee.employment_et_year), month: Number(employee.employment_et_month), day: Number(employee.employment_et_day) };
    const completedYears = completedEthiopianServiceYears(hire, todayEt);
    const allocations = allocationsByEmployee.get(employee.id) ?? [];
    const existingYears = new Set(allocations.map((allocation) => allocation.serviceYear));
    const missingServiceYears = [];
    for (let serviceYear = 1; serviceYear <= completedYears; serviceYear += 1) {
      if (existingYears.has(serviceYear)) continue;
      missingServiceYears.push(serviceYear);
      const availableEt = addEthiopianYears(hire, serviceYear);
      const expiryEt = addEthiopianYears(availableEt, 2);
      const allocation = {
        id: randomUUID(), employeeId: employee.id, serviceYear, employeeStatus: employee.employment_status,
        availableEt, expiryEt,
        earnedDate: formatGregorianIso(ethiopianToGregorian(availableEt)),
        expiresOn: formatGregorianIso(ethiopianToGregorian(expiryEt)),
        originalDays: entitlement(serviceYear), adjustedDays: 0,
        expired: isExpiredOn(expiryEt, todayEt), old: null, newlyCreated: true,
      };
      allocation.baseDays = allocation.originalDays;
      allocationById.set(allocation.id, allocation);
      allocations.push(allocation);
      transactionsByAllocationAndType.set(`${allocation.id}:ENTITLEMENT`, []);
      newAllocations.push(allocation);
    }
    if (missingServiceYears.length) reconstructedHistory.push({ employeeId: employee.id, completedYears, missingServiceYears });
    allocationsByEmployee.set(employee.id, allocations);
  }
  for (const list of allocationsByEmployee.values()) list.sort((a, b) => a.earnedDate.localeCompare(b.earnedDate) || a.serviceYear - b.serviceYear);

  const syntheticDeductions = data.transactions.filter((transaction) => transaction.type === "DEDUCTION" && !transaction.request_id && isSynthetic(transaction));
  const legacySyntheticDeductions = syntheticDeductions.filter((transaction) => !transaction.idempotency_key?.startsWith("annual-leave-qa-usage-v1:"));
  for (const transaction of data.transactions) {
    if (transaction.allocation_id && ["ENTITLEMENT", "EXPIRATION"].includes(transaction.type)) {
      const key = `${transaction.allocation_id}:${transaction.type}`;
      const list = transactionsByAllocationAndType.get(key) ?? [];
      list.push(transaction);
      transactionsByAllocationAndType.set(key, list);
    }
    if (transaction.type === "DEDUCTION" && transaction.request_id) {
      const list = linkedDeductionTransactionsByRequest.get(transaction.request_id) ?? [];
      list.push(transaction);
      linkedDeductionTransactionsByRequest.set(transaction.request_id, list);
    }
    if (transaction.type === "DEDUCTION" && !transaction.request_id && !isSynthetic(transaction) && transaction.allocation_id) {
      const used = Math.abs(Number(transaction.amount_days));
      externalUsageByAllocation.set(transaction.allocation_id, roundDays((externalUsageByAllocation.get(transaction.allocation_id) ?? 0) + used));
    }
  }
  for (const [key, rows] of transactionsByAllocationAndType) {
    if (rows.length > 1) throw new Error(`Multiple ${key.split(":").at(-1)} transactions exist for an allocation; review before rebuilding.`);
  }
  const actualUsedByAllocation = new Map();
  const netDeductionByRequest = new Map();
  for (const row of data.deductions) {
    const netDays = roundDays(Number(row.days) - Number(row.reversed_days));
    if (netDays <= 0) continue;
    if (!allocationById.has(row.allocation_id)) throw new Error(`Deduction ${row.id} refers to an unknown allocation.`);
    actualUsedByAllocation.set(row.allocation_id, roundDays((actualUsedByAllocation.get(row.allocation_id) ?? 0) + netDays));
    netDeductionByRequest.set(row.request_id, roundDays((netDeductionByRequest.get(row.request_id) ?? 0) + netDays));
  }
  for (const transaction of data.transactions.filter((row) => row.type === "DEDUCTION" && row.request_id)) {
    const expected = netDeductionByRequest.get(transaction.request_id) ?? 0;
    if (expected === 0) throw new Error(`Request-linked deduction transaction ${transaction.id} has no active deduction record.`);
  }
  for (const row of currentReservationRows) {
    const list = reservationsByRequest.get(row.request_id) ?? [];
    list.push(row);
    reservationsByRequest.set(row.request_id, list);
    currentReservedByRequest.set(row.request_id, roundDays((currentReservedByRequest.get(row.request_id) ?? 0) + Number(row.days)));
  }

  for (const [requestId, amount] of netDeductionByRequest) {
    const requestTransactions = linkedDeductionTransactionsByRequest.get(requestId) ?? [];
    const ledgerTotal = roundDays(requestTransactions.reduce((sum, transaction) => sum - Number(transaction.amount_days), 0));
    if (Math.abs(ledgerTotal - amount) > 0.001) throw new Error(`Request ${requestId} deduction rows and approved transaction ledger do not reconcile.`);
  }

  for (const request of activeReservedRequests) {
    const reserved = currentReservedByRequest.get(request.id) ?? 0;
    if (Math.abs(reserved - Number(request.requested_days)) > 0.001) throw new Error(`Active request ${request.id} reservations do not equal its requested days.`);
  }
  for (const [requestId, rows] of reservationsByRequest) {
    if (!activeReservedRequests.some((request) => request.id === requestId)) throw new Error(`Reserved rows exist for non-active request ${requestId}.`);
    if (rows.some((row) => !allocationById.has(row.allocation_id))) throw new Error(`Request ${requestId} has a reservation linked to an unknown allocation.`);
  }

  let chosen = null;
  for (const scale of [1, 0.5, 0.25, 0.125, 0.0625, 0.03125, 0]) {
    const syntheticUsageByAllocation = new Map();
    for (const allocation of allocationById.values()) {
      const alreadyUsed = (actualUsedByAllocation.get(allocation.id) ?? 0) + (externalUsageByAllocation.get(allocation.id) ?? 0);
      const free = roundDays(allocation.baseDays - alreadyUsed);
      if (free < -0.001) throw new Error(`Allocation ${allocation.id} has deductions greater than its corrected entitlement.`);
      const ratio = ratioFor(allocation, allocation.expired);
      const amount = Math.max(0, Math.min(free, Math.round(free * ratio * scale)));
      syntheticUsageByAllocation.set(allocation.id, roundDays(amount));
    }
    const remainingByAllocation = new Map();
    for (const allocation of allocationById.values()) {
      const used = (actualUsedByAllocation.get(allocation.id) ?? 0) + (externalUsageByAllocation.get(allocation.id) ?? 0) + (syntheticUsageByAllocation.get(allocation.id) ?? 0);
      remainingByAllocation.set(allocation.id, roundDays(allocation.baseDays - used));
    }
    const reservationTargetsByRequest = new Map();
    let feasible = true;
    for (const request of activeReservedRequests) {
      const result = allocateOldest({
        employeeId: request.employee_id, needed: Number(request.requested_days), startDate: request.start_date, returnDate: request.return_date,
        allocationsByEmployee, remainingByAllocation, todayGregorian,
      });
      reservationTargetsByRequest.set(request.id, result.rows);
      if (result.uncovered > 0.001) { feasible = false; break; }
    }
    if (feasible) { chosen = { scale, syntheticUsageByAllocation, remainingByAllocation, reservationTargetsByRequest }; break; }
  }
  if (!chosen) throw new Error("Pending leave requests cannot all remain funded under the corrected rules, even with synthetic usage set to zero.");

  const bucketPlans = [];
  for (const allocation of allocationById.values()) {
    const actualUsed = actualUsedByAllocation.get(allocation.id) ?? 0;
    const externalUsed = externalUsageByAllocation.get(allocation.id) ?? 0;
    const syntheticUsed = chosen.syntheticUsageByAllocation.get(allocation.id) ?? 0;
    const usedDays = roundDays(actualUsed + externalUsed + syntheticUsed);
    const net = roundDays(allocation.baseDays - usedDays);
    if (net < -0.001) throw new Error(`Allocation ${allocation.id} has a negative balance after QA usage.`);
    const expiredDays = allocation.expired ? Math.max(0, net) : 0;
    const remainingDays = allocation.expired ? 0 : Math.max(0, net);
    const reservedDays = [...chosen.reservationTargetsByRequest.values()].flat().filter((item) => item.allocationId === allocation.id).reduce((sum, item) => sum + item.days, 0);
    if (remainingDays + 0.001 < reservedDays) throw new Error(`Allocation ${allocation.id} has fewer remaining days than FIFO reservations.`);
    bucketPlans.push({
      ...allocation, actualUsed, externalUsed, syntheticUsed, usedDays, expiredDays, remainingDays, reservedDays,
      status: allocation.expired ? "EXPIRED" : "ACTIVE",
      entitlementTransaction: transactionsByAllocationAndType.get(`${allocation.id}:ENTITLEMENT`)?.[0] ?? null,
      expirationTransaction: transactionsByAllocationAndType.get(`${allocation.id}:EXPIRATION`)?.[0] ?? null,
    });
  }

  const policyChanged = data.policy.entitlement_schedule !== "PROGRESSIVE_16_17_18" || Number(data.policy.expiration_years) !== 2 || Number(data.policy.first_year_entitlement) !== 16;
  const oldReservationTargetsByRequest = new Map();
  for (const [requestId, rows] of reservationsByRequest) oldReservationTargetsByRequest.set(requestId, rows.map((row) => ({ allocationId: row.allocation_id, days: Number(row.days) })).sort(compareTargets));
  const reservationReallocations = [...chosen.reservationTargetsByRequest.entries()].filter(([requestId, targets]) => !sameTargets(oldReservationTargetsByRequest.get(requestId) ?? [], targets));
  const oldIncorrectFormula = bucketPlans.filter((row) => row.old && Number(row.old.original_days) !== row.originalDays).length;
  const oldIncorrectExpiry = bucketPlans.filter((row) => row.old && (row.old.expires_on !== row.expiresOn || Number(row.old.expires_et_year) !== row.expiryEt.year || Number(row.old.expires_et_month) !== row.expiryEt.month || Number(row.old.expires_et_day) !== row.expiryEt.day)).length;
  const originalBalanceChanges = bucketPlans.filter((row) => !row.old || Number(row.old.original_days) !== row.originalDays || Number(row.old.used_days) !== row.usedDays || Number(row.old.expired_days) !== row.expiredDays || Number(row.old.remaining_days) !== row.remainingDays || row.old.status !== row.status).length;
  const activeEligibility = data.employees.filter((employee) => ["ACTIVE", "ON_LEAVE"].includes(employee.employment_status)).map((employee) => completedEthiopianServiceYears({ year: Number(employee.employment_et_year), month: Number(employee.employment_et_month), day: Number(employee.employment_et_day) }, todayEt));
  const eligibleWithoutCompletedYear = activeEligibility.filter((years) => years === 0).length;
  const partialCurrentBuckets = bucketPlans.filter((row) => !row.expired && row.usedDays > 0 && row.remainingDays > 0).length;
  const differentSyntheticAmounts = new Set(bucketPlans.map((row) => row.syntheticUsed.toString())).size;
  const report = {
    mode: apply ? "apply" : "dry-run",
    todayEthiopian: todayEt,
    todayGregorian,
    policy: { currentSchedule: data.policy.entitlement_schedule, currentExpirationYears: Number(data.policy.expiration_years), correctedSchedule: "PROGRESSIVE_16_17_18", correctedExpirationYears: 2, willChange: policyChanged },
    employees: { total: data.employees.length, activeOrOnLeave: activeEligibility.length, underOneCompletedYear: eligibleWithoutCompletedYear, eligibleWithBalanceBuckets: allocationsByEmployee.size },
    allocations: { beforeReconstruction: data.allocations.length, continuousHistoryTotal: bucketPlans.length, historicalBucketsReconstructed: newAllocations.length, formulaRowsCorrected: oldIncorrectFormula, expiryRowsCorrected: oldIncorrectExpiry, balancesChanged: originalBalanceChanges, currentPartiallyUsedBuckets: partialCurrentBuckets, distinctSyntheticUsageAmounts: differentSyntheticAmounts, syntheticUsageDays: roundDays(mapSum(chosen.syntheticUsageByAllocation)), syntheticUsageScale: chosen.scale, expiredBuckets: bucketPlans.filter((row) => row.expired).length, currentEligibleBucketsPerEmployeeMax: maxActiveBuckets(bucketPlans) },
    leaveHistory: { preservedDeductionDays: roundDays(mapSum(actualUsedByAllocation) - mapSum(externalUsageByAllocation)), preservedDeductionRows: data.deductions.length, linkedApprovedTransactionsPreserved: data.transactions.filter((row) => row.type === "DEDUCTION" && row.request_id).length, syntheticTransactionsReplaced: legacySyntheticDeductions.length, activeReservations: activeReservedRequests.length, pendingReservationsReallocatedFIFO: reservationReallocations.length, reservedDaysPreserved: roundDays(activeReservedRequests.reduce((sum, request) => sum + Number(request.requested_days), 0)), continuousHistoryEmployeesReconstructed: reconstructedHistory.length, historicalServiceYearsReconstructed: newAllocations.length, reconstructedHistory: reconstructedHistory.map(({ completedYears, missingServiceYears }) => ({ completedYears, serviceYears: missingServiceYears })) },
  };
  return { report, policyChanged, bucketPlans, reconstructedHistory, newAllocations, reservationReallocations, reservationTargetsByRequest: chosen.reservationTargetsByRequest, syntheticDeductions: legacySyntheticDeductions, currentReservationRows, data, todayEt };
}

function allocateOldest({ employeeId, needed, startDate, returnDate, allocationsByEmployee, actualUsedByAllocation = new Map(), externalUsageByAllocation = new Map(), remainingByAllocation = null, todayGregorian = null }) {
  let remaining = roundDays(needed);
  const rows = [];
  const candidates = allocationsByEmployee.get(employeeId) ?? [];
  for (const allocation of candidates) {
    if (allocation.earnedDate > startDate || allocation.expiresOn <= returnDate) continue;
    if (todayGregorian && allocation.expiresOn <= todayGregorian) continue;
    const available = remainingByAllocation
      ? Number(remainingByAllocation.get(allocation.id) ?? 0)
      : allocation.baseDays - (actualUsedByAllocation.get(allocation.id) ?? 0) - (externalUsageByAllocation.get(allocation.id) ?? 0);
    const days = Math.min(remaining, Math.max(0, roundDays(available)));
    if (days > 0) {
      rows.push({ allocationId: allocation.id, days: roundDays(days) });
      if (!remainingByAllocation) actualUsedByAllocation.set(allocation.id, roundDays((actualUsedByAllocation.get(allocation.id) ?? 0) + days));
      else remainingByAllocation.set(allocation.id, roundDays(available - days));
      remaining = roundDays(remaining - days);
    }
    if (remaining <= 0.001) break;
  }
  return { rows, uncovered: Math.max(0, remaining) };
}

function compareTargets(a, b) { return a.allocationId.localeCompare(b.allocationId) || a.days - b.days; }
function sameTargets(a, b) {
  const left = [...a].sort(compareTargets); const right = [...b].sort(compareTargets);
  return left.length === right.length && left.every((row, index) => row.allocationId === right[index].allocationId && Math.abs(row.days - right[index].days) < 0.001);
}
function maxActiveBuckets(bucketPlans) {
  const counts = new Map();
  for (const row of bucketPlans) if (!row.expired && row.remainingDays > 0) counts.set(row.employeeId, (counts.get(row.employeeId) ?? 0) + 1);
  return Math.max(0, ...counts.values());
}

async function audit(client, actorId, action, entityType, entityId, previousState, newState, reason) {
  await client.query(
    `INSERT INTO audit_logs (actor_id, actor_role, action, entity_type, entity_id, previous_state, new_state, reason)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8)`,
    [actorId, actorId ? "SUPER_ADMIN" : null, action, entityType, entityId, JSON.stringify(previousState ?? null), JSON.stringify(newState ?? null), reason],
  );
}

async function persistPlan(plan) {
  const { data, bucketPlans, reconstructedHistory, reservationTargetsByRequest } = plan;
  const actorId = data.actorId;
  if (plan.policyChanged) {
    await client.query("UPDATE leave_policies SET entitlement_schedule='PROGRESSIVE_16_17_18', expiration_years=2, first_year_entitlement=16, updated_at=now() WHERE id=$1", [data.policy.id]);
    await audit(client, actorId, "ANNUAL_LEAVE_POLICY_LOCKED_TO_APPROVED_RULES", "leave_policy", data.policy.id,
      { entitlementSchedule: data.policy.entitlement_schedule, expirationYears: Number(data.policy.expiration_years), firstYearEntitlement: Number(data.policy.first_year_entitlement) },
      { entitlementSchedule: "PROGRESSIVE_16_17_18", expirationYears: 2, firstYearEntitlement: 16 },
      "Applied fixed entitlement formula and two Ethiopian-year bucket validity from the approved annual leave specification.");
  }

  for (const allocation of bucketPlans) {
    const old = allocation.old;
    const next = {
      serviceYear: allocation.serviceYear,
      entitlementDays: money(allocation.originalDays),
      adjustedDays: money(allocation.adjustedDays),
      usedDays: money(allocation.usedDays),
      expiredDays: money(allocation.expiredDays),
      remainingDays: money(allocation.remainingDays),
      availableFromEt: allocation.availableEt,
      availableFromDate: allocation.earnedDate,
      expiresEt: allocation.expiryEt,
      expiresOn: allocation.expiresOn,
      status: allocation.status,
    };
    const changed = !old || Number(old.original_days) !== allocation.originalDays || Number(old.used_days) !== allocation.usedDays || Number(old.expired_days) !== allocation.expiredDays || Number(old.remaining_days) !== allocation.remainingDays || old.earned_date !== allocation.earnedDate || old.expires_on !== allocation.expiresOn || Number(old.earned_et_year) !== allocation.availableEt.year || Number(old.earned_et_month) !== allocation.availableEt.month || Number(old.earned_et_day) !== allocation.availableEt.day || Number(old.expires_et_year) !== allocation.expiryEt.year || Number(old.expires_et_month) !== allocation.expiryEt.month || Number(old.expires_et_day) !== allocation.expiryEt.day || old.status !== allocation.status;
    if (allocation.newlyCreated) {
      await client.query(
        `INSERT INTO leave_allocations (id, employee_id, service_year, et_entitlement_year, earned_date, earned_et_year, earned_et_month, earned_et_day,
         original_days, adjusted_days, used_days, expired_days, remaining_days, expires_on, expires_et_year, expires_et_month, expires_et_day, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
        [allocation.id, allocation.employeeId, allocation.serviceYear, allocation.availableEt.year, allocation.earnedDate, allocation.availableEt.year, allocation.availableEt.month, allocation.availableEt.day,
          money(allocation.originalDays), money(allocation.adjustedDays), money(allocation.usedDays), money(allocation.expiredDays), money(allocation.remainingDays), allocation.expiresOn, allocation.expiryEt.year, allocation.expiryEt.month, allocation.expiryEt.day, allocation.status],
      );
    } else {
      await client.query(
        `UPDATE leave_allocations SET et_entitlement_year=$1, earned_date=$2, earned_et_year=$3, earned_et_month=$4, earned_et_day=$5,
         original_days=$6, used_days=$7, expired_days=$8, remaining_days=$9, expires_on=$10, expires_et_year=$11, expires_et_month=$12, expires_et_day=$13, status=$14, updated_at=now()
         WHERE id=$15`,
        [allocation.availableEt.year, allocation.earnedDate, allocation.availableEt.year, allocation.availableEt.month, allocation.availableEt.day, money(allocation.originalDays), money(allocation.usedDays), money(allocation.expiredDays), money(allocation.remainingDays), allocation.expiresOn, allocation.expiryEt.year, allocation.expiryEt.month, allocation.expiryEt.day, allocation.status, allocation.id],
      );
    }
    if (changed) await audit(client, actorId, allocation.newlyCreated ? "ANNUAL_LEAVE_HISTORY_BUCKET_CREATED" : "ANNUAL_LEAVE_QA_BUCKET_REBUILT", "leave_allocation", allocation.id,
      old ? { originalDays: old.original_days, usedDays: old.used_days, expiredDays: old.expired_days, remainingDays: old.remaining_days, earnedDate: old.earned_date, expiresOn: old.expires_on, status: old.status } : null,
      next,
      allocation.newlyCreated
        ? "Reconstructed a missing consecutive service-year bucket from the employee's recorded Ethiopian start date. Randomized usage is explicitly synthetic QA data."
        : "Rebuilt synthetic QA leave balances using the Ethiopian hire anniversary, the approved two-year entitlement progression, FIFO, and two-year expiry rules.");

    const entitlementTransaction = allocation.entitlementTransaction;
    if (entitlementTransaction) {
      const metadata = { ...(entitlementTransaction.metadata ?? {}), annualLeaveAlgorithm: "16 + floor((serviceYear - 1) / 2)", availableFromEt: allocation.availableEt, expiresEt: allocation.expiryEt };
      if (Number(entitlementTransaction.amount_days) !== allocation.originalDays || !entitlementTransaction.metadata?.annualLeaveAlgorithm) {
        await client.query("UPDATE leave_transactions SET amount_days=$1, reason=$2, metadata=$3::jsonb WHERE id=$4", [money(allocation.originalDays), `Completed service year ${allocation.serviceYear} annual leave entitlement under the approved two-year progression.`, JSON.stringify(metadata), entitlementTransaction.id]);
      }
    } else {
      await client.query(
        `INSERT INTO leave_transactions (allocation_id, employee_id, type, amount_days, reason, idempotency_key, actor_id, metadata)
         VALUES ($1,$2,'ENTITLEMENT',$3,$4,$5,$6,$7::jsonb) ON CONFLICT (idempotency_key) DO NOTHING`,
        [allocation.id, allocation.employeeId, money(allocation.originalDays), allocation.newlyCreated ? `Reconstructed service year ${allocation.serviceYear} entitlement for continuous QA employment history.` : `Completed service year ${allocation.serviceYear} annual leave entitlement under the approved two-year progression.`, `entitlement:${allocation.employeeId}:${allocation.serviceYear}`, actorId, JSON.stringify({ annualLeaveAlgorithm: "16 + floor((serviceYear - 1) / 2)", availableFromEt: allocation.availableEt, expiresEt: allocation.expiryEt, ...(allocation.newlyCreated ? { syntheticQA: true, reconstructedFromEmploymentDate: true } : {}) })],
      );
    }

    const expirationTransaction = allocation.expirationTransaction;
    if (allocation.expiredDays > 0) {
      const amount = money(-allocation.expiredDays);
      if (expirationTransaction) {
        const matchesPreviousExpiredBalance = old && Math.abs(Number(expirationTransaction.amount_days) + Number(old.expired_days)) < 0.001;
        if (!isSynthetic(expirationTransaction) && !matchesPreviousExpiredBalance && Math.abs(Number(expirationTransaction.amount_days) - Number(amount)) > 0.001) throw new Error(`Official expiration transaction ${expirationTransaction.id} requires manual reconciliation.`);
        if (Number(expirationTransaction.amount_days) !== Number(amount) || !expirationTransaction.metadata?.annualLeaveAlgorithm) {
          await client.query("UPDATE leave_transactions SET amount_days=$1, reason=$2, metadata=$3::jsonb WHERE id=$4", [amount, "Unused entitlement expired at the end of its two-year Ethiopian calendar validity.", JSON.stringify({ ...(expirationTransaction.metadata ?? {}), annualLeaveAlgorithm: "two Ethiopian years", expiryEt: allocation.expiryEt, ...(isSynthetic(expirationTransaction) ? { syntheticQA: true } : {}) }), expirationTransaction.id]);
        }
      } else {
        await client.query(
          `INSERT INTO leave_transactions (allocation_id, employee_id, type, amount_days, reason, idempotency_key, actor_id, metadata)
           VALUES ($1,$2,'EXPIRATION',$3,$4,$5,$6,$7::jsonb) ON CONFLICT (idempotency_key) DO NOTHING`,
          [allocation.id, allocation.employeeId, amount, "Unused entitlement expired at the end of its two-year Ethiopian calendar validity.", `allocation-expiry:${allocation.id}`, actorId, JSON.stringify({ annualLeaveAlgorithm: "two Ethiopian years", expiryEt: allocation.expiryEt, ...(allocation.newlyCreated ? { syntheticQA: true, reconstructedFromEmploymentDate: true } : {}) })],
        );
      }
    } else if (expirationTransaction) {
      if (!isSynthetic(expirationTransaction) && Math.abs(Number(expirationTransaction.amount_days)) > 0.001) throw new Error(`Official expiration transaction ${expirationTransaction.id} no longer matches this bucket; manual review is required.`);
      await client.query("DELETE FROM leave_transactions WHERE id=$1", [expirationTransaction.id]);
    }
  }

  const syntheticDeductions = plan.syntheticDeductions;
  if (syntheticDeductions.length) await client.query("DELETE FROM leave_transactions WHERE id = ANY($1::uuid[])", [syntheticDeductions.map((row) => row.id)]);
  for (const allocation of bucketPlans) {
    const idempotencyKey = `annual-leave-qa-usage-v1:${allocation.id}`;
    if (allocation.syntheticUsed <= 0) {
      await client.query("DELETE FROM leave_transactions WHERE idempotency_key=$1 AND metadata->>'syntheticQA'='true'", [idempotencyKey]);
      continue;
    }
    await client.query(
      `INSERT INTO leave_transactions (allocation_id, employee_id, type, amount_days, reason, idempotency_key, actor_id, metadata)
       VALUES ($1,$2,'DEDUCTION',$3,$4,$5,$6,$7::jsonb) ON CONFLICT (idempotency_key) DO UPDATE SET amount_days=EXCLUDED.amount_days, metadata=EXCLUDED.metadata`,
      [allocation.id, allocation.employeeId, money(-allocation.syntheticUsed), "Synthetic QA leave usage for balance and expiry testing; not linked to an employee request.", idempotencyKey, actorId, JSON.stringify({ syntheticQA: true, generator: "deterministic-v1", serviceYear: allocation.serviceYear })],
    );
  }

  for (const [requestId, targets] of reservationTargetsByRequest) {
    const oldRows = data.reservations.filter((row) => row.request_id === requestId && row.status === "RESERVED");
    const usedIds = new Set();
    for (const target of targets) {
      const existing = oldRows.find((row) => row.allocation_id === target.allocationId);
      if (existing) {
        await client.query("UPDATE leave_reservations SET days=$1, updated_at=now() WHERE id=$2", [money(target.days), existing.id]);
        usedIds.add(existing.allocation_id);
      } else {
        await client.query("INSERT INTO leave_reservations (request_id, allocation_id, days, status) VALUES ($1,$2,$3,'RESERVED')", [requestId, target.allocationId, money(target.days)]);
      }
    }
    const staleRows = oldRows.filter((row) => !usedIds.has(row.allocation_id) && !targets.some((target) => target.allocationId === row.allocation_id));
    if (staleRows.length) await client.query("DELETE FROM leave_reservations WHERE id = ANY($1::uuid[])", [staleRows.map((row) => row.id)]);
    if (!sameTargets(oldRows.map((row) => ({ allocationId: row.allocation_id, days: Number(row.days) })), targets)) {
      await audit(client, actorId, "LEAVE_RESERVATIONS_REALLOCATED_FIFO", "leave_request", requestId,
        oldRows.map((row) => ({ allocationId: row.allocation_id, days: Number(row.days) })), targets,
        "Reallocated still-open request reservations to the oldest eligible Ethiopian anniversary buckets without changing request days or approval status.");
    }
  }

  for (const history of reconstructedHistory) {
    const exists = await client.query(
      `SELECT 1 FROM audit_logs WHERE action='LEAVE_HISTORY_RECONSTRUCTED_QA' AND entity_type='employee' AND entity_id=$1 AND new_state->>'ruleVersion'='continuous-employment-v1' LIMIT 1`,
      [history.employeeId],
    );
    if (!exists.rowCount) await audit(client, actorId, "LEAVE_HISTORY_RECONSTRUCTED_QA", "employee", history.employeeId,
      { missingServiceYears: history.missingServiceYears },
      { ruleVersion: "continuous-employment-v1", completedYears: history.completedYears, reconstructedServiceYears: history.missingServiceYears },
      "Backfilled missing test-data earning periods from the employee's recorded start date, as requested. Synthetic QA usage is separated from approved leave request deductions.");
  }
}

try {
  if (apply) {
    await client.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('hayat-annual-leave-qa-rebuild-v1'))");
    await client.query("LOCK TABLE leave_policies, employees, leave_allocations, leave_requests, leave_deductions, leave_reservations, leave_transactions IN SHARE ROW EXCLUSIVE MODE");
  } else {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  }
  const data = await loadData(apply);
  const plan = buildPlan(data);
  if (apply) await persistPlan(plan);
  process.stdout.write(`${JSON.stringify(plan.report, null, 2)}\n`);
  if (apply) await client.query("COMMIT");
  else await client.query("ROLLBACK");
} catch (error) {
  await client.query("ROLLBACK").catch(() => undefined);
  throw error;
} finally {
  client.release();
  await pool.end();
}
