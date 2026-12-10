import { sql } from "drizzle-orm";

const EMPLOYEE_ID_PATTERN = /^HH\/EMP\/(\d+)$/;

type ExecuteCapable = {
  execute: (query: ReturnType<typeof sql>) => Promise<unknown>;
};

/**
 * Returns the next sequential employee ID (HH/EMP/001, HH/EMP/002, ...).
 * A transaction-scoped advisory lock serializes ID assignment so concurrent
 * registrations cannot claim the same number.
 */
export async function nextEmployeeId(tx: ExecuteCapable): Promise<string> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('hayat:employee-id-sequence'))`);
  const result = await tx.execute(sql`
    SELECT employee_id
    FROM employees
    WHERE employee_id ~ '^HH/EMP/[0-9]+$'
    ORDER BY CAST(substring(employee_id from '([0-9]+)$') AS integer) DESC
    LIMIT 1
  `) as { rows?: Array<{ employee_id?: string }> };
  const last = result.rows?.[0]?.employee_id?.match(EMPLOYEE_ID_PATTERN);
  const next = last ? Number(last[1]) + 1 : 1;
  return `HH/EMP/${String(next).padStart(3, "0")}`;
}

/** Derives the ID `offset` positions after `baseId` (e.g. for bulk imports). */
export function employeeIdFromBase(baseId: string, offset: number): string {
  const match = EMPLOYEE_ID_PATTERN.exec(baseId);
  if (!match) throw new Error(`Unexpected employee ID sequence base: ${baseId}`);
  return `HH/EMP/${String(Number(match[1]) + offset).padStart(3, "0")}`;
}
