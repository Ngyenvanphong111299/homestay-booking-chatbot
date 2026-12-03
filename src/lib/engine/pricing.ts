import type {
  ChildRule,
  ChildSurchargeLine,
  HolidayRule,
  InventoryUnitConfig,
  PriceBreakdown,
  QuoteNightLine,
} from "@/lib/types";
import { dateInRangeInclusive, eachNight, isWeekend } from "./dates";

export function findHoliday(date: string, rules: HolidayRule[]): HolidayRule | undefined {
  return rules.find((r) => dateInRangeInclusive(date, r.startDate, r.endDate));
}

export function basePriceForDate(
  unit: InventoryUnitConfig,
  date: string,
  holidayRules: HolidayRule[]
): { dayType: QuoteNightLine["dayType"]; base: number; holiday?: HolidayRule } {
  const holiday = findHoliday(date, holidayRules);
  const weekend = isWeekend(date);
  const base = weekend ? unit.weekendPriceVnd : unit.weekdayPriceVnd;
  if (holiday) {
    return {
      dayType: "holiday",
      base: Math.round(base * holiday.priceMultiplier),
      holiday,
    };
  }
  return { dayType: weekend ? "weekend" : "weekday", base };
}

export function matchChildRule(age: number, rules: ChildRule[]): ChildRule | undefined {
  return rules.find((r) => age >= r.minAge && (r.maxAge === null || age <= r.maxAge));
}

/**
 * Deterministic lodging price: sum of nightly bases + child surcharges.
 * Restaurant: one "night" line = slot price for the booking date (weekday/weekend/holiday).
 */
export function computePrice(args: {
  unit: InventoryUnitConfig;
  checkIn: string;
  checkOut: string;
  childrenAges: number[];
  holidayRules: HolidayRule[];
  childRules: ChildRule[];
  depositPercent: number;
  mode: "lodging" | "restaurant";
}): PriceBreakdown {
  const nights =
    args.mode === "restaurant"
      ? [args.checkIn]
      : eachNight(args.checkIn, args.checkOut);

  let containsDemoFakeRules = false;
  const nightLines: QuoteNightLine[] = nights.map((date) => {
    const { dayType, base, holiday } = basePriceForDate(
      args.unit,
      date,
      args.holidayRules
    );
    if (holiday) containsDemoFakeRules = true;
    return {
      date,
      dayType,
      basePriceVnd: holiday
        ? isWeekend(date)
          ? args.unit.weekendPriceVnd
          : args.unit.weekdayPriceVnd
        : base,
      holidayLabel: holiday?.label,
      holidayMultiplier: holiday?.priceMultiplier,
      nightTotalVnd: base,
    };
  });

  const nightsSubtotal = nightLines.reduce((s, n) => s + n.nightTotalVnd, 0);

  // Child surcharge: per night for lodging, once for restaurant — fraction of adult base avg night
  const avgAdultNight =
    nightLines.length > 0 ? Math.round(nightsSubtotal / nightLines.length) : 0;

  const childSurcharges: ChildSurchargeLine[] = [];
  for (const age of args.childrenAges) {
    const rule = matchChildRule(age, args.childRules);
    if (!rule) continue;
    containsDemoFakeRules = true;
    const perUnit = Math.round(avgAdultNight * rule.surchargeFractionOfAdult);
    const amount =
      args.mode === "restaurant" ? perUnit : perUnit * nightLines.length;
    childSurcharges.push({
      age,
      ruleLabel: rule.label,
      amountVnd: amount,
    });
  }

  const childTotal = childSurcharges.reduce((s, c) => s + c.amountVnd, 0);
  const totalVnd = nightsSubtotal + childTotal;
  const depositVnd = Math.round((totalVnd * args.depositPercent) / 100);

  return {
    nights: nightLines,
    childSurcharges,
    subtotalVnd: nightsSubtotal,
    totalVnd,
    depositPercent: args.depositPercent,
    depositVnd,
    currency: "VND",
    containsDemoFakeRules,
  };
}

export function formatVnd(amount: number): string {
  return new Intl.NumberFormat("vi-VN").format(amount) + "đ";
}
