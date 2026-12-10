import {
  addEthiopianYears,
  completedEthiopianServiceYears,
  ethiopianToGregorian,
  ethiopianToJdn,
  formatEthiopianIso,
  formatGregorianIso,
  isExpiredOn,
  jdnToEthiopian,
  type EthiopianDate,
} from "@hayat/ethiopian-calendar";

export type UserRole = "EMPLOYEE" | "DEPARTMENT_HEAD" | "HR_ADMIN" | "ADMIN" | "SUPER_ADMIN";
export type LeaveRequestStatus =
  | "PENDING"
  | "DEPARTMENT_APPROVED"
  | "HR_APPROVED"
  | "FINAL_APPROVED"
  | "REJECTED"
  | "CANCELLED"
  | "COMPLETED";
export type CertificateVerificationStatus = "PENDING" | "VERIFIED" | "REJECTED" | "EXPIRED";
export type EntitlementSchedule = "PROGRESSIVE_16_17_18" | "TABLE_16_16_16";
export type CertificateCategory =
  | "EDUCATION"
  | "PROFESSIONAL_LICENSE"
  | "CLINICAL_TRAINING"
  | "FIRST_AID_NURSING_ANESTHESIA_LAB"
  | "OTHER";

export const DEFAULT_WEEKLY_REST_DAYS = [0, 6] as const;
export const DEFAULT_EXPIRATION_YEARS = 2;
export const DEFAULT_ENTITLEMENT_SCHEDULE: EntitlementSchedule = "PROGRESSIVE_16_17_18";

export function entitlementForServiceYear(
  serviceYear: number,
  schedule: EntitlementSchedule = DEFAULT_ENTITLEMENT_SCHEDULE,
): number {
  if (!Number.isInteger(serviceYear) || serviceYear < 1) {
    throw new RangeError("Service year must be a positive integer.");
  }
  if (schedule === "TABLE_16_16_16") {
    return serviceYear <= 3 ? 16 : serviceYear + 13;
  }
  // New algorithm: 16 + floor((serviceYear - 1) / 2)
  // This increases entitlement by 1 day every 2 completed service years
  return 16 + Math.floor((serviceYear - 1) / 2);
}

export function proportionalAccrualDays(
  firstYearEntitlement: number,
  completedMonths: number,
): number {
  if (!Number.isFinite(firstYearEntitlement) || firstYearEntitlement < 0) {
    throw new RangeError("Entitlement must be a non-negative number.");
  }
  if (!Number.isInteger(completedMonths) || completedMonths < 0 || completedMonths > 12) {
    throw new RangeError("Completed months must be between 0 and 12.");
  }
  if (completedMonths === 12) return firstYearEntitlement;
  return Math.round((firstYearEntitlement * completedMonths / 12) * 100) / 100;
}

export interface FifoAllocationInput {
  allocationId: string;
  earnedDate: string;
  expiresOn: string;
  remainingDays: number;
  reservedDays: number;
  active?: boolean;
}

export interface FifoReservation { allocationId: string; days: number }

/** Reserves oldest eligible allocation balances first without counting prior reservations twice. */
export function allocateFifoReservations(
  requestedDays: number,
  allocations: readonly FifoAllocationInput[],
  usableThrough: string,
): { reservations: FifoReservation[]; uncoveredDays: number } {
  if (!Number.isFinite(requestedDays) || requestedDays <= 0) throw new RangeError("Requested leave days must be greater than zero.");
  const candidates = allocations.filter((row) => (row.active ?? true) && row.expiresOn > usableThrough)
    .slice().sort((a, b) => a.earnedDate.localeCompare(b.earnedDate));
  const reservations: FifoReservation[] = [];
  let remaining = Math.round(requestedDays * 100) / 100;
  for (const allocation of candidates) {
    const available = Math.max(0, Math.round((allocation.remainingDays - allocation.reservedDays) * 100) / 100);
    const days = Math.min(remaining, available);
    if (days > 0) {
      reservations.push({ allocationId: allocation.allocationId, days: Math.round(days * 100) / 100 });
      remaining = Math.round((remaining - days) * 100) / 100;
    }
    if (remaining <= 0) break;
  }
  return { reservations, uncoveredDays: remaining };
}

export function dateKey(date: EthiopianDate): string {
  return `${String(date.year).padStart(4, "0")}-${String(date.month).padStart(2, "0")}-${String(date.day).padStart(2, "0")}`;
}

/** Counts dates inclusively. Rest-day numbers follow JavaScript: Sunday=0, Saturday=6. */
export function countWorkingDays(
  start: EthiopianDate,
  end: EthiopianDate,
  weeklyRestDays: ReadonlySet<number> = new Set(DEFAULT_WEEKLY_REST_DAYS),
  holidays: ReadonlySet<string> = new Set(),
): number {
  const first = ethiopianToJdn(start);
  const last = ethiopianToJdn(end);
  if (last < first) throw new RangeError("End date must not precede start date.");
  for (const day of weeklyRestDays) {
    if (!Number.isInteger(day) || day < 0 || day > 6) throw new RangeError("Rest days must be integers from 0 to 6.");
  }

  let total = 0;
  for (let jdn = first; jdn <= last; jdn += 1) {
    const weekdaySundayZero = (jdn + 1) % 7;
    if (!weeklyRestDays.has(weekdaySundayZero) && !holidays.has(dateKey(jdnToEthiopian(jdn)))) total += 1;
  }
  return total;
}

export interface ActorContext {
  userId: string;
  role: UserRole;
  employeeId?: string | null;
  departmentId?: string | null;
}

export interface EthiopianDateFields {
  etYear: number;
  etMonth: number;
  etDay: number;
}

export function toEthiopianDate(fields: EthiopianDateFields): EthiopianDate {
  return { year: fields.etYear, month: fields.etMonth, day: fields.etDay };
}

export type LeaveBucketStatus = "UPCOMING" | "AVAILABLE" | "PARTIALLY_USED" | "EXHAUSTED" | "EXPIRED";

export interface LeaveBucket {
  serviceYear: number;
  earningStartEt: EthiopianDate;
  earningEndEt: EthiopianDate;
  availableFromEt: EthiopianDate;
  expiryEt: EthiopianDate;
  earningStartDate: string;
  earningEndDate: string;
  availableFromDate: string;
  expiryDate: string;
  entitlementDays: number;
  usedDays: number;
  expiredDays: number;
  remainingDays: number;
  status: LeaveBucketStatus;
}

export function computeLeaveBucketStatus(params: {
  availableFromEt: EthiopianDate;
  expiryEt: EthiopianDate;
  todayEt: EthiopianDate;
  entitlementDays: number;
  usedDays: number;
  remainingDays: number;
  dbStatus?: "ACTIVE" | "EXPIRED";
}): LeaveBucketStatus {
  if (params.dbStatus === "EXPIRED" || isExpiredOn(params.expiryEt, params.todayEt)) {
    return "EXPIRED";
  }
  if (ethiopianToJdn(params.todayEt) < ethiopianToJdn(params.availableFromEt)) {
    return "UPCOMING";
  }
  if (params.remainingDays <= 0) {
    return "EXHAUSTED";
  }
  if (params.usedDays > 0) {
    return "PARTIALLY_USED";
  }
  return "AVAILABLE";
}

export function generateEntitlementBuckets(
  joiningDateEt: EthiopianDate,
  asOfEt: EthiopianDate,
  expirationYears = DEFAULT_EXPIRATION_YEARS,
  schedule: EntitlementSchedule = DEFAULT_ENTITLEMENT_SCHEDULE,
): LeaveBucket[] {
  const completedYears = completedEthiopianServiceYears(joiningDateEt, asOfEt);
  const buckets: LeaveBucket[] = [];
  for (let serviceYear = 1; serviceYear <= completedYears; serviceYear += 1) {
    const earningStartEt = addEthiopianYears(joiningDateEt, serviceYear - 1);
    const earningEndEt = addEthiopianYears(joiningDateEt, serviceYear);
    const availableFromEt = earningEndEt;
    const expiryEt = addEthiopianYears(availableFromEt, expirationYears);
    const entitlementDays = entitlementForServiceYear(serviceYear, schedule);
    const expired = isExpiredOn(expiryEt, asOfEt);
    buckets.push({
      serviceYear,
      earningStartEt,
      earningEndEt,
      availableFromEt,
      expiryEt,
      earningStartDate: formatEthiopianIso(earningStartEt),
      earningEndDate: formatEthiopianIso(earningEndEt),
      availableFromDate: formatEthiopianIso(availableFromEt),
      expiryDate: formatEthiopianIso(expiryEt),
      entitlementDays,
      usedDays: 0,
      expiredDays: expired ? entitlementDays : 0,
      remainingDays: expired ? 0 : entitlementDays,
      status: expired ? "EXPIRED" : "AVAILABLE",
    });
  }
  return buckets;
}

export function consumeLeaveFromBuckets(
  buckets: LeaveBucket[],
  daysToTake: number,
  asOfEt: EthiopianDate,
): { allocations: Array<{ serviceYear: number; days: number }>; uncoveredDays: number } {
  const asOfGregorian = formatGregorianIso(ethiopianToGregorian(asOfEt));
  const fifoInputs: FifoAllocationInput[] = buckets
    .filter((bucket) => bucket.status !== "EXPIRED" && bucket.status !== "UPCOMING" && !isExpiredOn(bucket.expiryEt, asOfEt))
    .map((bucket) => ({
      allocationId: String(bucket.serviceYear),
      earnedDate: formatGregorianIso(ethiopianToGregorian(bucket.availableFromEt)),
      expiresOn: formatGregorianIso(ethiopianToGregorian(bucket.expiryEt)),
      remainingDays: bucket.remainingDays,
      reservedDays: 0,
      active: true,
    }));
  const planned = allocateFifoReservations(daysToTake, fifoInputs, asOfGregorian);
  for (const reservation of planned.reservations) {
    const bucket = buckets.find((item) => String(item.serviceYear) === reservation.allocationId);
    if (!bucket) continue;
    bucket.usedDays = Math.round((bucket.usedDays + reservation.days) * 100) / 100;
    bucket.remainingDays = Math.round((bucket.remainingDays - reservation.days) * 100) / 100;
    bucket.status = computeLeaveBucketStatus({
      availableFromEt: bucket.availableFromEt,
      expiryEt: bucket.expiryEt,
      todayEt: asOfEt,
      entitlementDays: bucket.entitlementDays,
      usedDays: bucket.usedDays,
      remainingDays: bucket.remainingDays,
    });
  }
  return {
    allocations: planned.reservations.map((r) => ({ serviceYear: Number(r.allocationId), days: r.days })),
    uncoveredDays: planned.uncoveredDays,
  };
}

export function summarizeLeaveBuckets(buckets: readonly LeaveBucket[], asOfEt: EthiopianDate) {
  let available = 0;
  let currentYearEntitlement = 0;
  let carryForward = 0;
  let expired = 0;
  let used = 0;
  const activeBuckets = buckets
    .filter((bucket) => bucket.status !== "EXPIRED" && bucket.status !== "UPCOMING" && !isExpiredOn(bucket.expiryEt, asOfEt))
    .slice()
    .sort((a, b) => a.serviceYear - b.serviceYear);
  for (const bucket of buckets) {
    used += bucket.usedDays;
    if (bucket.status === "EXPIRED" || isExpiredOn(bucket.expiryEt, asOfEt)) {
      expired += bucket.expiredDays > 0 ? bucket.expiredDays : bucket.remainingDays;
    }
  }
  if (activeBuckets.length > 0) {
    const newest = activeBuckets[activeBuckets.length - 1];
    currentYearEntitlement = newest.remainingDays;
    carryForward = activeBuckets.slice(0, -1).reduce((sum, item) => sum + item.remainingDays, 0);
    available = currentYearEntitlement + carryForward;
  }
  return {
    available: Math.round(available * 100) / 100,
    currentYearEntitlement: Math.round(currentYearEntitlement * 100) / 100,
    carryForward: Math.round(carryForward * 100) / 100,
    used: Math.round(used * 100) / 100,
    expired: Math.round(expired * 100) / 100,
  };
}
