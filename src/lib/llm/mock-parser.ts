import type { GuestIntent, TenantType } from "@/lib/types";
import { resolveRelativeDates, addDaysStr } from "@/lib/engine/dates";

/**
 * Rule-based offline parser — default for tests/CI. No API key required.
 * Extracts structured intent; never invents prices or vacancy.
 */
export function parseGuestMessageMock(
  message: string,
  opts: {
    today: string;
    tenantType: TenantType;
    prior?: Partial<GuestIntent>;
  }
): GuestIntent {
  const text = message.trim();
  const lower = text.toLowerCase().normalize("NFC");
  const language: "vi" | "en" = /\b(hello|hi|please|available|price|book|room|table)\b/i.test(
    text
  ) && !/[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(text)
    ? "en"
    : "vi";

  const base: GuestIntent = {
    intent: "unknown",
    language,
    adults: opts.prior?.adults,
    childrenAges: opts.prior?.childrenAges,
    checkIn: opts.prior?.checkIn,
    checkOut: opts.prior?.checkOut,
    nights: opts.prior?.nights,
    unitPreference: opts.prior?.unitPreference,
    slotStart: opts.prior?.slotStart,
    guestName: opts.prior?.guestName,
    guestPhone: opts.prior?.guestPhone,
  };

  // Contact extraction
  const phoneMatch = text.match(/(?:\+?84|0)\d[\d\s.\-]{7,12}\d/);
  const nameMatch =
    text.match(/(?:tên\s*(?:tôi|em|mình)?\s*(?:là|:)?\s*|toi la |my name is\s+)([A-Za-zÀ-ỹĐđ\s]{2,40})/i) ||
    text.match(/^([A-Za-zÀ-ỹĐđ]{2,}(?:\s+[A-Za-zÀ-ỹĐđ]{2,}){0,4})\s*[,/|-]?\s*(?:\+?84|0)\d/);

  if (phoneMatch) {
    base.guestPhone = phoneMatch[0].replace(/[\s.\-]/g, "");
  }
  if (nameMatch) {
    base.guestName = nameMatch[1].trim().replace(/\s+/g, " ");
  }
  if (base.guestName && base.guestPhone) {
    base.intent = "provide_contact";
    return mergeDates(base, lower, opts);
  }

  if (/giảm giá|bớt|rẻ hơn|discount|cheap(er)?|negotiate|bớt giá|make.*deal/.test(lower)) {
    base.intent = "bargain";
    return mergeDates(base, lower, opts);
  }

  if (
    /^(xin\s*)?chào\b|^hello\b|^hi\b|^hey\b|cho hỏi|mình muốn hỏi/.test(lower) &&
    lower.length < 40 &&
    !/\d/.test(lower)
  ) {
    base.intent = "greeting";
    return base;
  }

  if (
    /wifi|mật khẩu|password|đường đi|chỉ đường|bãi tắm|check[- ]?in|nhận phòng|hủy|cancel|thực đơn|menu|giờ mở|parking|đậu xe|gửi xe|sức chứa|capacity|bếp/.test(
      lower
    )
  ) {
    base.intent = "faq";
    base.faqTopic = lower.slice(0, 80);
    return base;
  }

  if (
    /đặt|giữ chỗ|giu cho|book|reserve|chốt|muốn lấy|hold|em lấy|mình lấy/.test(lower)
  ) {
    base.intent = "book";
  } else if (/còn phòng|còn bàn|trống|available|hết phòng|hết bàn|phòng trống/.test(lower)) {
    base.intent = "availability";
  } else if (/giá|bao nhiêu|price|cost|tính tiền/.test(lower)) {
    base.intent = "price";
  } else if (/gặp chủ|nói chuyện với chủ|gọi chủ|chuyển chủ|owner|handoff|người thật/.test(lower)) {
    base.intent = "handoff";
    return base;
  }

  // Guests
  const adultsMatch =
    lower.match(/(\d+)\s*(người lớn|adults?)/) ||
    lower.match(/(\d+)\s*(người|khách|guests?|pax)/);
  const childrenMatch = lower.match(/(\d+)\s*(trẻ\s*em|tre em|children|kids?|bé)/);
  // Prefer "8 tuổi" / "tuổi 8" / "tuổi 5 và 8" — avoid empty → 0
  const agesBefore = [...lower.matchAll(/(\d{1,2})\s*tuổi/gi)].map((m) => Number(m[1]));
  const agesAfterMatch = lower.match(/\btuổi\s*([0-9]+(?:\s*[,vàand\s]+[0-9]+)*)/i);
  const agesAfter = agesAfterMatch
    ? agesAfterMatch[1]
        .split(/[,\s vàand]+/)
        .map((x) => Number(x.trim()))
        .filter((x) => Number.isFinite(x) && x >= 0 && x <= 17)
    : [];
  const agesEn = [...lower.matchAll(/age[s]?\s*([0-9]+)/gi)].map((m) => Number(m[1]));

  if (adultsMatch) base.adults = Number(adultsMatch[1]);
  const uniqueAges = [
    ...new Set(
      [...agesBefore, ...agesAfter, ...agesEn].filter(
        (x) => Number.isFinite(x) && x >= 0 && x <= 17
      )
    ),
  ];

  if (childrenMatch) {
    const n = Number(childrenMatch[1]);
    if (uniqueAges.length > 0) {
      base.childrenAges = uniqueAges.slice(0, n);
      while (base.childrenAges.length < n) {
        base.childrenAges.push(uniqueAges[uniqueAges.length - 1] ?? 6);
      }
    } else {
      base.childrenAges = Array.from({ length: n }, () => 6);
    }
  } else if (uniqueAges.length > 0) {
    base.childrenAges = uniqueAges;
  }

  if (base.adults === undefined && base.childrenAges === undefined) {
    const alone =
      lower.match(/(\d+)\s*(người|khách)/) ||
      lower.match(/for\s+(\d+)\s*(guests?|people|adults?|pax)?/i) ||
      lower.match(/table\s+for\s+(\d+)/i);
    if (alone) base.adults = Number(alone[1]);
  }

  // Unit preference
  if (/phòng đôi|phong doi|double/.test(lower)) base.unitPreference = "đôi";
  else if (/phòng đơn|phong don|single|twin/.test(lower)) base.unitPreference = "đơn";
  else if (/gia đình|gia dinh|family|suite/.test(lower)) base.unitPreference = "gia đình";
  else if (/villa|biệt thự|biet thu|nguyên căn|nguyen can/.test(lower))
    base.unitPreference = "villa";
  else if (/bàn\s*(\d+)|ban\s*(\d+)|table\s*(\d+)/.test(lower)) {
    const m = lower.match(/(?:bàn|ban|table)\s*(\d+)/);
    if (m) base.unitPreference = `ban-${m[1]}`;
  } else if (/bàn lớn|ban lon|large table/.test(lower)) base.unitPreference = "lớn";
  else if (/bàn|ban|table/.test(lower) && opts.tenantType === "restaurant") {
    base.unitPreference = "bàn";
  }

  // Restaurant time slot — "18h", "18:30", "7pm" (do not eat following guest counts as minutes)
  const timeMatch =
    lower.match(/(\d{1,2}):(\d{2})/) ||
    lower.match(/(\d{1,2})\s*h(?:ours?)?\b/) ||
    lower.match(/(\d{1,2})\s*(?:pm|am)\b/);
  if (timeMatch && opts.tenantType === "restaurant") {
    let hh = Number(timeMatch[1]);
    const mm = timeMatch[2] && timeMatch[0].includes(":") ? Number(timeMatch[2]) : 0;
    if (/pm/i.test(timeMatch[0]) && hh < 12) hh += 12;
    base.slotStart = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
  }

  const withDates = mergeDates(base, lower, opts);

  if (
    withDates.intent === "unknown" &&
    (withDates.checkIn || withDates.adults || withDates.unitPreference)
  ) {
    withDates.intent = "availability";
  }

  return withDates;
}

function mergeDates(
  base: GuestIntent,
  lower: string,
  opts: { today: string; tenantType: TenantType; prior?: Partial<GuestIntent> }
): GuestIntent {
  const resolved = resolveRelativeDates(lower, opts.today);
  if (resolved.checkIn) base.checkIn = resolved.checkIn;
  if (resolved.checkOut) base.checkOut = resolved.checkOut;
  if (resolved.nights) base.nights = resolved.nights;
  if (resolved.mention) base.rawRelativeDateMention = resolved.mention;
  if (resolved.needsConfirmation) base.needsDateConfirmation = true;

  if (base.checkIn && !base.checkOut) {
    const n = base.nights ?? opts.prior?.nights ?? 1;
    base.nights = n;
    base.checkOut =
      opts.tenantType === "restaurant" ? base.checkIn : addDaysStr(base.checkIn, n);
  }

  if (opts.tenantType === "restaurant" && base.checkIn) {
    base.checkOut = base.checkIn;
    base.nights = 0;
  }

  return base;
}

/** Phrase a Vietnamese reply from engine output — no invented numbers. */
export function phraseReplyFromEngine(args: {
  intent: GuestIntent;
  tenantName: string;
  lines: string[];
  depositInfo?: { depositVnd: number; percent: number; bankName: string; account: string; accountName: string };
  language: "vi" | "en";
}): string {
  const { intent, tenantName, lines, depositInfo, language } = args;
  const header =
    language === "en"
      ? `${tenantName} assistant:`
      : `Trợ lý ${tenantName}:`;

  if (intent.needsDateConfirmation && intent.checkIn) {
    const confirm =
      language === "en"
        ? `I understood your dates as check-in ${intent.checkIn}` +
          (intent.checkOut ? `, check-out ${intent.checkOut}` : "") +
          (intent.rawRelativeDateMention
            ? ` (from “${intent.rawRelativeDateMention}”). Please confirm.`
            : ". Please confirm.")
        : `Em hiểu lịch anh/chị là nhận ${intent.checkIn}` +
          (intent.checkOut ? `, trả ${intent.checkOut}` : "") +
          (intent.rawRelativeDateMention
            ? ` (từ “${intent.rawRelativeDateMention}”). Anh/chị xác nhận giúp em nhé.`
            : ". Anh/chị xác nhận giúp em nhé.");
    return [header, confirm, ...lines].join("\n");
  }

  let body = [header, ...lines].join("\n");
  if (depositInfo) {
    const dep =
      language === "en"
        ? `Demo deposit (not a real payment): ${depositInfo.percent}% = ${depositInfo.depositVnd.toLocaleString("vi-VN")} VND via mock transfer ${depositInfo.bankName} ${depositInfo.account} (${depositInfo.accountName}).`
        : `Cọc demo (KHÔNG phải thanh toán thật): ${depositInfo.percent}% = ${depositInfo.depositVnd.toLocaleString("vi-VN")}đ — chuyển khoản giả lập ${depositInfo.bankName} ${depositInfo.account} (${depositInfo.accountName}).`;
    body += "\n" + dep;
  }
  return body;
}
