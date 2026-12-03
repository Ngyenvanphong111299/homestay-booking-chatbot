"use client";

import { useState, useRef, useEffect, FormEvent } from "react";

type Msg = { role: "user" | "assistant"; content: string };

export function ChatWidget(props: {
  slug: string;
  tenantName: string;
  brandColor: string;
  accentColor: string;
  compact?: boolean;
}) {
  const [messages, setMessages] = useState<Msg[]>([
    {
      role: "assistant",
      content: `Xin chào! Em là trợ lý demo của ${props.tenantName}. Anh/chị hỏi phòng/bàn trống và giá nhé — mọi số liệu đến từ engine tất định (không bịa giá).`,
    },
  ]);
  const [input, setInput] = useState("");
  const [sessionId, setSessionId] = useState<string | undefined>();
  const [loading, setLoading] = useState(false);
  const [demoBank, setDemoBank] = useState<{
    bankName: string;
    accountName: string;
    accountNumber: string;
    depositPercent: number;
    disclaimer: string;
  } | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || loading) return;
    setInput("");
    setMessages((m) => [...m, { role: "user", content: text }]);
    setLoading(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug: props.slug,
          message: text,
          sessionId,
        }),
      });
      const data = await res.json();
      if (data.sessionId) setSessionId(data.sessionId);
      if (data.demoBank) setDemoBank(data.demoBank);
      setMessages((m) => [
        ...m,
        {
          role: "assistant",
          content: data.reply ?? data.error ?? "Lỗi hệ thống demo.",
        },
      ]);
    } catch {
      setMessages((m) => [
        ...m,
        { role: "assistant", content: "Không gửi được tin nhắn (demo)." },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className={`flex flex-col overflow-hidden rounded-2xl border border-black/10 bg-white/90 shadow-xl backdrop-blur ${
        props.compact ? "h-[520px]" : "h-[70vh] min-h-[480px]"
      }`}
      style={{ ["--brand" as string]: props.brandColor, ["--accent" as string]: props.accentColor }}
    >
      <header
        className="flex items-center justify-between px-4 py-3 text-white"
        style={{ background: `linear-gradient(120deg, ${props.brandColor}, ${props.accentColor})` }}
      >
        <div>
          <p className="text-xs uppercase tracking-[0.2em] opacity-80">Chat demo</p>
          <h2 className="font-[family-name:var(--font-display)] text-lg font-semibold">
            {props.tenantName}
          </h2>
        </div>
        <span className="rounded-md bg-black/20 px-2 py-1 text-[11px]">
          Dữ liệu giả
        </span>
      </header>

      <div className="flex-1 space-y-3 overflow-y-auto bg-[radial-gradient(circle_at_top_left,#f8f4ef,transparent_45%),linear-gradient(180deg,#fafafa,#f3f6f4)] px-4 py-4">
        {messages.map((m, i) => (
          <div
            key={i}
            className={`flex ${m.role === "user" ? "justify-end" : "justify-start"} animate-fade-up`}
          >
            <div
              className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                m.role === "user"
                  ? "rounded-br-md text-white"
                  : "rounded-bl-md border border-black/5 bg-white text-stone-800"
              }`}
              style={
                m.role === "user"
                  ? { backgroundColor: props.brandColor }
                  : undefined
              }
            >
              {m.content}
            </div>
          </div>
        ))}
        {loading && (
          <div className="text-xs text-stone-500 animate-pulse">Đang soạn trả lời…</div>
        )}
        <div ref={bottomRef} />
      </div>

      {demoBank && (
        <div className="border-t border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-950">
          <strong>Chuyển khoản demo (không thật):</strong> {demoBank.bankName} —{" "}
          {demoBank.accountNumber} ({demoBank.accountName}). Cọc{" "}
          {demoBank.depositPercent}%. {demoBank.disclaimer}
        </div>
      )}

      <form onSubmit={onSubmit} className="flex gap-2 border-t border-black/10 bg-white p-3">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ví dụ: Còn phòng đôi 12/5–14/5 cho 2 người?"
          className="flex-1 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-sm outline-none ring-offset-2 focus:ring-2"
          style={{ ["--tw-ring-color" as string]: props.accentColor }}
        />
        <button
          type="submit"
          disabled={loading}
          className="rounded-xl px-4 py-2 text-sm font-medium text-white transition hover:opacity-90 disabled:opacity-50"
          style={{ backgroundColor: props.brandColor }}
        >
          Gửi
        </button>
      </form>
    </div>
  );
}
