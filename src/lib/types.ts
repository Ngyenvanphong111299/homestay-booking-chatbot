/** Shared domain types for the deterministic booking engine */

export type TenantType = "homestay" | "villa" | "restaurant";

export type BookingStatus =
  | "pending"
  | "held"
  | "confirmed"
  | "rejected"
  | "expired";

export type InventoryKind = "room_class" | "villa" | "table";

export interface ChildRule {
  /** DEMO FAKE fixture — labeled clearly in UI/seed/README */
  _demoFake: true;
  label: string;
  /** Age inclusive lower bound */
  minAge: number;
  /** Age inclusive upper bound; null = open */
  maxAge: number | null;
  /** Fraction of adult night price added per child per night (lodging) or per booking (restaurant) */
  surchargeFractionOfAdult: number;
}

export interface HolidayRule {
  /** DEMO FAKE fixture — not real Vietnamese holiday official rates */
  _demoFake: true;
  label: string;
  /** Inclusive YYYY-MM-DD */
  startDate: string;
  endDate: string;
  /** Multiplier applied on top of weekday/weekend base */
  priceMultiplier: number;
}

export interface FaqEntry {
  q: string;
  a: string;
}

export interface TenantPolicies {
  checkInNote: string;
  cancellation: string;
  pets: string;
  smoking: string;
  extraNotes: string[];
}

export interface InventoryUnitConfig {
  id: string;
  code: string;
  name: string;
  kind: InventoryKind;
  description: string;
  capacityAdults: number;
  capacityChildren: number;
  quantity: number;
  weekdayPriceVnd: number;
  weekendPriceVnd: number;
  amenities: string[];
}

export interface OccupancySlice {
  date: string; // YYYY-MM-DD
  usedQuantity: number;
}

export interface QuoteNightLine {
  date: string;
  dayType: "weekday" | "weekend" | "holiday";
  basePriceVnd: number;
  holidayLabel?: string;
  holidayMultiplier?: number;
  nightTotalVnd: number;
}

export interface ChildSurchargeLine {
  age: number;
  ruleLabel: string;
  amountVnd: number;
}

export interface PriceBreakdown {
  nights: QuoteNightLine[];
  childSurcharges: ChildSurchargeLine[];
  subtotalVnd: number;
  totalVnd: number;
  depositPercent: number;
  depositVnd: number;
  currency: "VND";
  /** Always true for demo holiday/child lines when applied */
  containsDemoFakeRules: boolean;
}

export interface AvailabilityQuote {
  available: boolean;
  unit: InventoryUnitConfig;
  remainingQuantity: number;
  reasonUnavailable?: string;
  breakdown?: PriceBreakdown;
  suggestedDates?: { checkIn: string; checkOut: string }[];
}

export interface GuestIntent {
  intent:
    | "greeting"
    | "availability"
    | "price"
    | "book"
    | "faq"
    | "bargain"
    | "handoff"
    | "provide_contact"
    | "unknown";
  checkIn?: string; // YYYY-MM-DD
  checkOut?: string;
  nights?: number;
  adults?: number;
  childrenAges?: number[];
  partySize?: number;
  unitPreference?: string;
  slotStart?: string; // HH:mm restaurant
  guestName?: string;
  guestPhone?: string;
  faqTopic?: string;
  language: "vi" | "en";
  rawRelativeDateMention?: string;
  needsDateConfirmation?: boolean;
}

export interface EngineQuery {
  tenantType: TenantType;
  units: InventoryUnitConfig[];
  occupancy: Record<string, OccupancySlice[]>; // unitId -> slices
  holidayRules: HolidayRule[];
  childRules: ChildRule[];
  depositPercent: number;
  checkIn: string;
  checkOut: string; // exclusive for lodging; for restaurant = checkIn
  adults: number;
  childrenAges: number[];
  unitPreference?: string;
  slotStart?: string;
  /** "today" in Asia/Saigon YYYY-MM-DD for relative suggestions */
  today: string;
}
