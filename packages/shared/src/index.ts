import {
  addEthiopianYears,
  completedEthiopianServiceYears,
  ethiopianToGregorian,
  ethiopianToJdn,
  formatEthiopianIso,
  formatGregorianIso,
  gregorianToEthiopian,
  gregorianToJdn,
  isExpiredOn,
  jdnToEthiopian,
  jdnToGregorian,
  type EthiopianDate,
  type GregorianDate,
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
export type EntitlementSchedule = "PROGRESSIVE_16_17_18";
export type CertificateCategory =
  | "EDUCATION"
  | "PROFESSIONAL_LICENSE"
  | "CLINICAL_TRAINING"
  | "FIRST_AID_NURSING_ANESTHESIA_LAB"
  | "OTHER";

export const DEFAULT_WEEKLY_REST_DAYS = [0] as const;
export const DEFAULT_EXPIRATION_YEARS = 2;
export const DEFAULT_ENTITLEMENT_SCHEDULE: EntitlementSchedule = "PROGRESSIVE_16_17_18";

export function entitlementForServiceYear(serviceYear: number): number {
  if (!Number.isInteger(serviceYear) || serviceYear < 1) {
    throw new RangeError("Service year must be a positive integer.");
  }
  // 16 days after the first completed year; add one day per two years thereafter.
  return 16 + Math.floor((serviceYear - 1) / 2);
}

export function proportionalAccrualDays(
  firstYearEntitlement: number,
  completedMonths: number,
): number {
  if (!Number.isInteger(firstYearEntitlement) || firstYearEntitlement < 0) {
    throw new RangeError("Entitlement must be a non-negative whole number of days.");
  }
  if (!Number.isInteger(completedMonths) || completedMonths < 0 || completedMonths > 12) {
    throw new RangeError("Completed months must be between 0 and 12.");
  }
  if (completedMonths === 12) return firstYearEntitlement;
  return Math.round(firstYearEntitlement * completedMonths / 12);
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
  if (!Number.isInteger(requestedDays) || requestedDays <= 0) throw new RangeError("Requested leave days must be a positive whole number.");
  const candidates = allocations.filter((row) => (row.active ?? true) && row.earnedDate <= usableThrough && row.expiresOn > usableThrough)
    .slice().sort((a, b) => a.earnedDate.localeCompare(b.earnedDate)).slice(-2);
  const reservations: FifoReservation[] = [];
  let remaining = requestedDays;
  for (const allocation of candidates) {
    if (!Number.isInteger(allocation.remainingDays) || !Number.isInteger(allocation.reservedDays)) {
      throw new RangeError("Leave balances and reservations must be whole numbers of days.");
    }
    const available = Math.max(0, allocation.remainingDays - allocation.reservedDays);
    const days = Math.min(remaining, available);
    if (days > 0) {
      reservations.push({ allocationId: allocation.allocationId, days });
      remaining -= days;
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
): LeaveBucket[] {
  const completedYears = completedEthiopianServiceYears(joiningDateEt, asOfEt);
  const buckets: LeaveBucket[] = [];
  for (let serviceYear = 1; serviceYear <= completedYears; serviceYear += 1) {
    const earningStartEt = addEthiopianYears(joiningDateEt, serviceYear - 1);
    const earningEndEt = addEthiopianYears(joiningDateEt, serviceYear);
    const availableFromEt = earningEndEt;
    const expiryEt = addEthiopianYears(availableFromEt, DEFAULT_EXPIRATION_YEARS);
    const entitlementDays = entitlementForServiceYear(serviceYear);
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
    .map((bucket) => {
      if (![bucket.remainingDays, bucket.usedDays, bucket.expiredDays].every(Number.isInteger)) {
        throw new RangeError("Leave bucket balances must be whole numbers of days.");
      }
      return {
      allocationId: String(bucket.serviceYear),
      earnedDate: formatGregorianIso(ethiopianToGregorian(bucket.availableFromEt)),
      expiresOn: formatGregorianIso(ethiopianToGregorian(bucket.expiryEt)),
      remainingDays: bucket.remainingDays,
      reservedDays: 0,
      active: true,
      };
    }).sort((a, b) => a.earnedDate.localeCompare(b.earnedDate)).slice(-2);
  const planned = allocateFifoReservations(daysToTake, fifoInputs, asOfGregorian);
  for (const reservation of planned.reservations) {
    const bucket = buckets.find((item) => String(item.serviceYear) === reservation.allocationId);
    if (!bucket) continue;
    bucket.usedDays += reservation.days;
    bucket.remainingDays -= reservation.days;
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

const etHolidayKey = (date: EthiopianDate) => `${date.year}-${String(date.month).padStart(2, "0")}-${String(date.day).padStart(2, "0")}`;

/** Fixed Ethiopian public holidays expressed directly in the Ethiopian calendar. */
const FIXED_ETHIOPIAN_HOLIDAYS: ReadonlyArray<readonly [number, number]> = [
  [1, 1],    // Enkutatash — Ethiopian New Year (Meskerem 1)
  [2, 11],   // Timkat — Epiphany (Tir 11)
  [1, 17],   // Meskel — Finding of the True Cross (Meskerem 17)
  [4, 29],   // Genna — Ethiopian Christmas (Tahsas 29)
];

function julianDateToJdn(year: number, month: number, day: number): number {
  const a = Math.floor((14 - month) / 12);
  const y = year + 4800 - a;
  const m = month + 12 * a - 3;
  return day + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - 32083;
}

/** Ethiopian Orthodox Easter Sunday via the Julian computus, returned as an Ethiopian date. */
function orthodoxEasterEthiopian(gcYear: number): EthiopianDate {
  const a = gcYear % 4;
  const b = gcYear % 7;
  const c = gcYear % 19;
  const d = (19 * c + 15) % 30;
  const e = (2 * a + 4 * b - d + 34) % 7;
  const month = Math.floor((d + e + 114) / 31);
  const day = ((d + e + 114) % 31) + 1;
  return gregorianToEthiopian(jdnToGregorian(julianDateToJdn(gcYear, month, day)));
}

/** Tabular (civil) Islamic calendar → JDN. Epoch: 1 Muharram 1 AH = JDN 1948440. */
function islamicToJdn(year: number, month: number, day: number): number {
  return day + Math.ceil(29.5 * (month - 1)) + (year - 1) * 354 + Math.floor((3 + 11 * year) / 30) + 1948439;
}

function islamicHolidayEthiopian(ahYear: number, month: number, day: number): EthiopianDate {
  return gregorianToEthiopian(jdnToGregorian(islamicToJdn(ahYear, month, day)));
}

/**
 * Auto-computed Ethiopian public holidays for one Ethiopian year:
 * fixed dates, Orthodox Easter, Eid al-Fitr (Shawwal 1) and Eid al-Adha (Dhu al-Hijjah 10).
 * Eid dates use the tabular Islamic calendar and may differ by a day from moon-sighted dates;
 * register corrections manually through the holidays settings when needed.
 */
export function ethiopianPublicHolidayKeys(etYear: number): Set<string> {
  const keys = new Set<string>();
  for (const [month, day] of FIXED_ETHIOPIAN_HOLIDAYS) {
    keys.add(etHolidayKey({ year: etYear, month, day }));
  }
  const rangeStart = ethiopianToGregorian({ year: etYear, month: 1, day: 1 });
  const rangeEnd = ethiopianToGregorian({ year: etYear + 1, month: 1, day: 1 });
  const inRange = (date: EthiopianDate) => date.year === etYear;
  for (let gcYear = rangeStart.year - 1; gcYear <= rangeEnd.year + 1; gcYear += 1) {
    const easter = orthodoxEasterEthiopian(gcYear);
    if (inRange(easter)) keys.add(etHolidayKey(easter));
  }
  const ahStart = Math.floor((rangeStart.year - 622) * 1.032) - 1;
  const ahEnd = Math.ceil((rangeEnd.year - 622) * 1.032) + 1;
  for (let ahYear = ahStart; ahYear <= ahEnd; ahYear += 1) {
    for (const [month, day] of [[10, 1], [12, 10]] as const) {
      const eid = islamicHolidayEthiopian(ahYear, month, day);
      if (inRange(eid)) keys.add(etHolidayKey(eid));
    }
  }
  return keys;
}

export function ethiopianPublicHolidayKeysForRange(start: EthiopianDate, end: EthiopianDate): Set<string> {
  const keys = new Set<string>();
  for (let year = start.year; year <= end.year; year += 1) {
    for (const key of ethiopianPublicHolidayKeys(year)) keys.add(key);
  }
  return keys;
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
    .sort((a, b) => a.serviceYear - b.serviceYear)
    .slice(-2);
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
    available,
    currentYearEntitlement,
    carryForward,
    used,
    expired,
  };
}
