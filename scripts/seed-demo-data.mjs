import { createHash, randomBytes, randomInt, scrypt as scryptCallback } from "node:crypto";
import { promisify } from "node:util";
import { Pool } from "pg";
import {
  addEthiopianDays, addEthiopianYears, compareEthiopianDates, ethiopianToGregorian,
  formatGregorianIso, todayInAddisAbaba,
} from "../packages/ethiopian-calendar/dist/index.js";

try { process.loadEnvFile(".env"); } catch { /* CI may inject environment variables directly. */ }

if (process.env.SEED_DEMO_DATA !== "YES") throw new Error("Set SEED_DEMO_DATA=YES to confirm inserting synthetic demo data.");
if ([process.env.NODE_ENV, process.env.APP_ENV].some((value) => (value ?? "").toLowerCase() === "production")) throw new Error("Refusing to seed demo data in a production environment.");

const connectionString = process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL;
if (!connectionString) throw new Error("Set DATABASE_URL_DIRECT or DATABASE_URL before seeding demo data.");
const dryRun = process.env.DEMO_SEED_DRY_RUN === "YES";

const scrypt = promisify(scryptCallback);
const pool = new Pool({ connectionString, max: 1, application_name: "hayat-demo-data-seed" });
const client = await pool.connect();
const departments = [
  "Anesthesia", "OR Department", "Surgical Ward", "Pediatric Ward", "Medical Ward",
  "Emergency Department", "Intensive Care Unit", "Maternity Ward", "Neonatal Unit",
  "Laboratory", "Radiology", "Pharmacy", "Outpatient Department", "Administration", "ICT",
];
const people = [
  ["Abebe Tadesse", "Male"], ["Hana Bekele", "Female"], ["Dawit Mekonnen", "Male"],
  ["Selamawit Alemu", "Female"], ["Yonas Girma", "Male"], ["Rahel Tesfaye", "Female"],
  ["Mulugeta Kebede", "Male"], ["Eden Mengistu", "Female"], ["Daniel Worku", "Male"],
  ["Meseret Solomon", "Female"], ["Fitsum Hailu", "Male"], ["Tsion Getachew", "Female"],
  ["Samuel Berhanu", "Male"], ["Bethelhem Ayele", "Female"], ["Tewodros Assefa", "Male"],
  ["Lulit Kassahun", "Female"], ["Biruk Nigussie", "Male"], ["Genet Wolde", "Female"],
  ["Natnael Abreha", "Male"], ["Mahlet Fikre", "Female"], ["Henok Degu", "Male"],
  ["Saba Demissie", "Female"], ["Muluken Desta", "Male"], ["Kalkidan Tola", "Female"],
  ["Yonatan Alemayehu", "Male"], ["Almaz Tesfaye", "Female"], ["Ermias Haile", "Male"],
  ["Mahi Amanuel", "Female"], ["Fikru Kebede", "Male"], ["Tigist Demelash", "Female"],
  ["Nahom Lemma", "Male"], ["Selam Teshome", "Female"], ["Biniam Tefera", "Male"],
  ["Meron Lakew", "Female"], ["Tadesse Asrat", "Male"], ["Rahel Bekele", "Female"],
  ["Amanuel Birhanu", "Male"], ["Liya Dawit", "Female"], ["Kidist Kassa", "Female"],
  ["Getachew Mekuria", "Male"], ["Sara Yohannes", "Female"], ["Eyob Girma", "Male"],
  ["Beza Shewangizaw", "Female"], ["Yared Eshetu", "Male"], ["Kalkidan Fentahun", "Female"],
];
const departmentCycle = departments;
const professions = {
  "Anesthesia": ["Anesthesiologist", "Anesthesia Nurse", "Anesthesia Technician"],
  "OR Department": ["Operating Room Nurse", "Surgical Technologist", "Operating Room Technician"],
  "Surgical Ward": ["Surgical Ward Nurse", "General Surgeon", "Ward Clerk"],
  "Pediatric Ward": ["Pediatric Nurse", "Pediatrician", "Child Health Officer"],
  "Medical Ward": ["Medical Officer", "Medical Ward Nurse", "Clinical Nurse"],
  "Emergency Department": ["Emergency Physician", "Emergency Nurse", "Paramedic"],
  "Intensive Care Unit": ["Critical Care Nurse", "Intensivist", "ICU Technician"],
  "Maternity Ward": ["Midwife", "Obstetrician", "Maternity Nurse"],
  "Neonatal Unit": ["Neonatal Nurse", "Neonatologist", "Newborn Care Nurse"],
  "Laboratory": ["Laboratory Technologist", "Medical Laboratory Scientist", "Lab Technician"],
  "Radiology": ["Radiologist", "Radiographer", "Imaging Technician"],
  "Pharmacy": ["Hospital Pharmacist", "Clinical Pharmacist", "Pharmacy Technician"],
  "Outpatient Department": ["Outpatient Nurse", "Family Medicine Physician", "Patient Services Officer"],
  "Administration": ["HR Officer", "Finance Officer", "Records Administrator"],
  "ICT": ["ICT Officer", "Network Administrator", "Health Information Systems Officer"],
};
const education = {
  "Anesthesia": ["Doctor of Medicine", "BSc Nursing", "Diploma in Anesthesia"],
  "OR Department": ["BSc Nursing", "Diploma in Surgical Technology", "BSc Operating Theatre Technology"],
  "Surgical Ward": ["BSc Nursing", "Doctor of Medicine", "Diploma in Nursing"],
  "Pediatric Ward": ["BSc Nursing", "Doctor of Medicine", "BSc Public Health"],
  "Medical Ward": ["Doctor of Medicine", "BSc Nursing", "BSc Clinical Nursing"],
  "Emergency Department": ["Doctor of Medicine", "BSc Nursing", "Diploma in Emergency Medical Care"],
  "Intensive Care Unit": ["BSc Nursing", "Doctor of Medicine", "Diploma in Critical Care"],
  "Maternity Ward": ["BSc Midwifery", "Doctor of Medicine", "BSc Nursing"],
  "Neonatal Unit": ["BSc Nursing", "Doctor of Medicine", "Diploma in Neonatal Care"],
  "Laboratory": ["BSc Medical Laboratory Science", "MSc Laboratory Science", "Diploma in Laboratory Technology"],
  "Radiology": ["Doctor of Medicine", "BSc Radiography", "Diploma in Medical Imaging"],
  "Pharmacy": ["BSc Pharmacy", "MSc Clinical Pharmacy", "Diploma in Pharmacy"],
  "Outpatient Department": ["BSc Nursing", "Doctor of Medicine", "BSc Public Health"],
  "Administration": ["BA Management", "BA Accounting", "BA Health Information Management"],
  "ICT": ["BSc Computer Science", "BSc Information Technology", "BSc Health Informatics"],
};
const tenureYears = [2008, 2010, 2012, 2014, 2015, 2016, 2017, 2018, 2018];
const certificateCategories = ["PROFESSIONAL_LICENSE", "CLINICAL_TRAINING", "EDUCATION", "FIRST_AID_NURSING_ANESTHESIA_LAB", "OTHER"];
const certificateStatuses = ["VERIFIED", "PENDING", "EXPIRED", "VERIFIED", "REJECTED", "VERIFIED", "ARCHIVED"];
const certificateNames = ["Professional Registration License", "Clinical Skills Certificate", "Academic Qualification", "First Aid and Patient Safety", "Continuing Education Certificate"];
const institutions = ["Ethiopian Health Training Institute", "Addis Ababa University", "Ethiopian Nurses Association", "Federal Ministry of Health Training Center", "Hayat Hospital Learning and Development"];
const leavePlans = [
  { status: "PENDING" }, { status: "PENDING" }, { status: "PENDING" }, { status: "PENDING" },
  { status: "DEPARTMENT_APPROVED" }, { status: "DEPARTMENT_APPROVED" }, { status: "DEPARTMENT_APPROVED" },
  { status: "HR_APPROVED" }, { status: "HR_APPROVED" },
  { status: "FINAL_APPROVED" }, { status: "FINAL_APPROVED" },
  { status: "REJECTED" }, { status: "REJECTED" }, { status: "CANCELLED" },
  { status: "COMPLETED", pastDays: 45 }, { status: "COMPLETED", pastDays: 90 },
];
const today = todayInAddisAbaba();
const insertedCredentials = [];
const seedCounts = { departmentAdded: false, employeesAdded: 0, accountsAdded: 0, allocationsAdded: 0, leaveRequestsAdded: 0, certificatesAdded: 0, notificationsAdded: 0, importPreviewAdded: false };

function completedYears(start, end) {
  let years = end.year - start.year;
  if (end.month < start.month || (end.month === start.month && end.day < start.day)) years -= 1;
  return Math.max(0, years);
}

function countWorkingDays(start, returnDate) {
  let count = 0;
  for (let date = start; compareEthiopianDates(date, returnDate) < 0; date = addEthiopianDays(date, 1)) {
    const gregorian = ethiopianToGregorian(date);
    const weekday = new Date(Date.UTC(gregorian.year, gregorian.month - 1, gregorian.day)).getUTCDay();
    if (weekday !== 0 && weekday !== 6) count += 1;
  }
  return count;
}

function pdfBuffer(certificateNumber) {
  const content = `BT /F1 18 Tf 54 770 Td (DEMO CERTIFICATE - FOR TESTING ONLY) Tj 0 -32 Td /F1 12 Tf (Reference: ${certificateNumber}) Tj 0 -24 Td (Synthetic sample document; not an official credential.) Tj ET`;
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

async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const derived = await scrypt(password, salt, 64, { N: 16_384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${salt}$${Buffer.from(derived).toString("hex")}`;
}

async function ensureDemoAccount({ loginId, role, employeeId, password }) {
  const [existing] = (await client.query("SELECT id, role, employee_id FROM users WHERE login_id = $1 LIMIT 1", [loginId])).rows;
  if (existing) {
    if (existing.role !== role || existing.employee_id !== employeeId) throw new Error(`Existing demo account does not match expected role/link: ${loginId}`);
    return existing;
  }
  const passwordHash = await hashPassword(password);
  const { rows } = await client.query(
    "INSERT INTO users (login_id, password_hash, role, employee_id, active) VALUES ($1,$2,$3,$4,true) RETURNING id, role, employee_id",
    [loginId, passwordHash, role, employeeId ?? null],
  );
  seedCounts.accountsAdded += 1;
  insertedCredentials.push({ loginId, password, role });
  return rows[0];
}

try {
  await client.query("BEGIN");
  for (const name of departments) {
    const result = await client.query("INSERT INTO departments (name) VALUES ($1) ON CONFLICT (name) DO NOTHING RETURNING id", [name]);
    if (name === "ICT" && result.rowCount) seedCounts.departmentAdded = true;
  }
  const departmentRows = await client.query("SELECT id, name, active FROM departments");
  const departmentByName = new Map(departmentRows.rows.map((row) => [row.name, row]));
  for (const name of departments) if (!departmentByName.get(name)?.active) throw new Error(`Department must be active for demo employees: ${name}`);

  const adminResult = await client.query("SELECT id FROM users WHERE role = 'SUPER_ADMIN' AND active = true ORDER BY created_at LIMIT 1");
  if (!adminResult.rowCount) throw new Error("An active Super Admin is required to seed audit and workflow records.");
  const superAdminId = adminResult.rows[0].id;
  const policyResult = await client.query("SELECT approval_stages FROM leave_policies WHERE active = true LIMIT 1");
  const approvalStages = policyResult.rows[0]?.approval_stages ?? ["DEPARTMENT", "HR", "FINAL"];

  const demoEmployees = [];
  for (let index = 0; index < people.length; index += 1) {
    const [fullName, gender] = people[index];
    const departmentName = departmentCycle[index % departmentCycle.length];
    const roleIndex = Math.floor(index / departmentCycle.length) % 3;
    const profession = professions[departmentName][roleIndex];
    const startYear = tenureYears[index % tenureYears.length];
    const yearOffset = startYear === 2018 ? 7 + (index % 6) : 1 + (index * 5 % 12);
    const employmentEt = { year: startYear, month: yearOffset, day: 4 + (index * 7 % 24) };
    const employmentGregorian = formatGregorianIso(ethiopianToGregorian(employmentEt));
    const employmentStatus = index === 13 ? "TERMINATED" : index === 27 ? "SUSPENDED" : [10, 24, 38].includes(index) ? "ON_LEAVE" : "ACTIVE";
    const employeeId = `HH/EMP/${String(index + 1).padStart(3, "0")}`;
    const degree = education[departmentName][roleIndex];
    const specialization = departmentName === "ICT"
      ? ["Infrastructure and support", "Enterprise networking", "Clinical information systems"][roleIndex]
      : departmentName === "Pharmacy"
        ? ["Dispensary services", "Medication safety", "Supply management"][roleIndex]
        : ["Patient care", "Clinical practice", "Quality and safety"][roleIndex];
    const telephone = `+251-000-000-${String(index + 1).padStart(3, "0")}`;
    const result = await client.query(
      `INSERT INTO employees (employee_id, full_name, gender, employment_date, employment_et_year, employment_et_month, employment_et_day, department_id, profession, education, specialization, telephone, employment_status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       ON CONFLICT (employee_id) DO NOTHING RETURNING id`,
      [employeeId, fullName, gender, employmentGregorian, employmentEt.year, employmentEt.month, employmentEt.day, departmentByName.get(departmentName).id, profession, degree, specialization, telephone, employmentStatus],
    );
    let id = result.rows[0]?.id;
    if (!id) {
      const existing = await client.query("SELECT id FROM employees WHERE employee_id = $1 LIMIT 1", [employeeId]);
      id = existing.rows[0]?.id;
    } else {
      seedCounts.employeesAdded += 1;
      await client.query(
        "INSERT INTO audit_logs (actor_id, actor_role, action, entity_type, entity_id, new_state, reason) VALUES ($1,'SUPER_ADMIN','DEMO_EMPLOYEE_CREATED','employee',$2,$3,$4)",
        [superAdminId, id, JSON.stringify({ employeeId, fullName, department: departmentName, syntheticDemo: true }), "Synthetic record inserted for website testing."],
      );
    }
    demoEmployees.push({ id, employeeId, fullName, gender, departmentName, departmentId: departmentByName.get(departmentName).id, profession, education: degree, specialization, employmentStatus, employmentEt });
  }

  const demoEmployeeAccount = await ensureDemoAccount({
    loginId: demoEmployees[0].employeeId, role: "EMPLOYEE", employeeId: demoEmployees[0].id,
    password: String(randomInt(100_000, 1_000_000)),
  });
  const ictHead = demoEmployees.find((employee) => employee.departmentName === "ICT" && employee.employmentStatus === "ACTIVE");
  if (!ictHead) throw new Error("Could not find an active demo ICT employee for the department-head account.");
  const ictHeadAccount = await ensureDemoAccount({
    loginId: ictHead.employeeId, role: "DEPARTMENT_HEAD", employeeId: ictHead.id,
    password: String(randomInt(100_000, 1_000_000)),
  });
  const demoHrAccount = await ensureDemoAccount({
    loginId: "HH/HR/001", role: "HR_ADMIN", employeeId: null,
    password: String(randomInt(100_000, 1_000_000)),
  });

  const currentAllocations = new Map();
  for (let index = 0; index < demoEmployees.length; index += 1) {
    const employee = demoEmployees[index];
    if (!["ACTIVE", "ON_LEAVE"].includes(employee.employmentStatus)) continue;
    const yearsOfService = completedYears(employee.employmentEt, today);
    if (!yearsOfService) continue;
    for (let serviceYear = 1; serviceYear <= yearsOfService; serviceYear += 1) {
      const earnedEt = addEthiopianYears(employee.employmentEt, serviceYear);
      const expiresEt = addEthiopianYears(earnedEt, 2);
      const expired = compareEthiopianDates(expiresEt, today) <= 0;
      const originalDays = 16 + Math.floor((serviceYear - 1) / 2);
      // Realistic usage: most employees consume nearly all of an expired bucket;
      // only a small remainder expires. Partial and mostly-unused buckets stay rare.
      const usageRoll = createHash("sha256").update(`hayat-demo-usage:${employee.id}:${serviceYear}`).digest().readUInt32BE(0) % 100;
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
        usedDays = serviceYear === yearsOfService - 1 && index % 5 === 0 ? 2 : 0;
      }
      const remainingDays = originalDays - usedDays - expiredDays;
      const earnedDate = formatGregorianIso(ethiopianToGregorian(earnedEt));
      const expiresOn = formatGregorianIso(ethiopianToGregorian(expiresEt));
      const { rows } = await client.query(
        `INSERT INTO leave_allocations (employee_id, service_year, et_entitlement_year, earned_date, earned_et_year, earned_et_month, earned_et_day, original_days, adjusted_days, used_days, expired_days, remaining_days, expires_on, expires_et_year, expires_et_month, expires_et_day, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,0,$9,$10,$11,$12,$13,$14,$15,$16)
         ON CONFLICT (employee_id, service_year) DO NOTHING RETURNING id`,
        [employee.id, serviceYear, earnedEt.year, earnedDate, earnedEt.year, earnedEt.month, earnedEt.day, originalDays.toFixed(0), usedDays.toFixed(0), expiredDays.toFixed(0), remainingDays.toFixed(0), expiresOn, expiresEt.year, expiresEt.month, expiresEt.day, expired ? "EXPIRED" : "ACTIVE"],
      );
      let allocationId = rows[0]?.id;
      if (!allocationId) allocationId = (await client.query("SELECT id FROM leave_allocations WHERE employee_id=$1 AND service_year=$2", [employee.id, serviceYear])).rows[0]?.id;
      if (!allocationId) throw new Error(`Unable to locate leave allocation for ${employee.employeeId}, service year ${serviceYear}.`);
      if (rows[0]) {
        seedCounts.allocationsAdded += 1;
        await client.query(
          "INSERT INTO leave_transactions (allocation_id, employee_id, type, amount_days, reason, idempotency_key, actor_id, metadata) VALUES ($1,$2,'ENTITLEMENT',$3,$4,$5,$6,$7)",
          [allocationId, employee.id, originalDays.toFixed(0), "Demo entitlement allocation for workflow testing.", `demo-entitlement:${employee.employeeId}:${serviceYear}`, superAdminId, JSON.stringify({ serviceYear, syntheticDemo: true })],
        );
        if (usedDays > 0) await client.query(
          "INSERT INTO leave_transactions (allocation_id, employee_id, type, amount_days, reason, idempotency_key, actor_id, metadata) VALUES ($1,$2,'DEDUCTION',$3,$4,$5,$6,$7)",
          [allocationId, employee.id, (-usedDays).toFixed(0), "Synthetic historical leave usage for workflow testing.", `demo-usage:${employee.employeeId}:${serviceYear}`, superAdminId, JSON.stringify({ serviceYear, syntheticDemo: true })],
        );
        if (expiredDays > 0) await client.query(
          "INSERT INTO leave_transactions (allocation_id, employee_id, type, amount_days, reason, idempotency_key, actor_id, metadata) VALUES ($1,$2,'EXPIRATION',$3,$4,$5,$6,$7)",
          [allocationId, employee.id, (-expiredDays).toFixed(0), "Demo expired allocation for workflow testing.", `demo-expiration:${employee.employeeId}:${serviceYear}`, superAdminId, JSON.stringify({ serviceYear, syntheticDemo: true })],
        );
      }
      if (serviceYear === yearsOfService && !expired) currentAllocations.set(employee.id, { id: allocationId, earnedDate, expiresOn, remainingDays });
    }
  }

  const eligibleEmployees = demoEmployees.filter((employee) => ["ACTIVE", "ON_LEAVE"].includes(employee.employmentStatus) && currentAllocations.has(employee.id));
  const completedEmployees = eligibleEmployees.filter((employee) => completedYears(employee.employmentEt, today) >= 2);
  let ordinaryIndex = 0; let completedIndex = 0;
  for (let index = 0; index < leavePlans.length; index += 1) {
    const plan = leavePlans[index];
    const completed = plan.status === "COMPLETED";
    const employee = completed ? completedEmployees[completedIndex++] : eligibleEmployees[ordinaryIndex++];
    if (!employee) throw new Error("Not enough eligible demo employees to create the leave sample set.");
    let startEt = completed ? addEthiopianDays(today, -30 - (completedIndex * 25)) : addEthiopianDays(today, 15 + (index * 9));
    let returnEt = addEthiopianDays(startEt, 5);
    let requestedDays = countWorkingDays(startEt, returnEt);
    const currentAllocation = currentAllocations.get(employee.id);
    let allocation = currentAllocation;
    if (completed) {
      const candidates = await client.query(
        `SELECT id, earned_date AS "earnedDate", expires_on AS "expiresOn", remaining_days AS "remainingDays" FROM leave_allocations
         WHERE employee_id=$1 AND status='ACTIVE' AND earned_date <= $2 AND expires_on >= $3 ORDER BY earned_date DESC`,
        [employee.id, formatGregorianIso(ethiopianToGregorian(startEt)), formatGregorianIso(ethiopianToGregorian(returnEt))],
      );
      allocation = candidates.rows[0];
      if (!allocation) throw new Error(`No valid historical allocation found for completed demo leave: ${employee.employeeId}.`);
    }
    if (requestedDays <= 0 || Number(allocation.remainingDays) < requestedDays) {
      returnEt = addEthiopianDays(startEt, 3);
      requestedDays = countWorkingDays(startEt, returnEt);
    }
    if (requestedDays <= 0 || Number(allocation.remainingDays) < requestedDays) throw new Error(`Insufficient demo balance for ${employee.employeeId}.`);

    const startGregorian = formatGregorianIso(ethiopianToGregorian(startEt));
    const returnGregorian = formatGregorianIso(ethiopianToGregorian(returnEt));
    const cancelledAt = plan.status === "CANCELLED" ? new Date() : null;
    const deductedAt = completed ? new Date() : null;
    const reason = `Synthetic QA fixture DEMO-LEAVE-${String(index + 1).padStart(2, "0")}: ${plan.status.toLowerCase().replaceAll("_", " ")} workflow.`;
    const existingRequest = await client.query("SELECT id FROM leave_requests WHERE reason=$1 LIMIT 1", [reason]);
    if (existingRequest.rowCount) continue;
    const inserted = await client.query(
      `INSERT INTO leave_requests (employee_id, start_date, start_et_year, start_et_month, start_et_day, return_date, return_et_year, return_et_month, return_et_day, requested_days, approval_stages, reason, status, created_by, deducted_at, cancelled_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
       ON CONFLICT DO NOTHING RETURNING id`,
      [employee.id, startGregorian, startEt.year, startEt.month, startEt.day, returnGregorian, returnEt.year, returnEt.month, returnEt.day, requestedDays.toFixed(0), JSON.stringify(approvalStages), reason, plan.status, superAdminId, deductedAt, cancelledAt],
    );
    if (!inserted.rowCount) continue;
    const requestId = inserted.rows[0].id;
    seedCounts.leaveRequestsAdded += 1;

    let approvedStages = [];
    let rejectedStage = null;
    if (plan.status === "DEPARTMENT_APPROVED") approvedStages = approvalStages.includes("DEPARTMENT") ? ["DEPARTMENT"] : approvalStages.slice(0, 1);
    if (plan.status === "HR_APPROVED") approvedStages = approvalStages.slice(0, Math.max(1, approvalStages.indexOf("HR") + 1));
    if (["FINAL_APPROVED", "COMPLETED"].includes(plan.status)) approvedStages = approvalStages;
    if (plan.status === "REJECTED") {
      rejectedStage = approvalStages.includes("HR") ? "HR" : approvalStages.at(-1);
      const rejectedIndex = approvalStages.indexOf(rejectedStage);
      approvedStages = approvalStages.slice(0, Math.max(0, rejectedIndex));
    }
    for (const stage of approvedStages) await client.query(
      "INSERT INTO leave_request_approvals (request_id, stage, action, reviewer_id, remarks) VALUES ($1,$2,'APPROVED',$3,$4)",
      [requestId, stage, superAdminId, "Synthetic demo workflow history."],
    );
    if (rejectedStage) await client.query(
      "INSERT INTO leave_request_approvals (request_id, stage, action, reviewer_id, remarks) VALUES ($1,$2,'REJECTED',$3,$4)",
      [requestId, rejectedStage, superAdminId, "Synthetic demo rejection record for UI testing."],
    );

    const reservationStatus = completed ? "CONSUMED" : ["CANCELLED", "REJECTED"].includes(plan.status) ? "RELEASED" : "RESERVED";
    await client.query("INSERT INTO leave_reservations (request_id, allocation_id, days, status) VALUES ($1,$2,$3,$4)", [requestId, allocation.id, requestedDays.toFixed(0), reservationStatus]);
    if (completed) {
      const nextUsed = Number(allocation.remainingDays) - requestedDays;
      await client.query("UPDATE leave_allocations SET used_days = used_days + $1, remaining_days = remaining_days - $1, updated_at = now() WHERE id=$2", [requestedDays.toFixed(0), allocation.id]);
      await client.query("INSERT INTO leave_deductions (request_id, allocation_id, days) VALUES ($1,$2,$3)", [requestId, allocation.id, requestedDays.toFixed(0)]);
      await client.query(
        "INSERT INTO leave_transactions (allocation_id, employee_id, request_id, type, amount_days, reason, idempotency_key, actor_id, metadata) VALUES ($1,$2,$3,'DEDUCTION',$4,$5,$6,$7,$8)",
        [allocation.id, employee.id, requestId, (-requestedDays).toFixed(0), "Demo completed leave for testing balances.", `demo-deduction:${requestId}`, superAdminId, JSON.stringify({ remainingDays: nextUsed.toFixed(0), syntheticDemo: true })],
      );
    }
    await client.query(
      "INSERT INTO audit_logs (actor_id, actor_role, action, entity_type, entity_id, new_state, reason) VALUES ($1,'SUPER_ADMIN','DEMO_LEAVE_REQUEST_CREATED','leave_request',$2,$3,$4)",
      [superAdminId, requestId, JSON.stringify({ status: plan.status, employeeId: employee.employeeId, department: employee.departmentName, requestedDays, syntheticDemo: true }), "Synthetic workflow record for website testing."],
    );
  }

  const demoPdfCache = new Map();
  for (let index = 0; index < demoEmployees.length; index += 1) {
    const employee = demoEmployees[index];
    const certificateNumber = `DEMO-CERT-${String(index + 1).padStart(3, "0")}`;
    const existing = await client.query("SELECT id FROM certificates WHERE certificate_number=$1 LIMIT 1", [certificateNumber]);
    if (existing.rowCount) continue;
    const category = certificateCategories[index % certificateCategories.length];
    const status = certificateStatuses[index % certificateStatuses.length];
    const issueEt = addEthiopianDays(today, -700 + (index * 3));
    const isExpired = status === "EXPIRED";
    const expiryEt = index % 11 === 0 && !isExpired ? null : addEthiopianDays(today, isExpired ? -30 - index : 365 + index * 4);
    const issueDate = formatGregorianIso(ethiopianToGregorian(issueEt));
    const expiresOn = expiryEt ? formatGregorianIso(ethiopianToGregorian(expiryEt)) : null;
    const pdf = demoPdfCache.get(certificateNumber) ?? pdfBuffer(certificateNumber);
    demoPdfCache.set(certificateNumber, pdf);
    const sha256 = createHash("sha256").update(pdf).digest("hex");
    const verified = ["VERIFIED", "EXPIRED", "ARCHIVED"].includes(status);
    await client.query(
      `INSERT INTO certificates (employee_id, certificate_name, category, qualification_title, issuing_institution, issuing_authority, certificate_number, issue_date, issue_et_year, issue_et_month, issue_et_day, expires_on, expires_et_year, expires_et_month, expires_et_day, status, remarks, storage_backend, file_data, object_key, original_file_name, mime_type, file_size, sha256, verified_by, verified_at, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,'DATABASE',$18,$19,$20,'application/pdf',$21,$22,$23,$24,$25)`,
      [employee.id, certificateNames[index % certificateNames.length], category, employee.profession, institutions[index % institutions.length], "Demo Certification Authority", certificateNumber, issueDate, issueEt.year, issueEt.month, issueEt.day, expiresOn, expiryEt?.year ?? null, expiryEt?.month ?? null, expiryEt?.day ?? null, status, status === "REJECTED" ? "Synthetic rejection record for UI testing." : status === "ARCHIVED" ? "Synthetic archived record for UI testing." : "Synthetic test record; not an official credential.", pdf, `demo/${employee.employeeId}/certificates/${certificateNumber}.pdf`, `${certificateNumber}.pdf`, pdf.byteLength, sha256, verified ? superAdminId : null, verified ? new Date() : null, superAdminId],
    );
    seedCounts.certificatesAdded += 1;
    await client.query(
      "INSERT INTO audit_logs (actor_id, actor_role, action, entity_type, entity_id, new_state, reason) VALUES ($1,'SUPER_ADMIN','DEMO_CERTIFICATE_CREATED','certificate',$2,$3,$4)",
      [superAdminId, certificateNumber, JSON.stringify({ employeeId: employee.employeeId, certificateName: certificateNames[index % certificateNames.length], status, syntheticDemo: true }), "Synthetic certificate metadata and PDF file for website testing."],
    );
  }

  const demoNotifications = [
    ["SYSTEM", "Demo dataset is ready", "Synthetic Ethiopian employee records are available for testing. No real employee data was added."],
    ["LEAVE_REQUEST", "Demo leave requests added", "Test requests include pending, approved, rejected, cancelled and completed examples."],
    ["CERTIFICATE_EXPIRATION", "Demo credential statuses added", "The register includes verified, pending, expired, rejected and archived sample files."],
    ["SYSTEM", "ICT department added", "ICT is available for employee assignment and department filtering."],
  ];
  for (let index = 0; index < demoNotifications.length; index += 1) {
    const [type, title, message] = demoNotifications[index];
    const result = await client.query(
      "INSERT INTO notifications (recipient_id, type, event_key, title, message, payload) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (event_key) DO NOTHING RETURNING id",
      [superAdminId, type, `demo:hayat:data-seed:${index + 1}`, title, message, JSON.stringify({ syntheticDemo: true })],
    );
    seedCounts.notificationsAdded += result.rowCount;
  }

  const existingBatch = await client.query("SELECT id FROM import_batches WHERE created_by=$1 AND file_name='DEMO_EMPLOYEE_IMPORT_PREVIEW.csv' LIMIT 1", [superAdminId]);
  if (!existingBatch.rowCount) {
    const preview = { rowCount: 3, validRows: 2, invalidRows: 1, creates: 2, potentialDuplicates: 0 };
    const batch = await client.query(
      "INSERT INTO import_batches (type, status, file_name, preview, created_by) VALUES ('EMPLOYEES','PREVIEW','DEMO_EMPLOYEE_IMPORT_PREVIEW.csv',$1,$2) RETURNING id",
      [JSON.stringify(preview), superAdminId],
    );
    const rows = [
      { employee_id: "HH/EMP/901", full_name: "Demo Hana Bekele", gender: "Female", employment_date: "2018-03-10", department: "ICT", profession: "ICT Support Officer", employment_status: "ACTIVE" },
      { employee_id: "HH/EMP/902", full_name: "Demo Dawit Mekonnen", gender: "Male", employment_date: "2018-06-14", department: "Laboratory", profession: "Laboratory Technologist", employment_status: "ACTIVE" },
      { employee_id: "HH/EMP/903", full_name: "Demo Selamawit Alemu", gender: "Female", employment_date: "2018-09-18", department: "Unknown Test Unit", profession: "Nurse", employment_status: "ACTIVE" },
    ];
    for (let index = 0; index < rows.length; index += 1) {
      const errors = index === 2 ? ["Unknown or inactive department: Unknown Test Unit"] : [];
      await client.query("INSERT INTO import_rows (batch_id, row_number, row_data, errors, reconciliation) VALUES ($1,$2,$3,$4,$5)", [batch.rows[0].id, index + 2, JSON.stringify(rows[index]), JSON.stringify(errors), JSON.stringify({ syntheticDemo: true })]);
    }
    await client.query("INSERT INTO audit_logs (actor_id, actor_role, action, entity_type, entity_id, new_state, reason) VALUES ($1,'SUPER_ADMIN','DEMO_IMPORT_PREVIEW_CREATED','import_batch',$2,$3,$4)", [superAdminId, batch.rows[0].id, JSON.stringify(preview), "Synthetic import preview for UI testing; not committed."]);
    seedCounts.importPreviewAdded = true;
  }

  if (dryRun) await client.query("ROLLBACK");
  else await client.query("COMMIT");
  const totals = await client.query(`SELECT
    (SELECT count(*)::int FROM departments) AS departments,
    (SELECT count(*)::int FROM employees WHERE deleted_at IS NULL) AS employees,
    (SELECT count(*)::int FROM users) AS accounts,
    (SELECT count(*)::int FROM leave_allocations) AS allocations,
    (SELECT count(*)::int FROM leave_requests) AS leave_requests,
    (SELECT count(*)::int FROM certificates) AS certificates,
    (SELECT count(*)::int FROM notifications) AS notifications,
    (SELECT count(*)::int FROM import_batches) AS import_batches,
    (SELECT count(*)::int FROM audit_logs) AS audit_events`);
  console.log(JSON.stringify({ mode: dryRun ? "dry-run; database unchanged" : "inserted synthetic demo records", inserted: seedCounts, totals: totals.rows[0], demoLoginCredentials: dryRun ? [] : insertedCredentials }, null, 2));
} catch (error) {
  await client.query("ROLLBACK").catch(() => undefined);
  throw error;
} finally {
  client.release();
  await pool.end();
}
