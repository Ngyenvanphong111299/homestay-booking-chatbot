import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { expireStaleHolds } from "@/lib/bookings/hold";

export async function GET() {
  await expireStaleHolds();
  const tenants = await prisma.tenant.findMany({
    orderBy: { name: "asc" },
    select: {
      slug: true,
      name: true,
      type: true,
      tagline: true,
      description: true,
      brandColor: true,
      accentColor: true,
      depositPercent: true,
    },
  });
  return NextResponse.json({
    tenants,
    disclaimer:
      "All tenants are FICTIONAL demo data — not real businesses.",
  });
}
