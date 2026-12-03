import type { GuestIntent, TenantType } from "@/lib/types";
import { parseGuestMessageMock } from "./mock-parser";
import { normalizeGuestIntent } from "./normalize-intent";

const DEFAULT_BASE = "https://api.minimax.io/v1";
const DEFAULT_MODEL = "MiniMax-M3.1-Flash";
const DEFAULT_MAX_TOKENS = 512;
const DEFAULT_TIMEOUT_MS = 30_000;

export interface LlmParseResult {
  intent: GuestIntent;
  provider: "mock" | "minimax";
  latencyMs: number;
  promptTokens?: number;
  completionTokens?: number;
  raw?: string;
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  retries = 4
): Promise<Response> {
  let lastErr: unknown;
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, init);
      if (res.status !== 429) return res;
      const backoff = Math.min(8000, 500 * 2 ** i) + Math.floor(Math.random() * 200);
      await sleep(backoff);
      lastErr = new Error(`HTTP 429 after attempt ${i + 1}`);
    } catch (e) {
      lastErr = e;
      if (i === retries - 1) break;
      const backoff = Math.min(8000, 500 * 2 ** i) + Math.floor(Math.random() * 200);
      await sleep(backoff);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("HTTP 429");
}

/**
 * LLM extracts slots / raw expressions only.
 * ISO check-in/out are filled by TypeScript resolveRelativeDates — never by the model.
 */
const SYSTEM_PROMPT = `You are an intent parser for a Vietnamese hospitality booking chatbot.
Return ONLY valid JSON matching this schema (no markdown):
{
  "intent": "greeting"|"availability"|"price"|"book"|"faq"|"bargain"|"handoff"|"provide_contact"|"unknown",
  "rawDateExpression": string|null,
  "nights": number|null,
  "adults": number|null,
  "childrenAges": number[],
  "unitPreference": string|null,
  "slotStart": "HH:mm"|null,
  "guestName": string|null,
  "guestPhone": string|null,
  "faqTopic": string|null,
  "language": "vi"|"en"
}
Rules:
- Do NOT convert relative dates to ISO. Put the guest's words in rawDateExpression
  (examples: "cuối tuần này", "mai", "ngày kia", "hôm nay", "tuần sau", "5/2/2027", "13/3 đến 15/3").
- Do NOT invent prices, availability, room counts, or ISO calendar dates.
- Extract only what the guest said. Prefer null over guessing.
- Vietnamese phone numbers look like 09xxxxxxxx or +84...`;

export async function parseGuestMessageMinimax(
  message: string,
  opts: {
    today: string;
    tenantType: TenantType;
    prior?: Partial<GuestIntent>;
    apiKey: string;
    baseUrl?: string;
    model?: string;
    maxTokens?: number;
    timeoutMs?: number;
  }
): Promise<LlmParseResult> {
  const started = Date.now();
  const baseUrl = opts.baseUrl ?? process.env.MINIMAX_BASE_URL ?? DEFAULT_BASE;
  const model = opts.model ?? process.env.MINIMAX_MODEL ?? DEFAULT_MODEL;
  const maxTokens =
    opts.maxTokens ??
    Number(process.env.MINIMAX_MAX_TOKENS ?? DEFAULT_MAX_TOKENS) ??
    DEFAULT_MAX_TOKENS;
  const timeoutMs =
    opts.timeoutMs ??
    Number(process.env.MINIMAX_TIMEOUT_MS ?? DEFAULT_TIMEOUT_MS) ??
    DEFAULT_TIMEOUT_MS;

  const userPayload = {
    today: opts.today,
    timezone: "Asia/Saigon",
    tenantType: opts.tenantType,
    prior: opts.prior ?? null,
    message,
    note: "A TypeScript resolver will map rawDateExpression to ISO dates. Leave checkIn/checkOut unset.",
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let res: Response;
  try {
    res = await fetchWithRetry(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${opts.apiKey}`,
        "Content-Type": "application/json",
      },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: maxTokens,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: JSON.stringify(userPayload) },
        ],
        response_format: { type: "json_object" },
      }),
    });
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`MiniMax error ${res.status}: ${body.slice(0, 400)}`);
  }

  const data = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };

  const raw = data.choices?.[0]?.message?.content ?? "{}";
  let parsed: Partial<GuestIntent> & { rawDateExpression?: string | null };
  try {
    parsed = JSON.parse(raw) as Partial<GuestIntent> & {
      rawDateExpression?: string | null;
    };
  } catch {
    const intent = parseGuestMessageMock(message, opts);
    return {
      intent,
      provider: "minimax",
      latencyMs: Date.now() - started,
      promptTokens: data.usage?.prompt_tokens,
      completionTokens: data.usage?.completion_tokens,
      raw,
    };
  }

  // Drop any ISO dates the model may still emit — resolver owns calendar math
  const draft: GuestIntent = {
    intent: parsed.intent ?? "unknown",
    checkIn: undefined,
    checkOut: undefined,
    nights: typeof parsed.nights === "number" ? parsed.nights : undefined,
    adults: parsed.adults ?? opts.prior?.adults,
    childrenAges: parsed.childrenAges ?? opts.prior?.childrenAges,
    unitPreference: parsed.unitPreference ?? opts.prior?.unitPreference,
    slotStart: parsed.slotStart ?? opts.prior?.slotStart,
    guestName: parsed.guestName ?? undefined,
    guestPhone: parsed.guestPhone ?? undefined,
    faqTopic: parsed.faqTopic ?? undefined,
    language: parsed.language === "en" ? "en" : "vi",
    rawRelativeDateMention:
      parsed.rawDateExpression ?? parsed.rawRelativeDateMention ?? undefined,
    needsDateConfirmation: false,
  };

  const intent = normalizeGuestIntent(message, draft, opts);

  return {
    intent,
    provider: "minimax",
    latencyMs: Date.now() - started,
    promptTokens: data.usage?.prompt_tokens,
    completionTokens: data.usage?.completion_tokens,
    raw,
  };
}

export async function parseGuestMessage(
  message: string,
  opts: {
    today: string;
    tenantType: TenantType;
    prior?: Partial<GuestIntent>;
    provider?: "mock" | "minimax";
  }
): Promise<LlmParseResult> {
  const provider =
    opts.provider ??
    (process.env.LLM_PROVIDER as "mock" | "minimax" | undefined) ??
    "mock";

  if (provider === "minimax") {
    const key = process.env.MINIMAX_API_KEY;
    if (!key) {
      throw new Error("MINIMAX_API_KEY is required when LLM_PROVIDER=minimax");
    }
    return parseGuestMessageMinimax(message, { ...opts, apiKey: key });
  }

  const started = Date.now();
  const intent = parseGuestMessageMock(message, opts);
  return {
    intent,
    provider: "mock",
    latencyMs: Date.now() - started,
    promptTokens: 0,
    completionTokens: 0,
  };
}
