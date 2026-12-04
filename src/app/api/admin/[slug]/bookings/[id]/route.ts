import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { decideBooking } from "@/lib/bookings/hold";

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ slug: string; id: string }> }
) {
  const { slug, id } = await ctx.params;
  const tenant = await prisma.tenant.findUnique({ where: { slug } });
  if (!tenant) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const body = (await req.json()) as {
    decision?: "confirmed" | "rejected";
    ownerNote?: string;
  };
  if (body.decision !== "confirmed" && body.decision !== "rejected") {
    return NextResponse.json({ error: "invalid_decision" }, { status: 400 });
  }

  const booking = await prisma.bookingRequest.findFirst({
    where: { id, tenantId: tenant.id },
  });
  if (!booking) {
    return NextResponse.json({ error: "booking_not_found" }, { status: 404 });
  }

  const result = await decideBooking(id, body.decision, body.ownerNote);
  if (!result.ok) {
    return NextResponse.json(result, { status: 409 });
  }
  return NextResponse.json({ ok: true, status: body.decision });
}
