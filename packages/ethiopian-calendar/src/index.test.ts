import * as assert from "node:assert/strict";
import { test } from "node:test";
import {
  addEthiopianDays,
  addEthiopianYears,
  completedEthiopianMonths,
  completedEthiopianServiceYears,
  ethiopianToGregorian,
  expirationBoundaryUtc,
  formatEthiopianDate,
  gregorianToEthiopian,
  isEthiopianLeapYear,
  isExpiredOn,
} from "./index.js";

test("converts a verified Ethiopian date and back", () => {
  const ethiopian = { year: 2019, month: 3, day: 29 };
  const gregorian = ethiopianToGregorian(ethiopian);
  assert.deepEqual(gregorian, { year: 2026, month: 12, day: 8 });
  assert.deepEqual(gregorianToEthiopian(gregorian), ethiopian);
});

test("applies the specified Pagume leap rule and clamps anniversaries", () => {
  assert.equal(isEthiopianLeapYear(2019), true);
  assert.equal(isEthiopianLeapYear(2020), false);
  assert.deepEqual(addEthiopianYears({ year: 2019, month: 13, day: 6 }, 1), {
    year: 2020,
    month: 13,
    day: 5,
  });
});

test("adds days through Pagume without calendar drift", () => {
  assert.deepEqual(addEthiopianDays({ year: 2019, month: 13, day: 6 }, 1), {
    year: 2020,
    month: 1,
    day: 1,
  });
});

test("calculates completed months and years on anniversaries", () => {
  const hire = { year: 2019, month: 1, day: 10 };
  assert.equal(completedEthiopianMonths(hire, { year: 2019, month: 7, day: 9 }), 5);
  assert.equal(completedEthiopianMonths(hire, { year: 2019, month: 7, day: 10 }), 6);
  assert.equal(completedEthiopianServiceYears(hire, { year: 2020, month: 1, day: 9 }), 0);
  assert.equal(completedEthiopianServiceYears(hire, { year: 2020, month: 1, day: 10 }), 1);
});

test("expiration stays valid the day before expiry and expires on the expiry date", () => {
  const expiry = { year: 2019, month: 3, day: 29 };
  assert.equal(isExpiredOn(expiry, addEthiopianDays(expiry, -1)), false);
  assert.equal(isExpiredOn(expiry, expiry), true);
  assert.equal(isExpiredOn(expiry, addEthiopianDays(expiry, 1)), true);
  assert.equal(expirationBoundaryUtc(expiry).toISOString(), "2026-12-07T21:00:00.000Z");
});

test("formats Amharic and English dates", () => {
  const date = { year: 2019, month: 3, day: 29 };
  assert.equal(formatEthiopianDate(date, "am"), "29 ኅዳር 2019 ዓ.ም");
  assert.equal(formatEthiopianDate(date, "en"), "Hidar 29, 2019 E.C.");
});
