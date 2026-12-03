import type { GuestIntent, TenantType } from "@/lib/types";
import { addDaysStr, resolveRelativeDates } from "@/lib/engine/dates";

/** Vietnamese mobile / landline-ish: 0xxxxxxxxx or +84… */
export function extractVietnamesePhone(text: string): string | undefined {
  const m = text.match(/(?:\+?84|0)\d[\d\s.\-]{7,12}\d/);
  if (!m) return undefined;
  return m[0].replace(/[\s.\-]/g, "");
}

export function extractGuestName(text: string): string | undefined {
  const patterns = [
    /(?:tên\s*(?:tôi|em|mình)?\s*(?:là|:)?\s*|toi la\s+|my name is\s+)([A-Za-zÀ-ỹĐđ][A-Za-zÀ-ỹĐđ\s]{1,40})/i,
    /^([A-Za-zÀ-ỹĐđ]{2,}(?:\s+[A-Za-zÀ-ỹĐđ]{2,}){0,4})\s*[,/|-]\s*(?:\+?84|0)\d/,
    /^([A-Za-zÀ-ỹĐđ]{2,}(?:\s+[A-Za-zÀ-ỹĐđ]{2,}){0,3})\s*,\s*(?:\+?84|0)\d/,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m?.[1]) {
      return m[1]
        .trim()
        .replace(/\s+/g, " ")
        .replace(/[,.]$/, "");
    }
  }
  return undefined;
}

/**
 * Guest counts — deterministic.
 * "villa 5 người", "bàn 4 người … 1 trẻ", "2 người lớn 1 trẻ 8 tuổi"
 */
export function extractGuestCounts(text: string): {
  adults?: number;
  childrenAges?: number[];
} {
  const lower = text.toLowerCase().normalize("NFC");
  const out: { adults?: number; childrenAges?: number[] } = {};

  const adultsExplicit =
    lower.match(/(\d+)\s*(người lớn|nguoi lon|adults?)/) ||
    lower.match(
      /(?:villa|biệt thự|biet thu|phòng|phong|bàn|ban|table|cho|for)\s+(\d+)\s*(người|nguoi|khách|khach|guests?|pax|people)/
    ) ||
    lower.match(/(\d+)\s*(người|nguoi|khách|khach|guests?|pax)(?!\s*lớn)/);

  const childrenMatch = lower.match(/(\d+)\s*(trẻ\s*em|tre em|trẻ|tre|children|kids?|bé)/);
  const agesBefore = [...lower.matchAll(/(\d{1,2})\s*tuổi/gi)].map((m) => Number(m[1]));
  const agesAfterMatch = lower.match(/\btuổi\s*([0-9]+(?:\s*[,vàand\s]+[0-9]+)*)/i);
  const agesAfter = agesAfterMatch
    ? agesAfterMatch[1]
        .split(/[,\s vàand]+/)
        .map((x) => Number(x.trim()))
        .filter((x) => Number.isFinite(x) && x >= 0 && x <= 17)
    : [];
  const agesEn = [...lower.matchAll(/age[s]?\s*([0-9]+)/gi)].map((m) => Number(m[1]));
  const uniqueAges = [
    ...new Set(
      [...agesBefore, ...agesAfter, ...agesEn].filter(
        (x) => Number.isFinite(x) && x >= 0 && x <= 17
      )
    ),
  ];

  if (adultsExplicit) {
    out.adults = Number(adultsExplicit[1]);
  } else {
    const alone =
      lower.match(/for\s+(\d+)\s*(guests?|people|adults?|pax)?/i) ||
      lower.match(/table\s+for\s+(\d+)/i);
    if (alone) out.adults = Number(alone[1]);
  }

  if (childrenMatch) {
    const n = Number(childrenMatch[1]);
    if (uniqueAges.length > 0) {
      const ages = uniqueAges.slice(0, n);
      while (ages.length < n) ages.push(uniqueAges[uniqueAges.length - 1] ?? 6);
      out.childrenAges = ages;
    } else {
      out.childrenAges = Array.from({ length: n }, () => 6);
    }
  } else if (uniqueAges.length > 0) {
    out.childrenAges = uniqueAges;
  }

  // "4 người … 1 trẻ" — adults stay 4 (party adults), not 4-1
  return out;
}

export function extractUnitPreference(
  text: string,
  tenantType: TenantType
): string | undefined {
  const lower = text.toLowerCase().normalize("NFC");
  if (/phòng đôi|phong doi|double/.test(lower)) return "đôi";
  if (/phòng đơn|phong don|single|twin/.test(lower)) return "đơn";
  if (/gia đình|gia dinh|family|suite/.test(lower)) return "gia đình";
  if (/villa|biệt thự|biet thu|nguyên căn|nguyen can/.test(lower)) return "villa";
  const banN = lower.match(/(?:bàn|ban|table)\s*(\d+)/);
  if (banN) return `ban-${banN[1]}`;
  if (/bàn lớn|ban lon|large table/.test(lower)) return "lớn";
  if (/bàn|ban|table/.test(lower) && tenantType === "restaurant") return "bàn";
  return undefined;
}

export function extractSlotStart(
  text: string,
  tenantType: TenantType
): string | undefined {
  if (tenantType !== "restaurant") return undefined;
  const lower = text.toLowerCase().normalize("NFC");
  const timeMatch =
    lower.match(/(\d{1,2}):(\d{2})/) ||
    lower.match(/(\d{1,2})\s*h(?:ours?)?\b/) ||
    lower.match(/(\d{1,2})\s*(?:pm|am)\b/);
  if (!timeMatch) return undefined;
  let hh = Number(timeMatch[1]);
  const mm = timeMatch[2] && timeMatch[0].includes(":") ? Number(timeMatch[2]) : 0;
  if (/pm/i.test(timeMatch[0]) && hh < 12) hh += 12;
  if (/am/i.test(timeMatch[0]) && hh === 12) hh = 0;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

/**
 * Apply deterministic extractors over an LLM (or mock) intent.
 * Relative / VN dates are ALWAYS resolved in TypeScript — never trusted from the model.
 */
export function normalizeGuestIntent(
  message: string,
  intent: GuestIntent,
  opts: {
    today: string;
    tenantType: TenantType;
    prior?: Partial<GuestIntent>;
  }
): GuestIntent {
  const next: GuestIntent = { ...intent };

  const phone = extractVietnamesePhone(message);
  const name = extractGuestName(message);
  if (phone) next.guestPhone = phone;
  if (name) next.guestName = name;
  if (next.guestName && next.guestPhone) {
    next.intent = "provide_contact";
  }

  const counts = extractGuestCounts(message);
  if (counts.adults !== undefined) next.adults = counts.adults;
  if (counts.childrenAges !== undefined) next.childrenAges = counts.childrenAges;

  const pref = extractUnitPreference(message, opts.tenantType);
  if (pref) next.unitPreference = pref;

  const slot = extractSlotStart(message, opts.tenantType);
  if (slot) next.slotStart = slot;

  // Dates: code resolver wins whenever the message contains a date expression
  const resolved = resolveRelativeDates(message, opts.today);
  if (resolved.checkIn) {
    next.checkIn = resolved.checkIn;
    next.checkOut = resolved.checkOut;
    next.nights = resolved.nights;
    if (resolved.mention) next.rawRelativeDateMention = resolved.mention;
    next.needsDateConfirmation = resolved.needsConfirmation;
  } else if (resolved.nights !== undefined) {
    next.nights = resolved.nights;
  }

  // Clear model-invented ISO dates when the message only had a relative phrase
  // that the resolver handled — already overridden above.
  // If the model set dates but the message had none, keep model/prior via merge later.

  if (next.checkIn && !next.checkOut) {
    const n = next.nights ?? opts.prior?.nights ?? 1;
    next.nights = n;
    next.checkOut =
      opts.tenantType === "restaurant" ? next.checkIn : addDaysStr(next.checkIn, n);
  }

  if (opts.tenantType === "restaurant" && next.checkIn) {
    next.checkOut = next.checkIn;
    next.nights = 0;
  }

  return next;
}
