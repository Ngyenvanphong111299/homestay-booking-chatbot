import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { ChatWidget } from "@/components/ChatWidget";

export const dynamic = "force-dynamic";

export default async function WidgetDemoPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const tenant = await prisma.tenant.findUnique({ where: { slug } });
  if (!tenant) notFound();

  return (
    <main className="min-h-screen bg-[#eef2f0]">
      <div className="border-b border-stone-200 bg-white px-4 py-3 text-sm">
        <Link href="/" className="underline">
          ← Demo site giả lập
        </Link>
        <span className="mx-2 text-stone-400">|</span>
        Widget nhúng cho <strong>{tenant.name}</strong>
      </div>
      <div className="mx-auto grid max-w-5xl gap-8 px-4 py-10 md:grid-cols-[1fr_360px]">
        <div>
          <h1 className="font-[family-name:var(--font-display)] text-4xl font-semibold text-stone-800">
            Website mẫu của cơ sở
          </h1>
          <p className="mt-3 max-w-prose text-stone-600">
            Trang này mô phỏng site của chủ — chatbot góc phải như widget nhúng. Landing sản phẩm
            gốc nói Messenger/Zalo OA; demo portfolio dùng widget web cho dễ show.
          </p>
          <div className="mt-8 h-48 rounded-2xl bg-gradient-to-br from-stone-200 to-stone-100" />
          <div className="mt-4 h-24 rounded-2xl bg-stone-100" />
        </div>
        <div className="md:sticky md:top-6">
          <ChatWidget
            slug={tenant.slug}
            tenantName={tenant.name}
            brandColor={tenant.brandColor}
            accentColor={tenant.accentColor}
            compact
          />
        </div>
      </div>
    </main>
  );
}
