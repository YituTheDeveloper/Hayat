export interface EthiopianDate {
  year: number;
  month: number;
  day: number;
}

export interface GregorianDate {
  year: number;
  month: number;
  day: number;
}

export type UiLocale = "en" | "am";

export const ADDIS_ABABA_TIME_ZONE = "Africa/Addis_Ababa";
export const ETHIOPIAN_EPOCH_JDN = 1_724_221;
export const ETHIOPIAN_MONTHS_EN = [
  "Meskerem", "Tikimt", "Hidar", "Tahsas", "Tir", "Yekatit", "Megabit",
  "Miazia", "Ginbot", "Sene", "Hamle", "Nehase", "Pagume",
] as const;
export const ETHIOPIAN_MONTHS_AM = [
  "መስከረም", "ጥቅምት", "ኅዳር", "ታኅሣሥ", "ጥር", "የካቲት", "መጋቢት",
  "ሚያዝያ", "ግንቦት", "ሰኔ", "ሐምሌ", "ነሐሴ", "ጳጉሜን",
] as const;

export function isEthiopianLeapYear(year: number): boolean {
  assertInteger(year, "year");
  return (year + 1) % 4 === 0;
}

export function daysInEthiopianMonth(year: number, month: number): number {
  if (!Number.isInteger(month) || month < 1 || month > 13) {
    throw new RangeError("Ethiopian month must be between 1 and 13.");
  }
  return month === 13 ? (isEthiopianLeapYear(year) ? 6 : 5) : 30;
}

export function assertEthiopianDate(date: EthiopianDate): void {
  assertInteger(date.year, "year");
  if (date.year < 1) throw new RangeError("Ethiopian year must be at least 1.");
  if (!Number.isInteger(date.month) || date.month < 1 || date.month > 13) {
    throw new RangeError("Ethiopian month must be between 1 and 13.");
  }
  if (!Number.isInteger(date.day) || date.day < 1 || date.day > daysInEthiopianMonth(date.year, date.month)) {
    throw new RangeError("Day is outside the selected Ethiopian month.");
  }
}

export function ethiopianToJdn(date: EthiopianDate): number {
  assertEthiopianDate(date);
  return ETHIOPIAN_EPOCH_JDN
    + 365 * (date.year - 1)
    + Math.floor(date.year / 4)
    + 30 * (date.month - 1)
    + date.day - 1;
}

export function jdnToEthiopian(jdn: number): EthiopianDate {
  assertInteger(jdn, "jdn");
  const daysSinceEpoch = jdn - ETHIOPIAN_EPOCH_JDN;
  if (daysSinceEpoch < 0) throw new RangeError("Dates before Ethiopian year 1 are not supported.");

  const year = Math.floor((4 * daysSinceEpoch + 1463) / 1461);
  const dayOfYear = jdn - ethiopianToJdn({ year, month: 1, day: 1 });
  if (dayOfYear < 360) {
    return { year, month: Math.floor(dayOfYear / 30) + 1, day: (dayOfYear % 30) + 1 };
  }
  return { year, month: 13, day: dayOfYear - 359 };
}

export function gregorianToJdn(date: GregorianDate): number {
  assertGregorianDate(date);
  const a = Math.floor((14 - date.month) / 12);
  const y = date.year + 4800 - a;
  const m = date.month + 12 * a - 3;
  return date.day
    + Math.floor((153 * m + 2) / 5)
    + 365 * y
    + Math.floor(y / 4)
    - Math.floor(y / 100)
    + Math.floor(y / 400)
    - 32045;
}

export function jdnToGregorian(jdn: number): GregorianDate {
  assertInteger(jdn, "jdn");
  const a = jdn + 32044;
  const b = Math.floor((4 * a + 3) / 146097);
  const c = a - Math.floor((146097 * b) / 4);
  const d = Math.floor((4 * c + 3) / 1461);
  const e = c - Math.floor((1461 * d) / 4);
  const m = Math.floor((5 * e + 2) / 153);
  return {
    day: e - Math.floor((153 * m + 2) / 5) + 1,
    month: m + 3 - 12 * Math.floor(m / 10),
    year: 100 * b + d - 4800 + Math.floor(m / 10),
  };
}

export function ethiopianToGregorian(date: EthiopianDate): GregorianDate {
  return jdnToGregorian(ethiopianToJdn(date));
}

export function gregorianToEthiopian(date: GregorianDate): EthiopianDate {
  return jdnToEthiopian(gregorianToJdn(date));
}

export function parseGregorianIso(value: string): GregorianDate {
  const match = /^(\d{4,})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new RangeError("Gregorian date must use YYYY-MM-DD format.");
  const date = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
  assertGregorianDate(date);
  return date;
}

export function parseEthiopianIso(value: string): EthiopianDate {
  const match = /^(\d{4,})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new RangeError("Ethiopian date must use YYYY-MM-DD format.");
  const date = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
  assertEthiopianDate(date);
  return date;
}

export function formatGregorianIso(date: GregorianDate): string {
  assertGregorianDate(date);
  return `${pad(date.year, 4)}-${pad(date.month, 2)}-${pad(date.day, 2)}`;
}

export function formatEthiopianIso(date: EthiopianDate): string {
  assertEthiopianDate(date);
  return `${pad(date.year, 4)}-${pad(date.month, 2)}-${pad(date.day, 2)}`;
}

export function formatEthiopianDate(date: EthiopianDate, locale: UiLocale): string {
  assertEthiopianDate(date);
  if (locale === "am") return `${date.day} ${ETHIOPIAN_MONTHS_AM[date.month - 1]} ${date.year} ዓ.ም`;
  return `${ETHIOPIAN_MONTHS_EN[date.month - 1]} ${date.day}, ${date.year} E.C.`;
}

export function formatEthiopianDateWithGregorian(date: EthiopianDate, locale: UiLocale): string {
  const gregorian = ethiopianToGregorian(date);
  return `${formatEthiopianDate(date, locale)} · ${formatGregorianIso(gregorian)} G.C.`;
}

export function addEthiopianDays(date: EthiopianDate, days: number): EthiopianDate {
  assertEthiopianDate(date);
  assertInteger(days, "days");
  return jdnToEthiopian(ethiopianToJdn(date) + days);
}

export function addEthiopianYears(date: EthiopianDate, years: number): EthiopianDate {
  assertEthiopianDate(date);
  assertInteger(years, "years");
  if (date.year + years < 1) throw new RangeError("Resulting Ethiopian year must be at least 1.");
  const targetYear = date.year + years;
  let targetDay = date.day;
  if (date.month === 13 && date.day === 6 && !isEthiopianLeapYear(targetYear)) targetDay = 5;
  return { year: targetYear, month: date.month, day: targetDay };
}

export function completedEthiopianMonths(start: EthiopianDate, end: EthiopianDate): number {
  assertEthiopianDate(start);
  assertEthiopianDate(end);
  const startJdn = ethiopianToJdn(start);
  const endJdn = ethiopianToJdn(end);
  if (endJdn < startJdn) return -completedEthiopianMonths(end, start);

  let months = (end.year - start.year) * 12 + end.month - start.month;
  // Ethiopian months are 13 per year; use a direct normalized month calculation.
  const normalizedYear = start.year + Math.floor((start.month - 1 + months) / 13);
  const normalizedMonth = ((start.month - 1 + months) % 13) + 1;
  const normalizedDay = Math.min(start.day, daysInEthiopianMonth(normalizedYear, normalizedMonth));
  const anniversary = { year: normalizedYear, month: normalizedMonth, day: normalizedDay };
  if (ethiopianToJdn(anniversary) > endJdn) months -= 1;
  return months;
}

export function completedEthiopianServiceYears(start: EthiopianDate, end: EthiopianDate): number {
  assertEthiopianDate(start);
  assertEthiopianDate(end);
  if (ethiopianToJdn(end) < ethiopianToJdn(start)) return 0;
  let years = end.year - start.year;
  if (ethiopianToJdn(addEthiopianYears(start, years)) > ethiopianToJdn(end)) years -= 1;
  return years;
}

export function todayInAddisAbaba(now = new Date()): EthiopianDate {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: ADDIS_ABABA_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return gregorianToEthiopian({
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
  });
}

/** Exclusive expiry boundary: an entitlement with expiry 23/04/1994 is no longer usable from 23/04/1994 onward. */
export function expirationBoundaryUtc(expiresOn: EthiopianDate): Date {
  const boundaryGregorian = ethiopianToGregorian(expiresOn);
  return new Date(Date.UTC(boundaryGregorian.year, boundaryGregorian.month - 1, boundaryGregorian.day, -3));
}

export function isExpiredOn(expirationDate: EthiopianDate, today: EthiopianDate): boolean {
  return ethiopianToJdn(today) >= ethiopianToJdn(expirationDate);
}

export function compareEthiopianDates(a: EthiopianDate, b: EthiopianDate): number {
  return Math.sign(ethiopianToJdn(a) - ethiopianToJdn(b));
}

function assertGregorianDate(date: GregorianDate): void {
  assertInteger(date.year, "year");
  if (date.year < 1 || date.year > 9999) throw new RangeError("Gregorian year must be between 1 and 9999.");
  if (!Number.isInteger(date.month) || date.month < 1 || date.month > 12) {
    throw new RangeError("Gregorian month must be between 1 and 12.");
  }
  const leap = date.year % 4 === 0 && (date.year % 100 !== 0 || date.year % 400 === 0);
  const lengths = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (!Number.isInteger(date.day) || date.day < 1 || date.day > lengths[date.month - 1]) {
    throw new RangeError("Day is outside the selected Gregorian month.");
  }
}

function assertInteger(value: number, name: string): void {
  if (!Number.isInteger(value)) throw new TypeError(`${name} must be an integer.`);
}

function pad(value: number, length: number): string {
  return String(value).padStart(length, "0");
}
