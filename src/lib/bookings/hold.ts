import { prisma } from "@/lib/db";
import { eachNight } from "@/lib/engine/dates";
import type { PriceBreakdown, TenantType } from "@/lib/types";

export const HOLD_MINUTES = Number(process.env.HOLD_MINUTES ?? 15);

/**
 * Expire held bookings past holdExpiresAt and release calendar blocks.
 * Safe to call on every admin/chat request (idempotent).
 */
export async function expireStaleHolds(now: Date = new Date()): Promise<number> {
  const stale = await prisma.bookingRequest.findMany({
    where: {
      status: "held",
      holdExpiresAt: { lte: now },
    },
  });

  for (const b of stale) {
    await prisma.$transaction([
      prisma.calendarBlock.deleteMany({ where: { bookingRequestId: b.id } }),
      prisma.bookingRequest.update({
        where: { id: b.id },
        data: { status: "expired", decidedAt: now },
      }),
      prisma.zaloMessage.create({
        data: {
          tenantId: b.tenantId,
          bookingRequestId: b.id,
          title: "[Zalo mock] Hold hết hạn",
          body: `Yêu cầu ${b.id} đã hết hạn giữ chỗ sau ${HOLD_MINUTES} phút — phòng/bàn được trả về kho trống.`,
        },
      }),
    ]);
  }
  return stale.length;
}

export async function createHeldBooking(args: {
  tenantId: string;
  tenantType: TenantType;
  inventoryUnitId: string;
  unitQuantity: number;
  checkIn: string;
  checkOut: string;
  adults: number;
  childrenAges: number[];
  slotStart?: string;
  unitPreference?: string;
  guestName: string;
  guestPhone: string;
  breakdown: PriceBreakdown;
  tenantName: string;
  tenantSlug: string;
  unitName: string;
}): Promise<{ ok: true; bookingId: string; holdExpiresAt: Date } | { ok: false; error: string }> {
  await expireStaleHolds();

  const dates =
    args.tenantType === "restaurant"
      ? [args.checkIn]
      : eachNight(args.checkIn, args.checkOut);

  // Re-check availability under a transaction
  const existing = await prisma.calendarBlock.groupBy({
    by: ["date"],
    where: {
      inventoryUnitId: args.inventoryUnitId,
      date: { in: dates },
    },
    _sum: { quantity: true },
  });
  const usedMap = new Map(existing.map((e) => [e.date, e._sum.quantity ?? 0]));
  for (const d of dates) {
    if ((usedMap.get(d) ?? 0) >= args.unitQuantity) {
      return { ok: false, error: "sold_out" };
    }
  }

  const holdExpiresAt = new Date(Date.now() + HOLD_MINUTES * 60_000);
  const nights =
    args.tenantType === "restaurant" ? 0 : dates.length;

  const booking = await prisma.$transaction(async (tx) => {
    const created = await tx.bookingRequest.create({
      data: {
        tenantId: args.tenantId,
        inventoryUnitId: args.inventoryUnitId,
        status: "held",
        guestName: args.guestName,
        guestPhone: args.guestPhone,
        checkIn: args.checkIn,
        checkOut: args.checkOut,
        nights,
        adults: args.adults,
        childrenCount: args.childrenAges.length,
        childrenAgesJson: JSON.stringify(args.childrenAges),
        partySize: args.adults + args.childrenAges.length,
        slotStart: args.slotStart,
        unitPreference: args.unitPreference,
        priceBreakdownJson: JSON.stringify(args.breakdown),
        totalVnd: args.breakdown.totalVnd,
        depositVnd: args.breakdown.depositVnd,
        holdExpiresAt,
      },
    });

    await tx.calendarBlock.createMany({
      data: dates.map((date) => ({
        inventoryUnitId: args.inventoryUnitId,
        date,
        quantity: 1,
        reason: "hold",
        bookingRequestId: created.id,
      })),
    });

    const zaloBody = [
      `🔔 [ZALO MOCK — không gửi Zalo thật]`,
      `Cơ sở: ${args.tenantName}`,
      `Khách: ${args.guestName} — ${args.guestPhone}`,
      `Hạng: ${args.unitName}`,
      `Ngày: ${args.checkIn}` +
        (args.tenantType === "restaurant"
          ? ` lúc ${args.slotStart ?? "?"} `
          : ` → ${args.checkOut} (${nights} đêm)`),
      `Tổng: ${args.breakdown.totalVnd.toLocaleString("vi-VN")}đ`,
      `Cọc demo ${args.breakdown.depositPercent}%: ${args.breakdown.depositVnd.toLocaleString("vi-VN")}đ`,
      `Hold hết hạn: ${holdExpiresAt.toISOString()} (${HOLD_MINUTES} phút)`,
      `Duyệt trong admin: /admin/${args.tenantSlug}`,
    ].join("\n");

    await tx.zaloMessage.create({
      data: {
        tenantId: args.tenantId,
        bookingRequestId: created.id,
        title: `[Zalo mock] Yêu cầu đặt mới — ${args.guestName}`,
        body: zaloBody,
      },
    });

    return created;
  });

  return { ok: true, bookingId: booking.id, holdExpiresAt };
}

export async function decideBooking(
  bookingId: string,
  decision: "confirmed" | "rejected",
  ownerNote?: string
): Promise<{ ok: boolean; error?: string }> {
  await expireStaleHolds();
  const booking = await prisma.bookingRequest.findUnique({ where: { id: bookingId } });
  if (!booking) return { ok: false, error: "not_found" };
  if (booking.status !== "held" && booking.status !== "pending") {
    return { ok: false, error: `invalid_status:${booking.status}` };
  }

  if (decision === "rejected") {
    await prisma.$transaction([
      prisma.calendarBlock.deleteMany({ where: { bookingRequestId: bookingId } }),
      prisma.bookingRequest.update({
        where: { id: bookingId },
        data: {
          status: "rejected",
          decidedAt: new Date(),
          ownerNote: ownerNote ?? null,
        },
      }),
      prisma.zaloMessage.create({
        data: {
          tenantId: booking.tenantId,
          bookingRequestId: bookingId,
          title: "[Zalo mock] Đã từ chối yêu cầu",
          body: `Chủ đã từ chối đơn ${bookingId}. Hold đã nhả.`,
        },
      }),
    ]);
    return { ok: true };
  }

  // confirm: convert hold blocks to confirmed
  await prisma.$transaction([
    prisma.calendarBlock.updateMany({
      where: { bookingRequestId: bookingId },
      data: { reason: "confirmed" },
    }),
    prisma.bookingRequest.update({
      where: { id: bookingId },
      data: {
        status: "confirmed",
        decidedAt: new Date(),
        ownerNote: ownerNote ?? null,
        holdExpiresAt: null,
      },
    }),
    prisma.zaloMessage.create({
      data: {
        tenantId: booking.tenantId,
        bookingRequestId: bookingId,
        title: "[Zalo mock] Đã xác nhận đặt chỗ",
        body: `Chủ đã XÁC NHẬN đơn ${bookingId}. Lịch đánh dấu bận. (Demo — không khóa OTA thật.)`,
      },
    }),
  ]);
  return { ok: true };
}
