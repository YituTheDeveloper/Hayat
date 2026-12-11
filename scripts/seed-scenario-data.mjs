import { createHash, randomBytes, scrypt as scryptCallback } from "node:crypto";
import { promisify } from "node:util";
import { Pool } from "pg";
import {
  addEthiopianDays,
  addEthiopianYears,
  compareEthiopianDates,
  completedEthiopianServiceYears,
  ethiopianToGregorian,
  formatGregorianIso,
  todayInAddisAbaba,
} from "../packages/ethiopian-calendar/dist/index.js";

try { process.loadEnvFile(".env"); } catch { /* CI can inject environment variables directly. */ }

if (process.env.SEED_SCENARIO_DATA !== "YES") throw new Error("Set SEED_SCENARIO_DATA=YES to confirm inserting synthetic scenario data.");
if ([process.env.NODE_ENV, process.env.APP_ENV].some((value) => (value ?? "").toLowerCase() === "production")) throw new Error("Refusing to seed scenario data in a production environment.");

const connectionString = process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL;
if (!connectionString) throw new Error("Set DATABASE_URL_DIRECT or DATABASE_URL before seeding scenario data.");
const dryRun = process.env.DEMO_SEED_DRY_RUN === "YES";
const testPassword = "246810";
const scrypt = promisify(scryptCallback);
const pool = new Pool({ connectionString, max: 1, application_name: "hayat-scenario-data-seed" });
const client = await pool.connect();
const counts = { employeesAdded: 0, accountsAdded: 0, allocationsAdded: 0, certificatesAdded: 0 };
const newAccounts = [];

const scenarios = [
  { name: "Birtukan Alemu", gender: "Female", department: "Emergency Department", profession: "Emergency Nurse", experienceYears: 0.5, status: "ACTIVE", role: "EMPLOYEE", caseLabel: "six months of service; no completed annual entitlement", used: false },
  { name: "Mekdes Tadesse", gender: "Female", department: "Anesthesia", profession: "Anesthesia Nurse", experienceYears: 1, status: "ACTIVE", role: "EMPLOYEE", caseLabel: "first completed service year", used: true },
  { name: "Yohannes Bekele", gender: "Male", department: "OR Department", profession: "Surgical Technologist", experienceYears: 2, status: "ACTIVE", role: "DEPARTMENT_HEAD", caseLabel: "two service years with partially used leave", used: true },
  { name: "Hana Getachew", gender: "Female", department: "Surgical Ward", profession: "Surgical Ward Nurse", experienceYears: 3, status: "ACTIVE", role: "EMPLOYEE", caseLabel: "three completed service years", used: true },
  { name: "Dawit Worku", gender: "Male", department: "Pediatric Ward", profession: "Pediatrician", experienceYears: 5, status: "ACTIVE", role: "EMPLOYEE", caseLabel: "five years with carry-over and expiry history", used: false },
  { name: "Rahel Solomon", gender: "Female", department: "Medical Ward", profession: "Medical Ward Nurse", experienceYears: 10, status: "ACTIVE", role: "DEPARTMENT_HEAD", caseLabel: "ten years of service", used: true },
  { name: "Abebe Girma", gender: "Male", department: "ICT", profession: "ICT Officer", experienceYears: 27, status: "ACTIVE", role: "EMPLOYEE", caseLabel: "long service history", used: true },
  { name: "Saba Mekonnen", gender: "Female", department: "Laboratory", profession: "Laboratory Technologist", experienceYears: 7, status: "ON_LEAVE", role: "EMPLOYEE", caseLabel: "employee currently on leave", used: false },
  { name: "Natnael Kebede", gender: "Male", department: "Radiology", profession: "Radiographer", experienceYears: 12, status: "SUSPENDED", role: null, caseLabel: "suspended employment status", used: false },
  { name: "Meseret Assefa", gender: "Female", department: "Pharmacy", profession: "Clinical Pharmacist", experienceYears: 15, status: "TERMINATED", role: null, caseLabel: "terminated employment status", used: false },
  { name: "Samuel Desta", gender: "Male", department: "Outpatient Department", profession: "Family Medicine Physician", experienceYears: 20, status: "ACTIVE", role: "DEPARTMENT_HEAD", caseLabel: "twenty years of service", used: true },
  { name: "Eden Hailu", gender: "Female", department: "Intensive Care Unit", profession: "Critical Care Nurse", experienceYears: 25, status: "ACTIVE", role: "EMPLOYEE", caseLabel: "twenty-five years with old expired allocations", used: false },
  { name: "Fitsum Berhanu", gender: "Male", department: "Maternity Ward", profession: "Obstetrician", experienceYears: 1, status: "ACTIVE", role: "EMPLOYEE", caseLabel: "one year in a different clinical unit", used: false },
  { name: "Tsion Nigussie", gender: "Female", department: "Neonatal Unit", profession: "Neonatal Nurse", experienceYears: 2, status: "ACTIVE", role: "EMPLOYEE", caseLabel: "two years with unused carry-over", used: false },
  { name: "Henok Demissie", gender: "Male", department: "Administration", profession: "HR Officer", experienceYears: 3, status: "ACTIVE", role: "EMPLOYEE", caseLabel: "three years in administration", used: true },
  { name: "Liya Fikre", gender: "Female", department: "Emergency Department", profession: "Paramedic", experienceYears: 8, status: "ACTIVE", role: "EMPLOYEE", caseLabel: "eight years with partial use", used: true },
  { name: "Muluken Ayele", gender: "Male", department: "Surgical Ward", profession: "General Surgeon", experienceYears: 18, status: "ACTIVE", role: "EMPLOYEE", caseLabel: "eighteen years of service", used: false },
  { name: "Mahlet Wolde", gender: "Female", department: "ICT", profession: "Health Information Systems Officer", experienceYears: 4, status: "ACTIVE", role: "EMPLOYEE", caseLabel: "four years with current leave eligibility", used: false },
  { name: "Tewodros Solomon", gender: "Male", department: "Pharmacy", profession: "Pharmacy Technician", experienceYears: 6, status: "ACTIVE", role: "EMPLOYEE", caseLabel: "six years with a verified credential", used: true },
];

function addDays(date, days) { return addEthiopianDays(date, days); }
function entitlementForYear(year) {
  if (!Number.isInteger(year) || year < 1) throw new RangeError("Service year must be a positive integer.");
  return 16 + Math.floor((year - 1) / 2);
}
function passwordHash(password) {
  return (async () => {
    const salt = randomBytes(16).toString("hex");
    const derived = await scrypt(password, salt, 64, { N: 16_384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
    return `scrypt$${salt}$${Buffer.from(derived).toString("hex")}`;
  })();
}
function fixturePdf(reference) {
  const content = `BT /F1 16 Tf 54 770 Td (SYNTHETIC TEST CERTIFICATE) Tj 0 -30 Td /F1 11 Tf (Reference: ${reference}) Tj 0 -22 Td (For system testing only - not an official credential.) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(content, "ascii")} >>\nstream\n${content}\nendstream`,
  ];
  let body = "%PDF-1.4\n";
  const offsets = [0];
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(Buffer.byteLength(body, "ascii"));
    body += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(body, "ascii");
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) body += `${String(offset).padStart(10, "0")} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(body, "ascii");
}

try {
  await client.query("BEGIN");
  const { rows: admins } = await client.query("SELECT id FROM users WHERE role = 'SUPER_ADMIN' AND active = true ORDER BY created_at LIMIT 1");
  const { rows: departmentRows } = await client.query("SELECT id, name FROM departments WHERE active = true");
  const { rows: maxRows } = await client.query("SELECT COALESCE(MAX(CASE WHEN employee_id ~ '^HH/EMP/[0-9]+$' THEN substring(employee_id from '[0-9]+$')::integer END),0)::integer AS max_id FROM employees");
  const superAdminId = admins[0]?.id;
  if (!superAdminId) throw new Error("An active Super Admin is required to seed scenario records.");
  const departmentByName = new Map(departmentRows.map((row) => [row.name, row.id]));
  for (const scenario of scenarios) if (!departmentByName.has(scenario.department)) throw new Error(`Create an active ${scenario.department} department before seeding scenario users.`);
  const today = todayInAddisAbaba();
  let nextEmployeeNumber = Number(maxRows[0].max_id) + 1;
  const employeeRecords = [];

  for (let index = 0; index < scenarios.length; index += 1) {
    const scenario = scenarios[index];
    const markerPhone = `+251-000-900-${String(index + 1).padStart(3, "0")}`;
    const existing = await client.query("SELECT id, employee_id FROM employees WHERE telephone = $1 LIMIT 1", [markerPhone]);
    const employmentEt = scenario.experienceYears === 0.5 ? addDays(today, -180) : addEthiopianYears(today, -scenario.experienceYears);
    const employmentGregorian = formatGregorianIso(ethiopianToGregorian(employmentEt));
    let id = existing.rows[0]?.id;
    let employeeId = existing.rows[0]?.employee_id;

    if (!existing.rowCount) {
      employeeId = `HH/EMP/${String(nextEmployeeNumber++).padStart(3, "0")}`;
      const inserted = await client.query(
        `INSERT INTO employees (employee_id, full_name, gender, employment_date, employment_et_year, employment_et_month, employment_et_day, department_id, profession, education, specialization, telephone, employment_status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
        [employeeId, scenario.name, scenario.gender, employmentGregorian, employmentEt.year, employmentEt.month, employmentEt.day, departmentByName.get(scenario.department), scenario.profession, "Synthetic QA profile", `Synthetic test case: ${scenario.caseLabel}.`, markerPhone, scenario.status],
      );
      id = inserted.rows[0].id;
      counts.employeesAdded += 1;
      await client.query(
        "INSERT INTO audit_logs (actor_id, actor_role, action, entity_type, entity_id, new_state, reason) VALUES ($1,'SUPER_ADMIN','QA_SCENARIO_EMPLOYEE_CREATED','employee',$2,$3,$4)",
        [superAdminId, id, JSON.stringify({ employeeId, caseLabel: scenario.caseLabel, syntheticScenario: true }), "Synthetic employee fixture for application testing."],
      );
    }
    const record = { ...scenario, id, employeeId, employmentEt };
    employeeRecords.push(record);

    if (scenario.role) {
      const existingAccount = await client.query("SELECT id, role, employee_id FROM users WHERE login_id = $1 LIMIT 1", [employeeId]);
      if (existingAccount.rowCount) {
        const account = existingAccount.rows[0];
        if (account.role !== scenario.role || account.employee_id !== id) throw new Error(`Scenario login ID already belongs to another account: ${employeeId}`);
      } else {
        await client.query("INSERT INTO users (login_id, password_hash, role, employee_id, active) VALUES ($1,$2,$3,$4,true)", [employeeId, await passwordHash(testPassword), scenario.role, id]);
        counts.accountsAdded += 1;
        newAccounts.push({ loginId: employeeId, role: scenario.role });
      }
    }

    const completedYears = completedEthiopianServiceYears(employmentEt, today);
    if (["ACTIVE", "ON_LEAVE"].includes(scenario.status) && completedYears > 0) {
      for (let serviceYear = 1; serviceYear <= completedYears; serviceYear += 1) {
        const earnedEt = addEthiopianYears(employmentEt, serviceYear);
        const expiresEt = addEthiopianYears(earnedEt, 2);
        const expired = compareEthiopianDates(expiresEt, today) <= 0;
        const originalDays = entitlementForYear(serviceYear);
        // Realistic usage: expired buckets are mostly consumed; only a small remainder expires.
        const usageRoll = createHash("sha256").update(`hayat-scenario-usage:${employeeId}:${serviceYear}`).digest().readUInt32BE(0) % 100;
        let usedDays = 0;
        let expiredDays = 0;
        if (expired) {
          if (usageRoll < 68) {
            expiredDays = Math.min(usageRoll % 4, originalDays);
            usedDays = originalDays - expiredDays;
          } else if (usageRoll < 88) {
            usedDays = Math.floor(originalDays * (0.4 + ((usageRoll - 68) % 40) / 100));
            expiredDays = originalDays - usedDays;
          } else {
            usedDays = Math.floor(originalDays * 0.1);
            expiredDays = originalDays - usedDays;
          }
        } else {
          usedDays = scenario.used && serviceYear === completedYears ? 2 : 0;
        }
        const remainingDays = originalDays - usedDays - expiredDays;
        const earnedDate = formatGregorianIso(ethiopianToGregorian(earnedEt));
        const expiresOn = formatGregorianIso(ethiopianToGregorian(expiresEt));
        const allocation = await client.query(
          `INSERT INTO leave_allocations (employee_id, service_year, et_entitlement_year, earned_date, earned_et_year, earned_et_month, earned_et_day, original_days, adjusted_days, used_days, expired_days, remaining_days, expires_on, expires_et_year, expires_et_month, expires_et_day, status)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,0,$9,$10,$11,$12,$13,$14,$15,$16)
           ON CONFLICT (employee_id, service_year) DO NOTHING RETURNING id`,
          [id, serviceYear, earnedEt.year, earnedDate, earnedEt.year, earnedEt.month, earnedEt.day, originalDays.toFixed(0), usedDays.toFixed(0), expiredDays.toFixed(0), remainingDays.toFixed(0), expiresOn, expiresEt.year, expiresEt.month, expiresEt.day, expired ? "EXPIRED" : "ACTIVE"],
        );
        if (!allocation.rowCount) continue;
        counts.allocationsAdded += 1;
        const allocationId = allocation.rows[0].id;
        await client.query(
          "INSERT INTO leave_transactions (allocation_id, employee_id, type, amount_days, reason, idempotency_key, actor_id, metadata) VALUES ($1,$2,'ENTITLEMENT',$3,$4,$5,$6,$7) ON CONFLICT (idempotency_key) DO NOTHING",
          [allocationId, id, originalDays.toFixed(0), `Synthetic service year ${serviceYear} entitlement.`, `scenario-entitlement:${employeeId}:${serviceYear}`, superAdminId, JSON.stringify({ syntheticScenario: true, caseLabel: scenario.caseLabel })],
        );
        if (usedDays > 0) await client.query(
          "INSERT INTO leave_transactions (allocation_id, employee_id, type, amount_days, reason, idempotency_key, actor_id, metadata) VALUES ($1,$2,'DEDUCTION',$3,$4,$5,$6,$7) ON CONFLICT (idempotency_key) DO NOTHING",
          [allocationId, id, (-usedDays).toFixed(0), "Synthetic partially-used balance for leave testing.", `scenario-usage:${employeeId}:${serviceYear}`, superAdminId, JSON.stringify({ syntheticScenario: true })],
        );
        if (expired && expiredDays > 0) await client.query(
          "INSERT INTO leave_transactions (allocation_id, employee_id, type, amount_days, reason, idempotency_key, actor_id, metadata) VALUES ($1,$2,'EXPIRATION',$3,$4,$5,$6,$7) ON CONFLICT (idempotency_key) DO NOTHING",
          [allocationId, id, (-expiredDays).toFixed(0), "Synthetic expired leave balance for testing.", `scenario-expiry:${employeeId}:${serviceYear}`, superAdminId, JSON.stringify({ syntheticScenario: true })],
        );
      }
    }
  }

  const certificateScenarios = [
    { employeeIndex: 0, daysUntilExpiry: 7, status: "VERIFIED" },
    { employeeIndex: 1, daysUntilExpiry: 30, status: "VERIFIED" },
    { employeeIndex: 2, daysUntilExpiry: -5, status: "EXPIRED" },
    { employeeIndex: 3, daysUntilExpiry: 90, status: "VERIFIED" },
    { employeeIndex: 4, daysUntilExpiry: 15, status: "PENDING" },
    { employeeIndex: 5, daysUntilExpiry: null, status: "VERIFIED" },
    { employeeIndex: 6, daysUntilExpiry: -1, status: "VERIFIED" },
    { employeeIndex: 7, daysUntilExpiry: 60, status: "VERIFIED" },
  ];
  for (const [index, testCase] of certificateScenarios.entries()) {
    const employee = employeeRecords[testCase.employeeIndex];
    const issueEt = addEthiopianYears(today, -1);
    const expiresEt = testCase.daysUntilExpiry === null ? null : addDays(today, testCase.daysUntilExpiry);
    const certificateNumber = `QA-CERT-${employee.employeeId.replaceAll("/", "-")}`;
    const objectKey = `qa-scenarios/${employee.employeeId}/certificate-${index + 1}.pdf`;
    const pdf = fixturePdf(certificateNumber);
    const hash = createHash("sha256").update(pdf).digest("hex");
    const verified = ["VERIFIED", "EXPIRED"].includes(testCase.status);
    const inserted = await client.query(
      `INSERT INTO certificates (employee_id, certificate_name, category, qualification_title, issuing_institution, issuing_authority, certificate_number, issue_date, issue_et_year, issue_et_month, issue_et_day, expires_on, expires_et_year, expires_et_month, expires_et_day, status, remarks, storage_backend, file_data, object_key, original_file_name, mime_type, file_size, sha256, verified_by, verified_at, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,'DATABASE',$18,$19,$20,'application/pdf',$21,$22,$23,$24,$25)
       ON CONFLICT (object_key) DO NOTHING RETURNING id`,
      [employee.id, "Synthetic Professional Credential", "PROFESSIONAL_LICENSE", employee.profession, "Synthetic Ethiopian Training Institute", "Synthetic QA Authority", certificateNumber, formatGregorianIso(ethiopianToGregorian(issueEt)), issueEt.year, issueEt.month, issueEt.day, expiresEt ? formatGregorianIso(ethiopianToGregorian(expiresEt)) : null, expiresEt?.year ?? null, expiresEt?.month ?? null, expiresEt?.day ?? null, testCase.status, "Synthetic test record; not an official credential.", pdf, objectKey, `${certificateNumber}.pdf`, pdf.byteLength, hash, verified ? superAdminId : null, verified ? new Date() : null, superAdminId],
    );
    if (inserted.rowCount) counts.certificatesAdded += 1;
  }

  if (dryRun) await client.query("ROLLBACK");
  else await client.query("COMMIT");
  process.stdout.write(`${dryRun ? "Dry run" : "Seeded"} synthetic scenario data: ${JSON.stringify(counts)}${newAccounts.length ? `\nNew test logins (password ${testPassword}):\n${newAccounts.map((account) => `${account.loginId} · ${account.role}`).join("\n")}` : ""}\n`);
} catch (error) {
  await client.query("ROLLBACK").catch(() => undefined);
  process.stderr.write(`${error instanceof Error ? error.message : "Scenario seed failed."}\n`);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
