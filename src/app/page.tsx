import Link from "next/link";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const tenants = await prisma.tenant.findMany({ orderBy: { name: "asc" } });

  return (
    <main className="relative min-h-screen overflow-hidden">
      <div
        className="pointer-events-none absolute inset-0 -z-10"
        style={{
          background:
            "radial-gradient(ellipse 80% 60% at 20% 10%, #b8d4ce 0%, transparent 55%), radial-gradient(ellipse 70% 50% at 90% 20%, #e8dcc8 0%, transparent 50%), linear-gradient(165deg, #0f4c5c 0%, #1a6b7a 35%, #f4f7f5 35.1%)",
        }}
      />
      <div className="mx-auto flex min-h-[100svh] max-w-5xl flex-col px-4 pb-16 pt-10 md:pt-16">
        <header className="animate-fade-up text-white md:max-w-xl">
          <p className="text-xs font-medium uppercase tracking-[0.35em] text-white/70">
            Portfolio demo
          </p>
          <h1 className="mt-3 font-[family-name:var(--font-display)] text-4xl font-semibold leading-tight md:text-6xl">
            AI Booking
            <span className="block text-[#f0e6d4]">Chatbot</span>
          </h1>
          <p className="mt-4 max-w-md text-base text-white/85 md:text-lg">
            Một chatbot riêng cho từng cơ sở Việt Nam — phòng trống, giá tất định, giữ chỗ 15 phút,
            chủ duyệt. Không bịa giá.
          </p>
          <p className="mt-3 inline-block rounded-md bg-amber-100/95 px-2 py-1 text-xs text-amber-950">
            Ba tenant dưới đây là dữ liệu giả (FICTIONAL). Rule Tết / phụ thu trẻ em là fixture demo.
          </p>
        </header>

        <section className="mt-12 grid flex-1 gap-5 md:mt-16 md:grid-cols-3">
          {tenants.map((t, i) => (
            <article
              key={t.id}
              className="animate-fade-up flex flex-col rounded-2xl border border-white/40 bg-white/90 p-5 shadow-lg backdrop-blur"
              style={{ animationDelay: `${0.1 * (i + 1)}s` }}
            >
              <div
                className="mb-4 h-2 w-16 rounded-full animate-drift"
                style={{ backgroundColor: t.accentColor }}
              />
              <p className="text-[11px] uppercase tracking-[0.2em] text-stone-500">
                {t.type}
              </p>
              <h2
                className="mt-1 font-[family-name:var(--font-display)] text-2xl font-semibold"
                style={{ color: t.brandColor }}
              >
                {t.name}
              </h2>
              <p className="mt-2 flex-1 text-sm text-stone-600">{t.tagline}</p>
              <div className="mt-5 flex flex-col gap-2 text-sm">
                <Link
                  href={`/t/${t.slug}`}
                  className="rounded-xl px-3 py-2 text-center font-medium text-white"
                  style={{ backgroundColor: t.brandColor }}
                >
                  Chat khách
                </Link>
                <Link
                  href={`/admin/${t.slug}`}
                  className="rounded-xl border border-stone-200 px-3 py-2 text-center"
                >
                  Admin chủ
                </Link>
                <Link
                  href={`/widget/${t.slug}`}
                  className="text-center text-xs text-stone-500 underline"
                >
                  Widget nhúng
                </Link>
              </div>
            </article>
          ))}
        </section>

        {tenants.length === 0 && (
          <p className="mt-10 rounded-xl bg-white p-6 text-stone-700">
            Chưa có tenant — chạy <code className="rounded bg-stone-100 px-1">npm run db:seed</code>.
          </p>
        )}

        <footer className="mt-12 text-center text-xs text-stone-500">
          Engine giá/phòng trống thuần TypeScript · LLM chỉ parse intent · Hold 15 phút · Zalo mock
        </footer>
      </div>
    </main>
  );
}
