import { prisma } from "@/lib/db";
import {
  bestAvailable,
  formatVnd,
  quoteAvailability,
  todayInSaigon,
  anyLargerUnit,
} from "@/lib/engine";
import { parseGuestMessage, type LlmParseResult } from "@/lib/llm/minimax";
import {
  phraseReplyFromEngine,
  validateReplyAgainstEngine,
} from "@/lib/llm/mock-parser";
import { createHeldBooking, expireStaleHolds } from "@/lib/bookings/hold";
import type {
  ChildRule,
  GuestIntent,
  HolidayRule,
  InventoryUnitConfig,
  OccupancySlice,
  TenantType,
  FaqEntry,
} from "@/lib/types";

export async function loadTenantContext(slug: string) {
  await expireStaleHolds();
  const tenant = await prisma.tenant.findUnique({
    where: { slug },
    include: { inventoryUnits: { orderBy: { sortOrder: "asc" } } },
  });
  if (!tenant) return null;

  const units: InventoryUnitConfig[] = tenant.inventoryUnits.map((u) => ({
    id: u.id,
    code: u.code,
    name: u.name,
    kind: u.kind as InventoryUnitConfig["kind"],
    description: u.description,
    capacityAdults: u.capacityAdults,
    capacityChildren: u.capacityChildren,
    quantity: u.quantity,
    weekdayPriceVnd: u.weekdayPriceVnd,
    weekendPriceVnd: u.weekendPriceVnd,
    amenities: JSON.parse(u.amenitiesJson) as string[],
  }));

  const blocks = await prisma.calendarBlock.findMany({
    where: { inventoryUnitId: { in: units.map((u) => u.id) } },
  });

  const occupancy: Record<string, OccupancySlice[]> = {};
  for (const b of blocks) {
    (occupancy[b.inventoryUnitId] ??= []).push({
      date: b.date,
      usedQuantity: b.quantity,
    });
  }

  return {
    tenant,
    units,
    occupancy,
    holidayRules: JSON.parse(tenant.holidayRulesJson) as HolidayRule[],
    childRules: JSON.parse(tenant.childRulesJson) as ChildRule[],
    faq: JSON.parse(tenant.faqJson) as FaqEntry[],
  };
}

export async function handleChatMessage(args: {
  slug: string;
  sessionId?: string;
  message: string;
  provider?: "mock" | "minimax";
  /** Override Asia/Saigon "today" (YYYY-MM-DD) — used by evals for determinism */
  todayOverride?: string;
  /**
   * Reuse a parse already done for this turn (evals / multi-step).
   * When set, the orchestrator does NOT call the LLM again.
   */
  preParsed?: LlmParseResult;
}) {
  const ctx = await loadTenantContext(args.slug);
  if (!ctx) return { error: "tenant_not_found" as const };

  const { tenant, units, occupancy, holidayRules, childRules, faq } = ctx;
  const today = args.todayOverride ?? todayInSaigon();

  let session = args.sessionId
    ? await prisma.chatSession.findUnique({ where: { id: args.sessionId } })
    : null;
  if (!session || session.tenantId !== tenant.id) {
    session = await prisma.chatSession.create({
      data: { tenantId: tenant.id, messagesJson: "[]" },
    });
  }

  const prior = session.lastIntentJson
    ? (JSON.parse(session.lastIntentJson) as Partial<GuestIntent>)
    : undefined;

  const parsed =
    args.preParsed ??
    (await parseGuestMessage(args.message, {
      today,
      tenantType: tenant.type as TenantType,
      prior,
      provider: args.provider,
    }));

  const intent = mergePrior(parsed.intent, prior);
  const lang = intent.language;
  const lines: string[] = [];
  let engineQuotes = null as ReturnType<typeof quoteAvailability> | null;
  let bookingCreated: { bookingId: string; holdExpiresAt: Date } | null = null;
  let handoff = false;

  const canQuote =
    intent.checkIn &&
    (tenant.type === "restaurant" || intent.checkOut) &&
    (intent.adults ?? 0) >= 1;

  if (intent.intent === "greeting") {
    lines.push(
      lang === "en"
        ? `Welcome to ${tenant.name} (demo). Tell me your dates and party size.`
        : `Chào anh/chị! Em là trợ lý demo của ${tenant.name}. Anh/chị cho em xin ngày và số khách nhé.`
    );
  } else if (intent.intent === "bargain") {
    handoff = true;
    lines.push(
      lang === "en"
        ? "I cannot discount prices. Connecting you to the owner."
        : "Em không được tự giảm giá. Em chuyển chủ cơ sở hỗ trợ anh/chị nhé."
    );
  } else if (intent.intent === "handoff") {
    handoff = true;
    lines.push(
      lang === "en"
        ? `Please contact the owner at ${tenant.contactPhone} (demo number).`
        : `Anh/chị liên hệ chủ qua ${tenant.contactPhone} (SĐT demo) hoặc để lại tên + SĐT.`
    );
  } else if (intent.intent === "faq") {
    const hit = faq.find(
      (f) =>
        intent.faqTopic &&
        (f.q.toLowerCase().includes(intent.faqTopic.slice(0, 20)) ||
          intent.faqTopic.includes(f.q.toLowerCase().slice(0, 10)) ||
          matchFaq(intent.faqTopic, f))
    );
    if (hit) {
      lines.push(`${hit.q}: ${hit.a}`);
    } else {
      handoff = true;
      lines.push(
        lang === "en"
          ? "That is outside my demo FAQ — handing off to the owner."
          : "Câu hỏi ngoài FAQ demo — em chuyển chủ hỗ trợ."
      );
    }
  } else if (
    intent.intent === "provide_contact" ||
    (intent.intent === "book" && intent.guestName && intent.guestPhone)
  ) {
    if (!canQuote) {
      lines.push(
        lang === "en"
          ? "I still need dates and guest count before creating a hold."
          : "Em cần ngày và số khách trước khi giữ chỗ."
      );
    } else {
      const query = buildQuery();
      const best = bestAvailable(query!);
      if (!best?.available || !best.breakdown) {
        lines.push(
          lang === "en"
            ? "Sorry, nothing available to hold."
            : "Xin lỗi, hiện không còn chỗ để giữ."
        );
        engineQuotes = quoteAvailability(query!);
      } else {
        const result = await createHeldBooking({
          tenantId: tenant.id,
          tenantType: tenant.type as TenantType,
          inventoryUnitId: best.unit.id,
          unitQuantity: best.unit.quantity,
          checkIn: intent.checkIn!,
          checkOut: intent.checkOut ?? intent.checkIn!,
          adults: intent.adults ?? 1,
          childrenAges: intent.childrenAges ?? [],
          slotStart: intent.slotStart,
          unitPreference: intent.unitPreference,
          guestName: intent.guestName!,
          guestPhone: intent.guestPhone!,
          breakdown: best.breakdown,
          tenantName: tenant.name,
          tenantSlug: tenant.slug,
          unitName: best.unit.name,
        });
        if (!result.ok) {
          lines.push(
            lang === "en"
              ? "Could not hold — inventory raced. Please try other dates."
              : "Không giữ được chỗ (có người vừa giữ). Anh/chị thử ngày khác nhé."
          );
        } else {
          bookingCreated = {
            bookingId: result.bookingId,
            holdExpiresAt: result.holdExpiresAt,
          };
          lines.push(
            lang === "en"
              ? `Hold created for ${best.unit.name}. Owner notified via Zalo mock. Hold expires in 15 minutes.`
              : `Đã giữ tạm ${best.unit.name}. Chủ nhận thông báo Zalo mock. Hold hết hạn sau 15 phút nếu chưa duyệt.`
          );
          lines.push(
            lang === "en"
              ? `Total ${formatVnd(best.breakdown.totalVnd)}; deposit ${formatVnd(best.breakdown.depositVnd)} (${best.breakdown.depositPercent}%).`
              : `Tổng ${formatVnd(best.breakdown.totalVnd)}; cọc demo ${formatVnd(best.breakdown.depositVnd)} (${best.breakdown.depositPercent}%).`
          );
          engineQuotes = [best];
        }
      }
    }
  } else if (intent.intent === "book" && (!intent.guestName || !intent.guestPhone)) {
    if (canQuote) {
      const best = bestAvailable(buildQuery()!);
      if (best?.available && best.breakdown) {
        lines.push(
          lang === "en"
            ? `${best.unit.name} is available — total ${formatVnd(best.breakdown.totalVnd)}. Please send your name and phone to hold for 15 minutes.`
            : `${best.unit.name} còn trống — tổng ${formatVnd(best.breakdown.totalVnd)}. Anh/chị gửi họ tên + SĐT để em giữ chỗ 15 phút nhé.`
        );
        engineQuotes = [best];
      } else {
        lines.push(
          lang === "en" ? "Not available to book." : "Hiện không còn chỗ để đặt."
        );
        engineQuotes = quoteAvailability(buildQuery()!);
      }
    } else {
      lines.push(
        lang === "en"
          ? "To book, please share dates, guests, then name + phone."
          : "Để đặt, anh/chị cho em ngày, số khách, rồi tên + SĐT nhé."
      );
    }
  } else if (
    canQuote &&
    (intent.intent === "availability" ||
      intent.intent === "price" ||
      intent.intent === "unknown")
  ) {
    const query = buildQuery()!;
    engineQuotes = quoteAvailability(query);
    const available = engineQuotes.filter((q) => q.available);
    if (available.length === 0) {
      const sold = engineQuotes.filter((q) => q.reasonUnavailable === "sold_out");
      const over = engineQuotes.filter((q) => q.reasonUnavailable === "over_capacity");
      if (over.length && !sold.length) {
        const larger = anyLargerUnit(
          units,
          intent.adults ?? 1,
          (intent.childrenAges ?? []).length
        );
        lines.push(
          lang === "en"
            ? `Party exceeds capacity of preferred units.` +
                (larger ? ` Try ${larger.name}.` : " Handing off to owner.")
            : `Số khách vượt sức chứa hạng đã chọn.` +
                (larger ? ` Gợi ý ${larger.name}.` : " Em chuyển chủ nhé.")
        );
        if (!larger) handoff = true;
      } else {
        lines.push(
          lang === "en" ? "Sold out for those dates." : "Đã hết chỗ cho lịch đó."
        );
        const suggestions = sold.flatMap((s) => s.suggestedDates ?? []).slice(0, 3);
        if (suggestions.length) {
          lines.push(
            lang === "en"
              ? `Nearby open dates: ${suggestions.map((s) => `${s.checkIn}→${s.checkOut}`).join(", ")}`
              : `Gợi ý ngày gần còn trống: ${suggestions.map((s) => `${s.checkIn}→${s.checkOut}`).join(", ")}`
          );
        }
      }
    } else {
      for (const q of available.slice(0, 3)) {
        const b = q.breakdown!;
        const nightDetail = b.nights
          .map((n) => {
            const tag =
              n.dayType === "holiday"
                ? ` [DEMO FAKE holiday ${n.holidayLabel}]`
                : n.dayType === "weekend"
                  ? " (cuối tuần)"
                  : " (ngày thường)";
            return `${n.date}${tag}: ${formatVnd(n.nightTotalVnd)}`;
          })
          .join("; ");
        const childDetail =
          b.childSurcharges.length > 0
            ? " | Phụ thu trẻ (DEMO FAKE): " +
              b.childSurcharges
                .map((c) => `tuổi ${c.age} ${formatVnd(c.amountVnd)}`)
                .join(", ")
            : "";
        lines.push(
          `• ${q.unit.name}: còn ${q.remainingQuantity} — tổng ${formatVnd(b.totalVnd)}` +
            (tenant.type === "restaurant" && intent.slotStart
              ? ` (slot ${intent.slotStart})`
              : "") +
            `\n  Chi tiết: ${nightDetail}${childDetail}` +
            `\n  Cọc demo ${b.depositPercent}%: ${formatVnd(b.depositVnd)}`
        );
      }
      if (available.some((q) => q.breakdown?.containsDemoFakeRules)) {
        lines.push(
          "⚠️ Một số dòng giá dùng rule ngày lễ/Tết hoặc phụ thu trẻ em — ĐÂY LÀ DỮ LIỆU DEMO FAKE."
        );
      }
    }
  } else {
    lines.push(
      lang === "en"
        ? "Please tell me check-in/out dates (or a restaurant day + time) and party size."
        : "Anh/chị cho em xin ngày nhận/trả (hoặc ngày + giờ nếu đặt bàn) và số khách nhé."
    );
  }

  if (handoff) {
    await prisma.zaloMessage.create({
      data: {
        tenantId: tenant.id,
        title: "[Zalo mock] Lead / handoff",
        body: `Khách chat: ${args.message}\nIntent: ${intent.intent}`,
      },
    });
  }

  const depositInfo =
    bookingCreated && engineQuotes?.[0]?.breakdown
      ? {
          depositVnd: engineQuotes[0].breakdown.depositVnd,
          percent: engineQuotes[0].breakdown.depositPercent,
          bankName: tenant.bankName,
          account: tenant.bankAccountNumber,
          accountName: tenant.bankAccountName,
        }
      : undefined;

  let reply = phraseReplyFromEngine({
    intent,
    tenantName: tenant.name,
    lines,
    depositInfo,
    language: lang,
  });

  reply = validateReplyAgainstEngine({
    reply,
    quotes: engineQuotes,
    language: lang,
    tenantName: tenant.name,
  });

  const history = JSON.parse(session.messagesJson) as {
    role: string;
    content: string;
  }[];
  history.push({ role: "user", content: args.message });
  history.push({ role: "assistant", content: reply });

  await prisma.chatSession.update({
    where: { id: session.id },
    data: {
      messagesJson: JSON.stringify(history.slice(-40)),
      lastIntentJson: JSON.stringify(intent),
    },
  });

  return {
    sessionId: session.id,
    reply,
    intent,
    quotes: engineQuotes,
    booking: bookingCreated,
    meta: {
      provider: parsed.provider,
      latencyMs: parsed.latencyMs,
      promptTokens: parsed.promptTokens,
      completionTokens: parsed.completionTokens,
    },
    demoBank: {
      bankName: tenant.bankName,
      accountName: tenant.bankAccountName,
      accountNumber: tenant.bankAccountNumber,
      depositPercent: tenant.depositPercent,
      disclaimer: "Mock bank transfer — DEMO ONLY, no real payment.",
    },
  };

  function buildQuery() {
    if (!intent.checkIn) return null;
    return {
      tenantType: tenant.type as TenantType,
      units,
      occupancy,
      holidayRules,
      childRules,
      depositPercent: tenant.depositPercent,
      checkIn: intent.checkIn,
      checkOut: intent.checkOut ?? intent.checkIn,
      adults: intent.adults ?? 1,
      childrenAges: intent.childrenAges ?? [],
      unitPreference: intent.unitPreference,
      slotStart: intent.slotStart,
      today,
    };
  }
}

function mergePrior(intent: GuestIntent, prior?: Partial<GuestIntent>): GuestIntent {
  if (!prior) return intent;
  return {
    ...intent,
    checkIn: intent.checkIn ?? prior.checkIn,
    checkOut: intent.checkOut ?? prior.checkOut,
    nights: intent.nights ?? prior.nights,
    adults: intent.adults ?? prior.adults,
    childrenAges: intent.childrenAges?.length ? intent.childrenAges : prior.childrenAges,
    unitPreference: intent.unitPreference ?? prior.unitPreference,
    slotStart: intent.slotStart ?? prior.slotStart,
    guestName: intent.guestName ?? prior.guestName,
    guestPhone: intent.guestPhone ?? prior.guestPhone,
  };
}

function matchFaq(topic: string, f: FaqEntry): boolean {
  const t = topic.toLowerCase();
  if (/wifi|password|mật khẩu/.test(t) && /wifi/i.test(f.q + f.a)) return true;
  if (/đường|đường đi|chỉ đường|ninh hòa|cam ranh/.test(t) && /đường|đường đi/i.test(f.q))
    return true;
  if (/bãi tắm|bien|beach/.test(t) && /bãi|tắm|beach/i.test(f.q + f.a)) return true;
  if (/menu|thực đơn|món/.test(t) && /thực đơn|menu/i.test(f.q)) return true;
  if (/giờ mở|open/.test(t) && /giờ|mở/i.test(f.q)) return true;
  if (/bếp|kitchen/.test(t) && /bếp/i.test(f.q + f.a)) return true;
  if (/đậu xe|parking|xe/.test(t) && /đậu|xe|parking/i.test(f.q + f.a)) return true;
  if (/sức chứa|capacity/.test(t) && /sức chứa/i.test(f.q)) return true;
  return false;
}
