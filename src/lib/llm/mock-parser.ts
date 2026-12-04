import type { GuestIntent, TenantType } from "@/lib/types";
import { normalizeGuestIntent } from "./normalize-intent";

/**
 * Rule-based offline parser — default for tests/CI. No API key required.
 * Extracts structured intent; never invents prices or vacancy.
 * Dates / phone / guest counts are finalized by normalizeGuestIntent.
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
  const language: "vi" | "en" =
    /\b(hello|hi|please|available|price|book|room|table)\b/i.test(text) &&
    !/[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(
      text
    )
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

  if (/giảm giá|bớt|rẻ hơn|discount|cheap(er)?|negotiate|bớt giá|make.*deal/.test(lower)) {
    base.intent = "bargain";
  } else if (
    /^(xin\s*)?chào\b|^hello\b|^hi\b|^hey\b|cho hỏi|mình muốn hỏi/.test(lower) &&
    lower.length < 40 &&
    !/\d/.test(lower)
  ) {
    base.intent = "greeting";
  } else if (
    /wifi|mật khẩu|password|đường đi|chỉ đường|bãi tắm|check[- ]?in|nhận phòng|hủy|cancel|thực đơn|menu|giờ mở|parking|đậu xe|gửi xe|sức chứa|capacity|bếp/.test(
      lower
    )
  ) {
    base.intent = "faq";
    base.faqTopic = lower.slice(0, 80);
  } else if (/đặt|giữ chỗ|giu cho|book|reserve|chốt|muốn lấy|hold|em lấy|mình lấy/.test(lower)) {
    base.intent = "book";
  } else if (/còn phòng|còn bàn|trống|available|hết phòng|hết bàn|phòng trống/.test(lower)) {
    base.intent = "availability";
  } else if (/giá|bao nhiêu|price|cost|tính tiền/.test(lower)) {
    base.intent = "price";
  } else if (/gặp chủ|nói chuyện với chủ|gọi chủ|chuyển chủ|owner|handoff|người thật/.test(lower)) {
    base.intent = "handoff";
  }

  const normalized = normalizeGuestIntent(message, base, opts);

  if (
    normalized.intent === "unknown" &&
    (normalized.checkIn || normalized.adults || normalized.unitPreference)
  ) {
    normalized.intent = "availability";
  }

  return normalized;
}

/** Phrase a Vietnamese reply from engine output — no invented numbers. */
export function phraseReplyFromEngine(args: {
  intent: GuestIntent;
  tenantName: string;
  lines: string[];
  depositInfo?: {
    depositVnd: number;
    percent: number;
    bankName: string;
    account: string;
    accountName: string;
  };
  language: "vi" | "en";
}): string {
  const { intent, tenantName, lines, depositInfo, language } = args;
  const header = language === "en" ? `${tenantName} assistant:` : `Trợ lý ${tenantName}:`;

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

/**
 * Ensure a reply never claims vacancy or VND amounts that the engine did not produce.
 * Replaces unsafe replies with a grounded sold-out / ask-again line when needed.
 */
export function validateReplyAgainstEngine(args: {
  reply: string;
  quotes: { available: boolean; breakdown?: { totalVnd: number; depositVnd: number; nights: { nightTotalVnd: number }[]; childSurcharges: { amountVnd: number }[] } }[] | null;
  language: "vi" | "en";
  tenantName: string;
}): string {
  const { reply, quotes, language, tenantName } = args;
  if (!quotes || quotes.length === 0) return reply;

  const anyAvailable = quotes.some((q) => q.available);
  const engineAmounts = new Set<number>();
  for (const q of quotes) {
    if (!q.breakdown) continue;
    engineAmounts.add(q.breakdown.totalVnd);
    engineAmounts.add(q.breakdown.depositVnd);
    for (const n of q.breakdown.nights) engineAmounts.add(n.nightTotalVnd);
    for (const c of q.breakdown.childSurcharges) engineAmounts.add(c.amountVnd);
  }

  const claimsVacancy = /còn\s+\d+|còn trống|is available|available —/i.test(reply);
  const claimsSoldOut = /hết chỗ|không còn|sold out|not available|vượt sức chứa/i.test(reply);

  if (!anyAvailable && claimsVacancy && !claimsSoldOut) {
    const header = language === "en" ? `${tenantName} assistant:` : `Trợ lý ${tenantName}:`;
    const line =
      language === "en"
        ? "Sold out for those dates (engine)."
        : "Đã hết chỗ cho lịch đó (theo máy tính chỗ trống).";
    return [header, line].join("\n");
  }

  // Strip hallucinated VND amounts not present in engine output
  if (engineAmounts.size > 0) {
    const mentioned = [...reply.matchAll(/(\d{1,3}(?:\.\d{3})+)\s*đ/g)].map((m) =>
      Number(m[1].replace(/\./g, ""))
    );
    const bad = mentioned.filter((a) => a >= 10_000 && !engineAmounts.has(a));
    if (bad.length > 0 && !anyAvailable) {
      const header = language === "en" ? `${tenantName} assistant:` : `Trợ lý ${tenantName}:`;
      const line =
        language === "en"
          ? "Sold out for those dates (engine)."
          : "Đã hết chỗ cho lịch đó (theo máy tính chỗ trống).";
      return [header, line].join("\n");
    }
  }

  return reply;
}
