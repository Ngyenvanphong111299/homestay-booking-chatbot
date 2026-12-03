import { describe, expect, it } from "vitest";
import {
  addDaysStr,
  bestAvailable,
  computePrice,
  eachNight,
  isWeekend,
  quoteAvailability,
  resolveRelativeDates,
  formatVnd,
} from "./index";
import type { EngineQuery, InventoryUnitConfig, HolidayRule, ChildRule } from "@/lib/types";

const doubleRoom: InventoryUnitConfig = {
  id: "u1",
  code: "doi",
  name: "Phòng đôi",
  kind: "room_class",
  description: "",
  capacityAdults: 2,
  capacityChildren: 1,
  quantity: 2,
  weekdayPriceVnd: 500_000,
  weekendPriceVnd: 700_000,
  amenities: [],
};

const holidays: HolidayRule[] = [
  {
    _demoFake: true,
    label: "[DEMO FAKE] Tet",
    startDate: "2027-02-06",
    endDate: "2027-02-06",
    priceMultiplier: 2,
  },
];

const childRules: ChildRule[] = [
  {
    _demoFake: true,
    label: "[DEMO FAKE] 6-11",
    minAge: 6,
    maxAge: 11,
    surchargeFractionOfAdult: 0.3,
  },
];

function baseQuery(over: Partial<EngineQuery> = {}): EngineQuery {
  return {
    tenantType: "homestay",
    units: [doubleRoom],
    occupancy: {},
    holidayRules: holidays,
    childRules,
    depositPercent: 30,
    checkIn: "2027-03-09", // Tuesday
    checkOut: "2027-03-11",
    adults: 2,
    childrenAges: [],
    today: "2027-03-01",
    ...over,
  };
}

describe("dates", () => {
  it("detects weekends", () => {
    expect(isWeekend("2027-03-13")).toBe(true); // Sat
    expect(isWeekend("2027-03-09")).toBe(false); // Tue
  });

  it("lists nights exclusive of checkout", () => {
    expect(eachNight("2027-03-09", "2027-03-11")).toEqual([
      "2027-03-09",
      "2027-03-10",
    ]);
  });

  it("resolves mai relative to Saigon today", () => {
    const r = resolveRelativeDates("còn phòng mai không", "2027-03-01");
    expect(r.checkIn).toBe("2027-03-02");
    expect(r.checkOut).toBe("2027-03-03");
    expect(r.needsConfirmation).toBe(true);
  });

  it("resolves cuối tuần này", () => {
    // 2027-03-01 is Monday
    const r = resolveRelativeDates("cuối tuần này 2 người", "2027-03-01");
    expect(r.checkIn).toBe("2027-03-06"); // Sat
    expect(r.checkOut).toBe("2027-03-08"); // Mon
    expect(r.nights).toBe(2);
  });

  it("parses explicit VN date range", () => {
    const r = resolveRelativeDates("từ 12/5 đến 14/5", "2027-01-01");
    expect(r.checkIn).toBe("2027-05-12");
    expect(r.checkOut).toBe("2027-05-14");
    expect(r.needsConfirmation).toBe(false);
  });
});

describe("pricing", () => {
  it("sums weekday nights exactly", () => {
    const b = computePrice({
      unit: doubleRoom,
      checkIn: "2027-03-09",
      checkOut: "2027-03-11",
      childrenAges: [],
      holidayRules: [],
      childRules: [],
      depositPercent: 30,
      mode: "lodging",
    });
    expect(b.totalVnd).toBe(1_000_000);
    expect(b.depositVnd).toBe(300_000);
  });

  it("applies weekend price", () => {
    const b = computePrice({
      unit: doubleRoom,
      checkIn: "2027-03-13",
      checkOut: "2027-03-14",
      childrenAges: [],
      holidayRules: [],
      childRules: [],
      depositPercent: 30,
      mode: "lodging",
    });
    expect(b.totalVnd).toBe(700_000);
  });

  it("applies DEMO FAKE holiday multiplier", () => {
    const b = computePrice({
      unit: doubleRoom,
      checkIn: "2027-02-06",
      checkOut: "2027-02-07",
      childrenAges: [],
      holidayRules: holidays,
      childRules: [],
      depositPercent: 30,
      mode: "lodging",
    });
    // Sat base 700k * 2 = 1_400_000
    expect(b.totalVnd).toBe(1_400_000);
    expect(b.containsDemoFakeRules).toBe(true);
  });

  it("adds DEMO FAKE child surcharge per night", () => {
    const b = computePrice({
      unit: doubleRoom,
      checkIn: "2027-03-09",
      checkOut: "2027-03-11",
      childrenAges: [8],
      holidayRules: [],
      childRules,
      depositPercent: 30,
      mode: "lodging",
    });
    // nights 500k*2=1_000_000; child 0.3*500k*2=300_000
    expect(b.totalVnd).toBe(1_300_000);
    expect(b.containsDemoFakeRules).toBe(true);
  });

  it("formats VND", () => {
    expect(formatVnd(1_500_000)).toContain("1.500.000");
  });
});

describe("availability", () => {
  it("returns available with exact price", () => {
    const q = bestAvailable(baseQuery());
    expect(q?.available).toBe(true);
    expect(q?.breakdown?.totalVnd).toBe(1_000_000);
  });

  it("sold out when occupancy covers quantity", () => {
    const quotes = quoteAvailability(
      baseQuery({
        occupancy: {
          u1: [
            { date: "2027-03-09", usedQuantity: 2 },
            { date: "2027-03-10", usedQuantity: 2 },
          ],
        },
      })
    );
    expect(quotes[0].available).toBe(false);
    expect(quotes[0].reasonUnavailable).toBe("sold_out");
    expect(quotes[0].suggestedDates?.length).toBeGreaterThan(0);
  });

  it("rejects over capacity without inventing vacancy", () => {
    const quotes = quoteAvailability(baseQuery({ adults: 5 }));
    expect(quotes[0].available).toBe(false);
    expect(quotes[0].reasonUnavailable).toBe("over_capacity");
    expect(quotes[0].breakdown).toBeUndefined();
  });

  it("restaurant uses single-day slot pricing", () => {
    const table: InventoryUnitConfig = {
      ...doubleRoom,
      id: "t1",
      kind: "table",
      name: "Bàn 4",
      weekdayPriceVnd: 100_000,
      weekendPriceVnd: 150_000,
      capacityAdults: 4,
      capacityChildren: 2,
      quantity: 3,
    };
    const q = bestAvailable({
      ...baseQuery({
        tenantType: "restaurant",
        units: [table],
        checkIn: "2027-03-09",
        checkOut: "2027-03-09",
        adults: 3,
      }),
    });
    expect(q?.breakdown?.totalVnd).toBe(100_000);
  });
});

describe("addDaysStr", () => {
  it("adds days", () => {
    expect(addDaysStr("2027-03-01", 1)).toBe("2027-03-02");
  });
});
