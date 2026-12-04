import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { ChatWidget } from "@/components/ChatWidget";

export const dynamic = "force-dynamic";

export default async function TenantChatPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const tenant = await prisma.tenant.findUnique({ where: { slug } });
  if (!tenant) notFound();

  return (
    <main
      className="min-h-screen px-4 py-8"
      style={{
        background: `linear-gradient(160deg, ${tenant.brandColor}22, #f4f7f5 40%, ${tenant.accentColor}18)`,
      }}
    >
      <div className="mx-auto max-w-2xl">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs uppercase tracking-[0.25em] text-stone-500">
              /t/{tenant.slug}
            </p>
            <h1
              className="font-[family-name:var(--font-display)] text-3xl font-semibold"
              style={{ color: tenant.brandColor }}
            >
              {tenant.name}
            </h1>
          </div>
          <div className="flex gap-3 text-sm">
            <Link href={`/admin/${slug}`} className="underline">
              Admin
            </Link>
            <Link href="/" className="underline">
              Trang chủ
            </Link>
          </div>
        </div>
        <p className="mb-4 text-sm text-amber-900 bg-amber-50 rounded-lg px-3 py-2">
          Dữ liệu giả · Không thanh toán thật · Giá chỉ từ engine tất định
        </p>
        <ChatWidget
          slug={tenant.slug}
          tenantName={tenant.name}
          brandColor={tenant.brandColor}
          accentColor={tenant.accentColor}
        />
      </div>
    </main>
  );
}
