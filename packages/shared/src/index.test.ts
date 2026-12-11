import { describe, expect, it } from "vitest";
import { addEthiopianDays, addEthiopianYears, completedEthiopianServiceYears, completedEthiopianMonths, isExpiredOn, type EthiopianDate } from "@hayat/ethiopian-calendar";
import {
  allocateFifoReservations,
  consumeLeaveFromBuckets,
  countWorkingDays,
  entitlementForServiceYear,
  ethiopianPublicHolidayKeys,
  generateEntitlementBuckets,
  proportionalAccrualDays,
  summarizeLeaveBuckets,
} from "./index.js";

describe("Hayat leave rules", () => {
  it("applies the progressive 16, 16, 17, 17, 18, 18... schedule (increases every 2 years)", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((year) => entitlementForServiceYear(year))).toEqual([16, 16, 17, 17, 18, 18, 19, 19, 20, 20]);
  });

  it("reports six months before the first completed service year, then exact anniversaries", () => {
    const hire: EthiopianDate = { year: 2010, month: 3, day: 12 };
    expect(completedEthiopianMonths(hire, { year: 2010, month: 9, day: 11 })).toBe(5);
    expect(completedEthiopianServiceYears(hire, { year: 2010, month: 9, day: 11 })).toBe(0);
    expect(completedEthiopianServiceYears(hire, { year: 2011, month: 3, day: 12 })).toBe(1);
    expect(completedEthiopianServiceYears(hire, { year: 2013, month: 3, day: 12 })).toBe(3);
    expect(completedEthiopianServiceYears(hire, { year: 2020, month: 3, day: 12 })).toBe(10);
  });

  it("rounds proportional first-year accrual to whole days", () => {
    expect(proportionalAccrualDays(16, 6)).toBe(8);
    expect(proportionalAccrualDays(16, 11)).toBe(15);
    expect(proportionalAccrualDays(16, 12)).toBe(16);
  });

  it("reserves partially used balances FIFO, after earlier reservations and expiry eligibility", () => {
    const result = allocateFifoReservations(6, [
      { allocationId: "old", earnedDate: "2024-01-01", expiresOn: "2029-01-01", remainingDays: 5, reservedDays: 2 },
      { allocationId: "expired-before-leave", earnedDate: "2024-02-01", expiresOn: "2025-01-01", remainingDays: 20, reservedDays: 0 },
      { allocationId: "new", earnedDate: "2025-01-01", expiresOn: "2030-01-01", remainingDays: 6, reservedDays: 0 },
    ], "2026-01-01");
    expect(result).toEqual({ reservations: [{ allocationId: "old", days: 3 }, { allocationId: "new", days: 3 }], uncoveredDays: 0 });
  });

  it("never carries an allocation older than the current and preceding leave years", () => {
    const result = allocateFifoReservations(12, [
      { allocationId: "too-old", earnedDate: "2023-01-01", expiresOn: "2030-01-01", remainingDays: 16, reservedDays: 0 },
      { allocationId: "previous", earnedDate: "2024-01-01", expiresOn: "2030-01-01", remainingDays: 8, reservedDays: 0 },
      { allocationId: "current", earnedDate: "2025-01-01", expiresOn: "2030-01-01", remainingDays: 17, reservedDays: 0 },
    ], "2026-01-01");
    expect(result).toEqual({ reservations: [{ allocationId: "previous", days: 8 }, { allocationId: "current", days: 4 }], uncoveredDays: 0 });
  });

  it("counts inclusive work dates excluding configured rest days and holidays", () => {
    const result = countWorkingDays({ year: 2019, month: 1, day: 1 }, { year: 2019, month: 1, day: 7 }, new Set([0, 6]), new Set(["2019-01-04"]));
    expect(result).toBe(4);
  });

  it("computes fixed, Orthodox Easter and Eid holidays for an Ethiopian year", () => {
    const keys2016 = ethiopianPublicHolidayKeys(2016);
    expect(keys2016.has("2016-01-01")).toBe(true);  // Enkutatash
    expect(keys2016.has("2016-02-11")).toBe(true);  // Timkat
    expect(keys2016.has("2016-04-29")).toBe(true);  // Genna
    expect(keys2016.has("2016-08-02")).toBe(true);  // Eid al-Fitr (10 Apr 2024 G.C.)
    expect(keys2016.has("2016-08-27")).toBe(true);  // Orthodox Easter (5 May 2024 G.C.)
    expect(keys2016.has("2016-10-10")).toBe(true);  // Eid al-Adha (tabular calendar)
    const keys2017 = ethiopianPublicHolidayKeys(2017);
    expect(keys2017.has("2017-07-22")).toBe(true);  // Eid al-Fitr (30 Mar 2025 G.C.)
    expect(keys2017.has("2017-08-12")).toBe(true);  // Orthodox Easter (20 Apr 2025 G.C.)
  });

  it("clamps an Ethiopian Pagume 6 anniversary to Pagume 5 in a non-leap target year", () => {
    expect(addEthiopianYears({ year: 2015, month: 13, day: 6 }, 1)).toEqual({ year: 2016, month: 13, day: 5 });
  });

  it("Marbel Worku reference: 23/04/1991 EC joining date produces correct entitlement progression", () => {
    // Marbel joins 23/04/1991 EC
    // Year 1 (1991-1992): 16 days
    // Year 2 (1992-1993): 16 days
    // Year 3 (1993-1994): 17 days
    // Year 4 (1994-1995): 17 days
    // Year 5 (1995-1996): 18 days
    const marbelJoinDate: EthiopianDate = { year: 1991, month: 4, day: 23 };
    
    // First five anniversary grants: 16, 16, 17, 17, 18 days.
    for (let serviceYear = 1; serviceYear <= 5; serviceYear += 1) {
      const completedYears = completedEthiopianServiceYears(marbelJoinDate, addEthiopianYears(marbelJoinDate, serviceYear));
      expect(completedYears).toBe(serviceYear);
      const expectedEntitlement = [16, 16, 17, 17, 18][serviceYear - 1];
      expect(entitlementForServiceYear(serviceYear)).toBe(expectedEntitlement);
    }
  });

  it("creates consecutive earning periods from Tahsas 1, 2001 through the 18th service year", () => {
    const hire: EthiopianDate = { year: 2001, month: 4, day: 1 };
    const buckets = generateEntitlementBuckets(hire, { year: 2019, month: 4, day: 1 });
    expect(buckets.map((bucket) => bucket.serviceYear)).toEqual(Array.from({ length: 18 }, (_, index) => index + 1));
    expect(buckets[2]).toMatchObject({
      earningStartEt: { year: 2003, month: 4, day: 1 },
      earningEndEt: { year: 2004, month: 4, day: 1 },
      availableFromEt: { year: 2004, month: 4, day: 1 },
    });
    expect(buckets[15]).toMatchObject({
      earningStartEt: { year: 2016, month: 4, day: 1 },
      earningEndEt: { year: 2017, month: 4, day: 1 },
      availableFromEt: { year: 2017, month: 4, day: 1 },
    });
  });

  it("ensures entitlement never goes below 16 days", () => {
    expect(entitlementForServiceYear(1)).toBe(16);
    expect(entitlementForServiceYear(2)).toBe(16);
    expect(entitlementForServiceYear(100)).toBeGreaterThanOrEqual(16);
    expect(() => entitlementForServiceYear(0)).toThrow();
    expect(() => entitlementForServiceYear(-1)).toThrow();
  });

  it("Test 1-5 & 7 & 9: Marbel Worku full 5-year timeline with 2-year carry-forward and expiry", () => {
    const join: EthiopianDate = { year: 1991, month: 4, day: 23 };

    // Year 2 (23/04/1992): 16 days available, use 11 -> 5 carry forward
    const year2Date: EthiopianDate = { year: 1992, month: 4, day: 23 };
    const buckets = generateEntitlementBuckets(join, year2Date);
    expect(buckets).toHaveLength(1);
    expect(buckets[0].entitlementDays).toBe(16);
    expect(buckets[0].expiryEt).toEqual({ year: 1994, month: 4, day: 23 });
    expect(consumeLeaveFromBuckets(buckets, 11, year2Date).uncoveredDays).toBe(0);
    expect(summarizeLeaveBuckets(buckets, year2Date)).toMatchObject({ available: 5, currentYearEntitlement: 5, carryForward: 0 });

    // Year 3 (23/04/1993): +16 new (total 21), use 10 -> 5 from Y1 + 5 from Y2 -> 11 remaining in Y2
    const year3Date: EthiopianDate = { year: 1993, month: 4, day: 23 };
    const y2Bucket = generateEntitlementBuckets(join, year3Date)[1];
    buckets.push(y2Bucket);
    expect(summarizeLeaveBuckets(buckets, year3Date)).toMatchObject({ available: 21, currentYearEntitlement: 16, carryForward: 5 });
    const y3Consume = consumeLeaveFromBuckets(buckets, 10, year3Date);
    expect(y3Consume.allocations).toEqual([{ serviceYear: 1, days: 5 }, { serviceYear: 2, days: 5 }]);
    expect(summarizeLeaveBuckets(buckets, year3Date)).toMatchObject({ available: 11, currentYearEntitlement: 11, carryForward: 0 });

    // Year 4 (23/04/1994): +17 new (total 28), Y1 expired on 23/04/1994
    const year4Date: EthiopianDate = { year: 1994, month: 4, day: 23 };
    expect(isExpiredOn(buckets[0].expiryEt, addEthiopianDays(year4Date, -1))).toBe(false);
    expect(isExpiredOn(buckets[0].expiryEt, year4Date)).toBe(true);
    buckets.push(generateEntitlementBuckets(join, year4Date)[2]);
    expect(summarizeLeaveBuckets(buckets, year4Date)).toMatchObject({ available: 28, currentYearEntitlement: 17, carryForward: 11 });

    // Year 5 (23/04/1995): +17 new, Y2 expires on 23/04/1995 (its 11 unused days expire, not carried forward!)
    const year5Date: EthiopianDate = { year: 1995, month: 4, day: 23 };
    buckets.push(generateEntitlementBuckets(join, year5Date)[3]);
    const y5Summary = summarizeLeaveBuckets(buckets, year5Date);
    expect(y5Summary.currentYearEntitlement).toBe(17);
    expect(y5Summary.carryForward).toBe(17); // Only Y3's 17 days remain eligible; Y2's 11 days expired
    expect(y5Summary.available).toBe(34);
    expect(y5Summary.expired).toBe(11);
  });

  it("Test 6 & 8: Carry-forward 8 + 17 = 25 and FIFO deduction of 10 leaves 0 + 15", () => {
    const join: EthiopianDate = { year: 1991, month: 4, day: 23 };
    const y4Date: EthiopianDate = { year: 1994, month: 4, day: 23 };
    const buckets = generateEntitlementBuckets(join, y4Date);
    // Simulate only 8 remaining in service year 2 and 17 in service year 3
    buckets[1].usedDays = 8;
    buckets[1].remainingDays = 8;
    buckets[1].status = "PARTIALLY_USED";
    expect(summarizeLeaveBuckets(buckets, y4Date).available).toBe(25);

    const deduction = consumeLeaveFromBuckets(buckets, 10, y4Date);
    expect(deduction.uncoveredDays).toBe(0);
    expect(deduction.allocations).toEqual([{ serviceYear: 2, days: 8 }, { serviceYear: 3, days: 2 }]);
    expect(buckets[1].remainingDays).toBe(0);
    expect(buckets[1].status).toBe("EXHAUSTED");
    expect(buckets[2].remainingDays).toBe(15);
    expect(buckets[2].status).toBe("PARTIALLY_USED");
  });

  it("Test 10, 11 & 12: Leap-year Pagume 6 joining, duplicate prevention, and varied historical dates", () => {
    const leapJoin: EthiopianDate = { year: 2015, month: 13, day: 6 };
    const bLeap = generateEntitlementBuckets(leapJoin, { year: 2018, month: 1, day: 1 });
    expect(bLeap).toHaveLength(2);
    expect(bLeap[0].availableFromEt).toEqual({ year: 2016, month: 13, day: 5 });
    expect(bLeap[0].expiryEt).toEqual({ year: 2018, month: 13, day: 5 });

    // Duplicate prevention: running generation twice yields identical deterministic buckets
    const run1 = generateEntitlementBuckets({ year: 2010, month: 1, day: 1 }, { year: 2015, month: 1, day: 1 });
    const run2 = generateEntitlementBuckets({ year: 2010, month: 1, day: 1 }, { year: 2015, month: 1, day: 1 });
    expect(run1).toEqual(run2);
    expect(run1.map((b) => b.entitlementDays)).toEqual([16, 16, 17, 17, 18]);
  });
});
