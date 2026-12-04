import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { expireStaleHolds } from "@/lib/bookings/hold";
import { eachNight } from "@/lib/engine/dates";

export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ slug: string }> }
) {
  const { slug } = await ctx.params;
  await expireStaleHolds();

  const tenant = await prisma.tenant.findUnique({
    where: { slug },
    include: {
      inventoryUnits: { orderBy: { sortOrder: "asc" } },
      bookingRequests: {
        orderBy: { createdAt: "desc" },
        take: 50,
        include: { inventoryUnit: true },
      },
      zaloMessages: { orderBy: { createdAt: "desc" }, take: 50 },
    },
  });
  if (!tenant) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const unitIds = tenant.inventoryUnits.map((u) => u.id);
  const blocks = await prisma.calendarBlock.findMany({
    where: { inventoryUnitId: { in: unitIds } },
    orderBy: { date: "asc" },
  });

  // Build 30-day inventory grid from today Saigon-ish — use a fixed window around seeded data + now
  const start = "2027-03-01";
  const days = eachNight(start, "2027-04-01");
  const calendar = tenant.inventoryUnits.map((unit) => ({
    unitId: unit.id,
    code: unit.code,
    name: unit.name,
    quantity: unit.quantity,
    days: days.map((date) => {
      const used = blocks
        .filter((b) => b.inventoryUnitId === unit.id && b.date === date)
        .reduce((s, b) => s + b.quantity, 0);
      return {
        date,
        used,
        remaining: Math.max(0, unit.quantity - used),
      };
    }),
  }));

  return NextResponse.json({
    tenant: {
      slug: tenant.slug,
      name: tenant.name,
      type: tenant.type,
      brandColor: tenant.brandColor,
      accentColor: tenant.accentColor,
      depositPercent: tenant.depositPercent,
      bankName: tenant.bankName,
      bankAccountName: tenant.bankAccountName,
      bankAccountNumber: tenant.bankAccountNumber,
      holidayRules: JSON.parse(tenant.holidayRulesJson),
      childRules: JSON.parse(tenant.childRulesJson),
    },
    bookings: tenant.bookingRequests,
    zaloMessages: tenant.zaloMessages,
    calendar,
    disclaimer:
      "DEMO DATA — fictional tenant. Holiday/child rules are FAKE fixtures. Zalo inbox is simulated.",
  });
}
