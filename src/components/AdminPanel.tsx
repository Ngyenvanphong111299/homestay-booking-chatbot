"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

type AdminData = {
  tenant: {
    slug: string;
    name: string;
    type: string;
    brandColor: string;
    accentColor: string;
    depositPercent: number;
    bankName: string;
    bankAccountName: string;
    bankAccountNumber: string;
    holidayRules: unknown[];
    childRules: unknown[];
  };
  bookings: {
    id: string;
    status: string;
    guestName: string | null;
    guestPhone: string | null;
    checkIn: string;
    checkOut: string;
    totalVnd: number;
    depositVnd: number;
    holdExpiresAt: string | null;
    inventoryUnit: { name: string };
    slotStart: string | null;
  }[];
  zaloMessages: {
    id: string;
    title: string;
    body: string;
    read: boolean;
    createdAt: string;
  }[];
  calendar: {
    unitId: string;
    name: string;
    quantity: number;
    days: { date: string; used: number; remaining: number }[];
  }[];
  disclaimer: string;
};

export function AdminPanel({ slug }: { slug: string }) {
  const [data, setData] = useState<AdminData | null>(null);
  const [tab, setTab] = useState<"requests" | "calendar" | "zalo" | "rules">("requests");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/${slug}`);
    if (!res.ok) {
      setError("Không tải được admin");
      return;
    }
    setData(await res.json());
  }, [slug]);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 15_000);
    return () => clearInterval(t);
  }, [load]);

  async function decide(id: string, decision: "confirmed" | "rejected") {
    setBusy(id + decision);
    await fetch(`/api/admin/${slug}/bookings/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision }),
    });
    await load();
    setBusy(null);
  }

  if (error) return <p className="p-8 text-red-700">{error}</p>;
  if (!data) return <p className="p-8 text-stone-500">Đang tải admin…</p>;

  const { tenant } = data;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.25em] text-stone-500">Owner admin</p>
          <h1
            className="font-[family-name:var(--font-display)] text-3xl font-semibold"
            style={{ color: tenant.brandColor }}
          >
            {tenant.name}
          </h1>
          <p className="mt-1 text-sm text-amber-800 bg-amber-50 inline-block px-2 py-1 rounded">
            {data.disclaimer}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <Link className="underline" href={`/t/${slug}`}>
            Mở chat khách
          </Link>
          <Link className="underline" href={`/widget/${slug}`}>
            Widget embed
          </Link>
          <Link className="underline" href="/">
            Đổi tenant
          </Link>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        {(
          [
            ["requests", "Yêu cầu đặt"],
            ["calendar", "Lịch / kho"],
            ["zalo", "Zalo mock inbox"],
            ["rules", "Rule demo"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`rounded-lg px-3 py-1.5 text-sm ${
              tab === k ? "text-white" : "bg-stone-100 text-stone-700"
            }`}
            style={tab === k ? { backgroundColor: tenant.brandColor } : undefined}
          >
            {label}
            {k === "zalo" ? ` (${data.zaloMessages.length})` : ""}
          </button>
        ))}
      </div>

      {tab === "requests" && (
        <div className="space-y-3">
          {data.bookings.length === 0 && (
            <p className="text-stone-500">Chưa có yêu cầu. Chat với tư cách khách để tạo hold.</p>
          )}
          {data.bookings.map((b) => (
            <div
              key={b.id}
              className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-medium">
                    {b.guestName ?? "(chưa tên)"} · {b.guestPhone ?? "—"}
                  </p>
                  <p className="text-sm text-stone-600">
                    {b.inventoryUnit.name} · {b.checkIn}
                    {b.slotStart ? ` ${b.slotStart}` : ` → ${b.checkOut}`}
                  </p>
                  <p className="text-sm">
                    Tổng {b.totalVnd.toLocaleString("vi-VN")}đ · Cọc demo{" "}
                    {b.depositVnd.toLocaleString("vi-VN")}đ
                  </p>
                  <p className="mt-1 text-xs uppercase tracking-wide">
                    Trạng thái: <strong>{b.status}</strong>
                    {b.holdExpiresAt
                      ? ` · hold đến ${new Date(b.holdExpiresAt).toLocaleString("vi-VN")}`
                      : ""}
                  </p>
                </div>
                {(b.status === "held" || b.status === "pending") && (
                  <div className="flex gap-2">
                    <button
                      disabled={!!busy}
                      onClick={() => void decide(b.id, "confirmed")}
                      className="rounded-lg bg-emerald-700 px-3 py-1.5 text-sm text-white"
                    >
                      Duyệt
                    </button>
                    <button
                      disabled={!!busy}
                      onClick={() => void decide(b.id, "rejected")}
                      className="rounded-lg bg-stone-700 px-3 py-1.5 text-sm text-white"
                    >
                      Từ chối
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === "calendar" && (
        <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white">
          <table className="min-w-full text-xs">
            <thead>
              <tr className="bg-stone-50 text-left">
                <th className="sticky left-0 bg-stone-50 p-2">Hạng</th>
                {data.calendar[0]?.days.map((d) => (
                  <th key={d.date} className="p-1 font-normal">
                    {d.date.slice(5)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.calendar.map((row) => (
                <tr key={row.unitId} className="border-t">
                  <td className="sticky left-0 bg-white p-2 font-medium">
                    {row.name}
                    <div className="text-[10px] text-stone-500">×{row.quantity}</div>
                  </td>
                  {row.days.map((d) => (
                    <td
                      key={d.date}
                      className="p-1 text-center"
                      title={`${d.date}: còn ${d.remaining}`}
                      style={{
                        background:
                          d.remaining === 0
                            ? "#fecaca"
                            : d.used > 0
                              ? "#fef3c7"
                              : "#d1fae5",
                      }}
                    >
                      {d.remaining}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="p-2 text-[11px] text-stone-500">
            Xanh = trống, vàng = một phần, đỏ = hết. Số = còn lại.
          </p>
        </div>
      )}

      {tab === "zalo" && (
        <div className="space-y-3">
          <p className="text-sm text-stone-600">
            Hộp thư <strong>Zalo mock</strong> — mô phỏng tin chủ sẽ nhận trên Zalo cá nhân. Không
            gửi Zalo thật.
          </p>
          {data.zaloMessages.map((m) => (
            <article
              key={m.id}
              className="rounded-xl border border-[#0068FF]/20 bg-gradient-to-br from-[#e8f1ff] to-white p-4"
            >
              <header className="mb-1 flex justify-between gap-2 text-sm">
                <strong>{m.title}</strong>
                <time className="text-xs text-stone-500">
                  {new Date(m.createdAt).toLocaleString("vi-VN")}
                </time>
              </header>
              <pre className="whitespace-pre-wrap font-sans text-sm text-stone-800">
                {m.body}
              </pre>
            </article>
          ))}
        </div>
      )}

      {tab === "rules" && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
            <h3 className="font-semibold">Holiday / Tết — DEMO FAKE</h3>
            <pre className="mt-2 overflow-auto text-xs">
              {JSON.stringify(tenant.holidayRules, null, 2)}
            </pre>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
            <h3 className="font-semibold">Child surcharge — DEMO FAKE</h3>
            <pre className="mt-2 overflow-auto text-xs">
              {JSON.stringify(tenant.childRules, null, 2)}
            </pre>
          </div>
          <div className="rounded-xl border border-stone-200 bg-white p-4 md:col-span-2">
            <h3 className="font-semibold">Chuyển khoản cọc demo</h3>
            <p className="text-sm">
              {tenant.bankName} · {tenant.bankAccountNumber} · {tenant.bankAccountName} ·{" "}
              {tenant.depositPercent}% — <em>không phải thanh toán thật</em>
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
