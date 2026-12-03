import type {
  AvailabilityQuote,
  EngineQuery,
  InventoryUnitConfig,
  OccupancySlice,
} from "@/lib/types";
import { addDaysStr, eachNight, nightCount } from "./dates";
import { computePrice } from "./pricing";

function usedOnDate(slices: OccupancySlice[] | undefined, date: string): number {
  if (!slices) return 0;
  return slices
    .filter((s) => s.date === date)
    .reduce((sum, s) => sum + s.usedQuantity, 0);
}

function remainingForRange(
  unit: InventoryUnitConfig,
  slices: OccupancySlice[] | undefined,
  dates: string[]
): number {
  if (dates.length === 0) return unit.quantity;
  let minRemain = unit.quantity;
  for (const d of dates) {
    const remain = unit.quantity - usedOnDate(slices, d);
    if (remain < minRemain) minRemain = remain;
  }
  return Math.max(0, minRemain);
}

function fitsCapacity(
  unit: InventoryUnitConfig,
  adults: number,
  childrenCount: number
): boolean {
  if (adults > unit.capacityAdults) return false;
  if (childrenCount > unit.capacityChildren) return false;
  if (adults + childrenCount > unit.capacityAdults + unit.capacityChildren) {
    return false;
  }
  return true;
}

function preferenceMatch(unit: InventoryUnitConfig, pref?: string): boolean {
  if (!pref) return true;
  const p = pref.toLowerCase().normalize("NFC");
  const hay = `${unit.code} ${unit.name} ${unit.kind}`.toLowerCase().normalize("NFC");
  if (hay.includes(p)) return true;
  // Specific table code like ban-4 — only exact/code match (avoid "ban" matching all tables)
  if (/^ban-\d+$/i.test(p) || /^bàn\s*\d+$/i.test(p)) {
    return hay.includes(p.replace(/^bàn\s*/i, "ban-")) || hay.includes(p);
  }
  // common Vietnamese aliases
  if (p.includes("đôi") || p.includes("doi") || p.includes("double")) {
    return /đôi|doi|double|couple/i.test(hay);
  }
  if (p.includes("gia đình") || p.includes("gia dinh") || p.includes("family")) {
    return /gia đình|family|suite/i.test(hay);
  }
  if (p.includes("đơn") || p.includes("don") || p.includes("single")) {
    return /đơn|don|single|twin/i.test(hay);
  }
  if (p.includes("villa") || p.includes("biệt thự") || p.includes("biet thu")) {
    return unit.kind === "villa";
  }
  if (p === "bàn" || p === "ban" || p === "table" || p === "lớn" || p.includes("bàn lớn") || p.includes("large")) {
    if (p === "lớn" || p.includes("bàn lớn") || p.includes("large")) {
      return /lớn|lon|large|8/i.test(hay);
    }
    return unit.kind === "table";
  }
  return false;
}

function suggestAlternatives(query: EngineQuery, unit: InventoryUnitConfig): {
  checkIn: string;
  checkOut: string;
}[] {
  const nights =
    query.tenantType === "restaurant"
      ? 0
      : Math.max(1, nightCount(query.checkIn, query.checkOut) || 1);
  const suggestions: { checkIn: string; checkOut: string }[] = [];
  // Scan next 14 days from requested check-in
  for (let offset = 1; offset <= 14 && suggestions.length < 3; offset++) {
    const cin = addDaysStr(query.checkIn, offset);
    const cout =
      query.tenantType === "restaurant" ? cin : addDaysStr(cin, nights);
    const dates =
      query.tenantType === "restaurant" ? [cin] : eachNight(cin, cout);
    const remain = remainingForRange(unit, query.occupancy[unit.id], dates);
    if (
      remain > 0 &&
      fitsCapacity(unit, query.adults, query.childrenAges.length)
    ) {
      suggestions.push({ checkIn: cin, checkOut: cout });
    }
  }
  return suggestions;
}

/**
 * Pure deterministic availability + pricing. LLM must never invent these numbers.
 */
export function quoteAvailability(query: EngineQuery): AvailabilityQuote[] {
  const childrenCount = query.childrenAges.length;
  const dates =
    query.tenantType === "restaurant"
      ? [query.checkIn]
      : eachNight(query.checkIn, query.checkOut);

  if (query.tenantType !== "restaurant" && dates.length === 0) {
    return [];
  }

  const preferred = query.units.filter((u) =>
    preferenceMatch(u, query.unitPreference)
  );
  const pool = preferred.length > 0 ? preferred : query.units;

  const quotes: AvailabilityQuote[] = [];

  for (const unit of pool) {
    if (!fitsCapacity(unit, query.adults, childrenCount)) {
      quotes.push({
        available: false,
        unit,
        remainingQuantity: 0,
        reasonUnavailable: "over_capacity",
      });
      continue;
    }

    const remaining = remainingForRange(unit, query.occupancy[unit.id], dates);
    if (remaining <= 0) {
      quotes.push({
        available: false,
        unit,
        remainingQuantity: 0,
        reasonUnavailable: "sold_out",
        suggestedDates: suggestAlternatives(query, unit),
      });
      continue;
    }

    const breakdown = computePrice({
      unit,
      checkIn: query.checkIn,
      checkOut: query.checkOut,
      childrenAges: query.childrenAges,
      holidayRules: query.holidayRules,
      childRules: query.childRules,
      depositPercent: query.depositPercent,
      mode: query.tenantType === "restaurant" ? "restaurant" : "lodging",
    });

    quotes.push({
      available: true,
      unit,
      remainingQuantity: remaining,
      breakdown,
    });
  }

  // Sort: available first, then price ascending
  quotes.sort((a, b) => {
    if (a.available !== b.available) return a.available ? -1 : 1;
    const pa = a.breakdown?.totalVnd ?? Number.MAX_SAFE_INTEGER;
    const pb = b.breakdown?.totalVnd ?? Number.MAX_SAFE_INTEGER;
    return pa - pb;
  });

  return quotes;
}

/** Best available quote, or null if none */
export function bestAvailable(query: EngineQuery): AvailabilityQuote | null {
  const quotes = quoteAvailability(query);
  return quotes.find((q) => q.available) ?? null;
}

export function anyLargerUnit(
  units: InventoryUnitConfig[],
  adults: number,
  children: number
): InventoryUnitConfig | undefined {
  return units.find((u) => fitsCapacity(u, adults, children));
}
