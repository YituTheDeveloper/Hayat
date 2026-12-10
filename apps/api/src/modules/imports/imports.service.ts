import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import ExcelJS from "exceljs";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { auditLogs, departments, employees, importBatches, importRows, leaveAllocations } from "@hayat/database";
import type { ActorContext } from "@hayat/shared";
import { compareEthiopianDates, ethiopianToGregorian, formatGregorianIso, todayInAddisAbaba } from "@hayat/ethiopian-calendar";
import { parseEthiopianDate } from "../../common/ethiopian-date.js";
import { DatabaseService } from "../../database/database.module.js";
import { employeeIdFromBase, nextEmployeeId } from "../../common/employee-id.js";

type ImportType = "EMPLOYEES" | "HISTORICAL_ALLOCATIONS";
type ParsedImportRow = { rowNumber: number; rowData: Record<string, unknown>; errors: string[]; reconciliation?: Record<string, unknown> };

@Injectable()
export class ImportsService {
  constructor(private readonly database: DatabaseService) {}

  async preview(file: Express.Multer.File, type: ImportType, actor: ActorContext) {
    if (!file?.buffer?.length) throw new BadRequestException("Select an .xlsx or .csv file to preview.");
    if (!file.originalname.toLowerCase().endsWith(".xlsx") && !file.originalname.toLowerCase().endsWith(".csv")) throw new BadRequestException("Only .xlsx and .csv import files are supported.");
    let matrix: unknown[][];
    if (file.originalname.toLowerCase().endsWith(".csv")) matrix = parseCsv(file.buffer.toString("utf8"));
    else {
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(file.buffer as never);
      const sheet = workbook.worksheets[0];
      if (!sheet) throw new BadRequestException("The workbook must contain a worksheet.");
      matrix = Array.from({ length: sheet.rowCount }, (_, rowIndex) => {
        const row = sheet.getRow(rowIndex + 1);
        return Array.from({ length: row.cellCount }, (_unused, columnIndex) => normalizeCell(row.getCell(columnIndex + 1).value));
      });
    }
    if (matrix.length < 2) throw new BadRequestException("The first worksheet must contain a header and at least one data row.");
    const headers = (matrix[0] ?? []).map((value) => String(value ?? "").trim().toLowerCase().replaceAll(" ", "_"));
    const parsed: ParsedImportRow[] = [];
    for (let rowIndex = 1; rowIndex < matrix.length; rowIndex += 1) {
      const rowNumber = rowIndex + 1;
      const values = matrix[rowIndex] ?? [];
      if (values.every((value) => value == null || String(value).trim() === "")) continue;
      const rowData = Object.fromEntries(headers.map((header, index) => [header, normalizeCell(values[index])])) as Record<string, unknown>;
      parsed.push({ rowNumber, rowData, errors: [] });
    }
    if (!parsed.length) throw new BadRequestException("There are no non-empty rows to import.");
    if (parsed.length > 20_000) throw new BadRequestException("An import may contain at most 20,000 rows.");
    if (type === "EMPLOYEES") await this.validateEmployees(parsed);
    else if (type === "HISTORICAL_ALLOCATIONS") await this.validateAllocations(parsed);
    else throw new BadRequestException("Choose Employees or Historical Allocations.");
    const valid = parsed.filter((row) => row.errors.length === 0);
    const invalid = parsed.length - valid.length;
    const reconciliation = type === "HISTORICAL_ALLOCATIONS" ? {
      rowCount: parsed.length,
      validRows: valid.length,
      invalidRows: invalid,
      importedDays: valid.reduce((sum, row) => sum + Number(row.rowData.original_days ?? row.rowData.days ?? 0), 0),
      usedDays: valid.reduce((sum, row) => sum + Number(row.rowData.used_days ?? 0), 0),
      remainingDays: valid.reduce((sum, row) => sum + Number(row.rowData.remaining_days ?? (Number(row.rowData.original_days ?? row.rowData.days ?? 0) - Number(row.rowData.used_days ?? 0) - Number(row.rowData.expired_days ?? 0))), 0),
    } : { rowCount: parsed.length, validRows: valid.length, invalidRows: invalid, creates: valid.length, potentialDuplicates: parsed.length - valid.length };
    return this.database.db.transaction(async (tx) => {
      const [batch] = await tx.insert(importBatches).values({ type, status: "PREVIEW", fileName: file.originalname.slice(0, 250), preview: reconciliation, createdBy: actor.userId }).returning();
      await tx.insert(importRows).values(parsed.map((row) => ({ batchId: batch.id, rowNumber: row.rowNumber, rowData: row.rowData, errors: row.errors, reconciliation: row.reconciliation ?? null })));
      await tx.insert(auditLogs).values({ actorId: actor.userId, actorRole: actor.role, action: "IMPORT_PREVIEW_CREATED", entityType: "import_batch", entityId: batch.id, newState: { type, ...reconciliation } });
      return { batchId: batch.id, type, fileName: batch.fileName, ...reconciliation, rows: parsed.map((row) => ({ rowNumber: row.rowNumber, rowData: row.rowData, errors: row.errors, reconciliation: row.reconciliation })) };
    });
  }

  async getPreview(batchId: string, actor: ActorContext) {
    const [batch] = await this.database.db.select().from(importBatches).where(and(eq(importBatches.id, batchId), eq(importBatches.createdBy, actor.userId))).limit(1);
    if (!batch) throw new NotFoundException("Import batch not found.");
    const rows = await this.database.db.select().from(importRows).where(eq(importRows.batchId, batchId)).orderBy(importRows.rowNumber);
    return { ...batch, rows };
  }

  async commit(batchId: string, actor: ActorContext) {
    const batch = await this.getPreview(batchId, actor);
    if (batch.status !== "PREVIEW") throw new BadRequestException("Only an uncommitted preview can be committed.");
    const invalidCount = batch.rows.filter((row) => row.errors.length > 0).length;
    if (invalidCount) throw new BadRequestException(`This preview has ${invalidCount} invalid rows. Correct the source file and run a new dry-run before committing.`);
    return this.database.db.transaction(async (tx) => {
      const [locked] = await tx.select().from(importBatches).where(and(eq(importBatches.id, batchId), eq(importBatches.status, "PREVIEW"))).limit(1);
      if (!locked) throw new BadRequestException("This import has already been committed or aborted.");
      const createdIds: string[] = [];
      const employeeIds: Array<{ id: string; employeeId: string }> = [];
      if (locked.type === "EMPLOYEES") {
        const firstEmployeeId = await nextEmployeeId(tx);
        for (const [rowIndex, row] of batch.rows.entries()) {
          const data = row.rowData as Record<string, unknown>;
          const et = parseEthiopianDate(String(data.employment_date), "Employment date");
          if (compareEthiopianDates(et, todayInAddisAbaba()) > 0) throw new BadRequestException("Employment date cannot be in the future.");
          const employeeId = employeeIdFromBase(firstEmployeeId, rowIndex);
          const [created] = await tx.insert(employees).values({
            employeeId, fullName: String(data.full_name), gender: String(data.gender),
            employmentDate: formatGregorianIso(ethiopianToGregorian(et)), employmentEtYear: et.year, employmentEtMonth: et.month, employmentEtDay: et.day,
            departmentId: String(data.department_id), profession: String(data.profession), education: optionalText(data.education),
            specialization: optionalText(data.specialization), telephone: optionalText(data.phone), employmentStatus: normalizeStatus(data.employment_status),
          }).returning({ id: employees.id, employeeId: employees.employeeId });
          createdIds.push(created.id);
          employeeIds.push({ id: created.id, employeeId: created.employeeId });
          await tx.update(importRows).set({ committedEntityId: created.id }).where(eq(importRows.id, row.id));
        }
      } else if (locked.type === "HISTORICAL_ALLOCATIONS") {
        for (const row of batch.rows) {
          const data = row.rowData as Record<string, unknown>;
          const etEarned = parseEthiopianDate(String(data.earned_date_et), "Allocation earning date");
          const etExpiry = parseEthiopianDate(String(data.expires_on_et), "Allocation expiration date");
          if (compareEthiopianDates(etExpiry, etEarned) < 0) throw new BadRequestException("Allocation expiration cannot precede its earning date.");
          const [employee] = await tx.select({ id: employees.id }).from(employees).where(eq(employees.employeeId, String(data.employee_id))).limit(1);
          if (!employee) throw new BadRequestException(`Employee ${String(data.employee_id)} was not found during commit. Re-run the preview after importing employees.`);
          const originalDays = Number(data.original_days ?? data.days);
          const usedDays = Number(data.used_days ?? 0);
          const expiredDays = Number(data.expired_days ?? 0);
          const remainingDays = Number(data.remaining_days ?? (originalDays - usedDays - expiredDays));
          const [created] = await tx.insert(leaveAllocations).values({
            employeeId: employee.id, serviceYear: Number(data.service_year), etEntitlementYear: Number(data.entitlement_year ?? etEarned.year),
            earnedDate: formatGregorianIso(ethiopianToGregorian(etEarned)), earnedEtYear: etEarned.year, earnedEtMonth: etEarned.month, earnedEtDay: etEarned.day,
            originalDays: originalDays.toFixed(2), usedDays: usedDays.toFixed(2), expiredDays: expiredDays.toFixed(2), remainingDays: remainingDays.toFixed(2),
            expiresOn: formatGregorianIso(ethiopianToGregorian(etExpiry)), expiresEtYear: etExpiry.year, expiresEtMonth: etExpiry.month, expiresEtDay: etExpiry.day,
            status: "ACTIVE",
          }).returning({ id: leaveAllocations.id });
          createdIds.push(created.id);
          await tx.update(importRows).set({ committedEntityId: created.id }).where(eq(importRows.id, row.id));
        }
      }
      await tx.update(importBatches).set({ status: "COMMITTED", committedAt: new Date() }).where(eq(importBatches.id, batchId));
      await tx.insert(auditLogs).values({ actorId: actor.userId, actorRole: actor.role, action: "IMPORT_BATCH_COMMITTED", entityType: "import_batch", entityId: batchId, newState: { type: locked.type, created: createdIds.length } });
      return { batchId, created: createdIds.length, entityIds: createdIds, ...(employeeIds.length ? { employeeIds } : {}) };
    }, { isolationLevel: "serializable" });
  }

  private async validateEmployees(rows: ParsedImportRow[]) {
    const required = ["full_name", "gender", "employment_date", "department", "profession", "employment_status"];
    const seen = new Set<string>();
    const allDepartments = await this.database.db.select().from(departments).where(eq(departments.active, true));
    const byName = new Map(allDepartments.map((department) => [department.name.toLowerCase(), department.id]));
    const existingEmployees = await this.database.db.select({ fullName: employees.fullName, employmentDate: employees.employmentDate }).from(employees).where(isNull(employees.deletedAt));
    const existingKeys = new Set(existingEmployees.map((employee) => `${employee.fullName.trim().toLowerCase()}|${employee.employmentDate}`));
    for (const row of rows) {
      for (const key of required) if (!row.rowData[key]) row.errors.push(`Missing required field: ${key}`);
      let gregorianDate = "";
      try {
        if (row.rowData.employment_date) {
          const employmentEt = parseEthiopianDate(String(row.rowData.employment_date), "Employment date");
          if (compareEthiopianDates(employmentEt, todayInAddisAbaba()) > 0) row.errors.push("employment_date cannot be in the future.");
          gregorianDate = formatGregorianIso(ethiopianToGregorian(employmentEt));
        }
      } catch {
        row.errors.push("employment_date must be a valid Ethiopian date (YYYY-MM-DD E.C.).");
      }
      const naturalKey = `${String(row.rowData.full_name ?? "").trim().toLowerCase()}|${gregorianDate}`;
      if (row.rowData.full_name && gregorianDate) {
        if (seen.has(naturalKey)) row.errors.push("Duplicate employee (same name and employment date) within this file.");
        seen.add(naturalKey);
        if (existingKeys.has(naturalKey)) row.errors.push("An employee with this name and employment date already exists; imports never overwrite existing employees.");
      }
      const departmentId = byName.get(String(row.rowData.department ?? "").trim().toLowerCase());
      if (row.rowData.department && !departmentId) row.errors.push(`Unknown or inactive department: ${String(row.rowData.department)}`);
      if (departmentId) row.rowData.department_id = departmentId;
      if (row.rowData.employment_status && !["ACTIVE", "ON_LEAVE", "SUSPENDED", "TERMINATED"].includes(String(row.rowData.employment_status).toUpperCase())) row.errors.push("employment_status must be ACTIVE, ON_LEAVE, SUSPENDED, or TERMINATED.");
    }
  }

  private async validateAllocations(rows: ParsedImportRow[]) {
    const required = ["employee_id", "service_year", "earned_date_et", "expires_on_et"];
    const seen = new Set<string>();
    const employeeIds = [...new Set(rows.map((row) => String(row.rowData.employee_id ?? "")).filter(Boolean))];
    const known = employeeIds.length ? await this.database.db.select({ employeeId: employees.employeeId }).from(employees).where(inArray(employees.employeeId, employeeIds)) : [];
    const knownIds = new Set(known.map((row) => row.employeeId));
    for (const row of rows) {
      for (const key of required) if (!row.rowData[key]) row.errors.push(`Missing required field: ${key}`);
      const key = `${String(row.rowData.employee_id)}:${String(row.rowData.service_year)}`;
      if (seen.has(key)) row.errors.push("Duplicate employee_id and service_year within this file.");
      seen.add(key);
      if (!knownIds.has(String(row.rowData.employee_id ?? ""))) row.errors.push("Import employees first; employee_id was not found.");
      const serviceYear = Number(row.rowData.service_year);
      if (!Number.isInteger(serviceYear) || serviceYear < 1) row.errors.push("service_year must be a positive whole number.");
      const original = Number(row.rowData.original_days ?? row.rowData.days);
      const used = Number(row.rowData.used_days ?? 0); const expired = Number(row.rowData.expired_days ?? 0);
      const remaining = Number(row.rowData.remaining_days ?? (original - used - expired));
      if (![original, used, expired, remaining].every(Number.isFinite) || original < 0 || used < 0 || expired < 0 || remaining < 0 || Math.round((original - used - expired - remaining) * 100) !== 0) row.errors.push("Days must be non-negative and satisfy original - used - expired = remaining (two decimal places).");
      let earnedEt: ReturnType<typeof parseEthiopianDate> | null = null;
      let expiryEt: ReturnType<typeof parseEthiopianDate> | null = null;
      try { if (row.rowData.earned_date_et) earnedEt = parseEthiopianDate(String(row.rowData.earned_date_et), "earned_date_et"); } catch { row.errors.push("earned_date_et must be a valid Ethiopian date (YYYY-MM-DD E.C.)."); }
      try { if (row.rowData.expires_on_et) expiryEt = parseEthiopianDate(String(row.rowData.expires_on_et), "expires_on_et"); } catch { row.errors.push("expires_on_et must be a valid Ethiopian date (YYYY-MM-DD E.C.)."); }
      if (earnedEt && expiryEt && compareEthiopianDates(expiryEt, earnedEt) < 0) row.errors.push("expires_on_et cannot precede earned_date_et.");
      row.rowData.original_days = original; row.rowData.used_days = used; row.rowData.expired_days = expired; row.rowData.remaining_days = remaining;
    }
    const matchingEmployees = known.map((employee) => employee.employeeId);
    if (matchingEmployees.length) {
      const existingAllocations = await this.database.db.select({ employeeId: employees.employeeId, serviceYear: leaveAllocations.serviceYear }).from(leaveAllocations).innerJoin(employees, eq(leaveAllocations.employeeId, employees.id)).where(inArray(employees.employeeId, matchingEmployees));
      const keys = new Set(existingAllocations.map((item) => `${item.employeeId}:${item.serviceYear}`));
      for (const row of rows) if (keys.has(`${String(row.rowData.employee_id)}:${String(row.rowData.service_year)}`)) row.errors.push("Allocation for this employee and service_year already exists.");
    }
  }
}

function normalizeCell(value: unknown): unknown {
  if (value && typeof value === "object" && "text" in value) return String(value.text).trim();
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return typeof value === "string" ? value.trim() : value ?? "";
}

function parseCsv(text: string): unknown[][] {
  const rows: string[][] = []; let row: string[] = []; let cell = ""; let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '"') {
      if (quoted && text[index + 1] === '"') { cell += '"'; index += 1; }
      else quoted = !quoted;
    } else if (char === "," && !quoted) { row.push(cell); cell = ""; }
    else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += char;
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
function optionalText(value: unknown) { return value == null || String(value).trim() === "" ? null : String(value).trim(); }
function normalizeStatus(value: unknown): "ACTIVE" | "ON_LEAVE" | "SUSPENDED" | "TERMINATED" {
  const status = String(value).trim().toUpperCase();
  return ["ACTIVE", "ON_LEAVE", "SUSPENDED", "TERMINATED"].includes(status) ? status as "ACTIVE" | "ON_LEAVE" | "SUSPENDED" | "TERMINATED" : "ACTIVE";
}
