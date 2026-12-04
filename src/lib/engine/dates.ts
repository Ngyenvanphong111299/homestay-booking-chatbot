import { addDays, format, getDay, parseISO, differenceInCalendarDays } from "date-fns";
import { toZonedTime, formatInTimeZone } from "date-fns-tz";

export const TZ = "Asia/Saigon";

/** Current calendar date in Asia/Saigon as YYYY-MM-DD */
export function todayInSaigon(now: Date = new Date()): string {
  return formatInTimeZone(now, TZ, "yyyy-MM-dd");
}

export function formatSaigon(now: Date = new Date(), pattern = "yyyy-MM-dd HH:mm"): string {
  return formatInTimeZone(now, TZ, pattern);
}

export function isWeekend(dateStr: string): boolean {
  const d = parseISO(dateStr);
  const day = getDay(d); // 0 Sun … 6 Sat
  return day === 0 || day === 6;
}

export function eachNight(checkIn: string, checkOut: string): string[] {
  const nights: string[] = [];
  let cur = parseISO(checkIn);
  const end = parseISO(checkOut);
  while (cur < end) {
    nights.push(format(cur, "yyyy-MM-dd"));
    cur = addDays(cur, 1);
  }
  return nights;
}

export function nightCount(checkIn: string, checkOut: string): number {
  return Math.max(0, differenceInCalendarDays(parseISO(checkOut), parseISO(checkIn)));
}

export function addDaysStr(dateStr: string, days: number): string {
  return format(addDays(parseISO(dateStr), days), "yyyy-MM-dd");
}

export function dateInRangeInclusive(date: string, start: string, end: string): boolean {
  return date >= start && date <= end;
}

/** Parse common Vietnamese relative phrases against a Saigon "today". */
export function resolveRelativeDates(
  text: string,
  today: string
): { checkIn?: string; checkOut?: string; nights?: number; mention?: string; needsConfirmation: boolean } {
  const lower = text.toLowerCase().normalize("NFC");
  const mention = (m: string) => ({ mention: m, needsConfirmation: true as const });

  const nightsFromText = (() => {
    const m = lower.match(/(\d+)\s*(đêm|dem|night|nights)/);
    return m ? Number(m[1]) : undefined;
  })();

  if (/h[ôo]m\s*nay/.test(lower) || /\btoday\b/.test(lower)) {
    const nights = nightsFromText ?? 1;
    return {
      checkIn: today,
      nights,
      checkOut: addDaysStr(today, nights),
      ...mention("hôm nay"),
    };
  }
  if (/\bmai\b/.test(lower) || /\btomorrow\b/.test(lower)) {
    const cin = addDaysStr(today, 1);
    const nights = nightsFromText ?? 1;
    return {
      checkIn: cin,
      nights,
      checkOut: addDaysStr(cin, nights),
      ...mention("mai"),
    };
  }
  if (/ngày\s*kia|mot\s*kia|mốt/.test(lower)) {
    const cin = addDaysStr(today, 2);
    const nights = nightsFromText ?? 1;
    return {
      checkIn: cin,
      nights,
      checkOut: addDaysStr(cin, nights),
      ...mention("ngày kia"),
    };
  }
  if (/cuối\s*tuần\s*này|cuoi\s*tuan\s*nay|this\s*weekend/.test(lower)) {
    const d = parseISO(today);
    const day = getDay(d);
    // Next Saturday from today (if today is Sat, use today; if Sun, next Sat)
    let toSat = (6 - day + 7) % 7;
    if (day === 0) toSat = 6; // Sunday → next Saturday
    if (day === 6) toSat = 0;
    const sat = addDaysStr(today, toSat);
    // Default: Sat check-in → Mon check-out (2 nights) unless nights stated
    const nights = nightsFromText ?? 2;
    return {
      checkIn: sat,
      checkOut: addDaysStr(sat, nights),
      nights,
      ...mention("cuối tuần này"),
    };
  }
  if (/tuần\s*sau|tuan\s*sau|next\s*week/.test(lower)) {
    const cin = addDaysStr(today, 7);
    const nights = nightsFromText ?? 2;
    return {
      checkIn: cin,
      checkOut: addDaysStr(cin, nights),
      nights,
      ...mention("tuần sau"),
    };
  }

  // Explicit ranges: 12/5-14/5, 12-14/5, 2026-05-12 đến 14/5
  const isoRange = lower.match(/(\d{4}-\d{2}-\d{2}).{0,12}(\d{4}-\d{2}-\d{2})/);
  if (isoRange) {
    return {
      checkIn: isoRange[1],
      checkOut: isoRange[2],
      nights: nightCount(isoRange[1], isoRange[2]),
      needsConfirmation: false,
    };
  }

  const dmyRange = lower.match(
    /(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?\s*(?:đến|toi|tới|to|->|-|–|—)\s*(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?/
  );
  if (dmyRange) {
    const year = inferYear(today, dmyRange[3], dmyRange[6]);
    const checkIn = toIso(year, dmyRange[2], dmyRange[1]);
    const y2 = dmyRange[6] ? inferYear(today, dmyRange[6]) : year;
    const checkOut = toIso(y2, dmyRange[5], dmyRange[4]);
    return { checkIn, checkOut, nights: nightCount(checkIn, checkOut), needsConfirmation: false };
  }

  // Single date + N đêm
  const single = lower.match(/(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?/);
  const nightsMatch = lower.match(/(\d+)\s*(đêm|dem|night|nights)/);
  if (single) {
    const year = inferYear(today, single[3]);
    const checkIn = toIso(year, single[2], single[1]);
    const nights = nightsMatch ? Number(nightsMatch[1]) : 1;
    return {
      checkIn,
      nights,
      checkOut: addDaysStr(checkIn, nights),
      needsConfirmation: !nightsMatch,
    };
  }

  if (nightsMatch) {
    return { nights: Number(nightsMatch[1]), needsConfirmation: true };
  }

  return { needsConfirmation: false };
}

function inferYear(today: string, y1?: string, y2?: string): number {
  const raw = y1 || y2;
  if (raw) {
    const n = Number(raw);
    return n < 100 ? 2000 + n : n;
  }
  return Number(today.slice(0, 4));
}

function toIso(year: number, month: string, day: string): string {
  return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
}

export function saigonNow(): Date {
  return toZonedTime(new Date(), TZ);
}
