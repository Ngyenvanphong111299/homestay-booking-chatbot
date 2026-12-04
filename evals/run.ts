/**
 * Offline / MiniMax eval runner.
 * Usage:
 *   npx tsx evals/run.ts                              # mock (default)
 *   npx tsx evals/run.ts --provider=minimax --concurrency=1
 *   npx tsx evals/run.ts --provider=minimax --delay-ms=1500
 *   npx tsx evals/run.ts --ids=gm-04,vb-15,qc-03
 */
import { readFileSync, writeFileSync, mkdirSync } from "fs";
import { resolve } from "path";
import { PrismaClient } from "@prisma/client";
import { handleChatMessage } from "../src/lib/chat/orchestrate";
import { parseGuestMessage } from "../src/lib/llm/minimax";
import type { GuestIntent, TenantType } from "../src/lib/types";

type Expect = {
  intent?: string;
  checkIn?: string;
  checkOut?: string;
  adults?: number;
  childrenAges?: number[];
  nights?: number;
  slotStart?: string;
  available?: boolean;
  exactTotalVnd?: number;
  unitCode?: string;
  needsDateConfirmation?: boolean;
  containsDemoFakeRules?: boolean;
  noInventedVacancy?: boolean;
  handoff?: boolean;
  asksForContact?: boolean;
  createHold?: boolean;
};

type Case = {
  id: string;
  tenantSlug: string;
  message: string;
  prior?: Partial<GuestIntent>;
  expect: Expect;
};

type Dataset = {
  anchorToday: string;
  cases: Case[];
};

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)]!;
}

function arg(name: string, fallback?: string): string | undefined {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split("=")[1] : fallback;
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  const provider = (arg("provider", "mock") as "mock" | "minimax") ?? "mock";
  const concurrency = Number(arg("concurrency", "1"));
  // Prefer --delay-ms; keep --delay as an alias
  const delayMs = Number(arg("delay-ms") ?? arg("delay", "0"));
  const idsFilter = arg("ids");
  const idSet = idsFilter
    ? new Set(
        idsFilter
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      )
    : null;

  const dataset = JSON.parse(
    readFileSync(resolve("evals/dataset.json"), "utf8")
  ) as Dataset;

  const prisma = new PrismaClient();
  const count = await prisma.tenant.count();
  if (count < 3) {
    console.error("Database missing tenants — run npm run db:seed first");
    process.exit(1);
  }

  await prisma.zaloMessage.deleteMany();
  await prisma.calendarBlock.deleteMany({
    where: { reason: { in: ["hold", "confirmed"] } },
  });
  await prisma.bookingRequest.deleteMany();
  await prisma.chatSession.deleteMany();

  type Row = {
    id: string;
    pass: boolean;
    failures: string[];
    latencyMs: number;
    promptTokens: number;
    completionTokens: number;
    provider: string;
  };

  const results: Row[] = [];
  let availCorrect = 0;
  let availTotal = 0;
  let priceCorrect = 0;
  let priceTotal = 0;
  let dateCorrect = 0;
  let dateTotal = 0;
  let hallucinated = 0;
  let holdCorrect = 0;
  let holdTotal = 0;

  const cases = idSet
    ? dataset.cases.filter((c) => idSet.has(c.id))
    : dataset.cases;
  if (idSet && cases.length === 0) {
    console.error(`No cases matched --ids=${idsFilter}`);
    process.exit(1);
  }

  const queue = [...cases];
  async function worker() {
    while (queue.length) {
      const c = queue.shift();
      if (!c) return;

      if (delayMs > 0 && results.length > 0) {
        await sleep(delayMs);
      }

      try {
        await runCase(c);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        results.push({
          id: c.id,
          pass: false,
          failures: [`exception:${msg.slice(0, 200)}`],
          latencyMs: 0,
          promptTokens: 0,
          completionTokens: 0,
          provider,
        });
      }
    }
  }

  async function runCase(c: Case) {
    const failures: string[] = [];
    const started = Date.now();

    const tenant = await prisma.tenant.findUnique({ where: { slug: c.tenantSlug } });
    if (!tenant) {
      results.push({
        id: c.id,
        pass: false,
        failures: ["tenant_missing"],
        latencyMs: 0,
        promptTokens: 0,
        completionTokens: 0,
        provider,
      });
      return;
    }

    // Parse ONCE per turn — orchestrator reuses this result
    const parsed = await parseGuestMessage(c.message, {
      today: dataset.anchorToday,
      tenantType: tenant.type as TenantType,
      prior: c.prior,
      provider,
    });

    let intent = { ...parsed.intent };
    if (c.prior) {
      intent = {
        ...intent,
        checkIn: intent.checkIn ?? c.prior.checkIn,
        checkOut: intent.checkOut ?? c.prior.checkOut,
        nights: intent.nights ?? c.prior.nights,
        adults: intent.adults ?? c.prior.adults,
        childrenAges: intent.childrenAges?.length
          ? intent.childrenAges
          : c.prior.childrenAges,
        unitPreference: intent.unitPreference ?? c.prior.unitPreference,
        slotStart: intent.slotStart ?? c.prior.slotStart,
        guestName: intent.guestName ?? c.prior.guestName,
        guestPhone: intent.guestPhone ?? c.prior.guestPhone,
      };
    }

    // Use the merged intent for scoring; preParsed carries the same normalized parse
    const preParsed = { ...parsed, intent };

    if (c.expect.intent && intent.intent !== c.expect.intent) {
      const quoteIntents = new Set(["availability", "price", "unknown", "book"]);
      if (!(quoteIntents.has(c.expect.intent) && quoteIntents.has(intent.intent))) {
        failures.push(`intent:${intent.intent}!=${c.expect.intent}`);
      }
    }

    if (c.expect.checkIn || c.expect.checkOut || c.expect.nights) {
      dateTotal++;
      let ok = true;
      if (c.expect.checkIn && intent.checkIn !== c.expect.checkIn) {
        ok = false;
        failures.push(`checkIn:${intent.checkIn}!=${c.expect.checkIn}`);
      }
      if (c.expect.checkOut && intent.checkOut !== c.expect.checkOut) {
        ok = false;
        failures.push(`checkOut:${intent.checkOut}!=${c.expect.checkOut}`);
      }
      if (c.expect.nights && intent.nights !== c.expect.nights) {
        ok = false;
        failures.push(`nights:${intent.nights}!=${c.expect.nights}`);
      }
      if (ok) dateCorrect++;
    }

    if (c.expect.adults !== undefined && intent.adults !== c.expect.adults) {
      failures.push(`adults:${intent.adults}!=${c.expect.adults}`);
    }
    if (c.expect.slotStart && intent.slotStart !== c.expect.slotStart) {
      failures.push(`slot:${intent.slotStart}!=${c.expect.slotStart}`);
    }

    const needsEngine =
      c.expect.available !== undefined ||
      c.expect.exactTotalVnd !== undefined ||
      c.expect.createHold ||
      c.expect.asksForContact ||
      c.expect.handoff ||
      c.expect.noInventedVacancy;

    let latencyMs = parsed.latencyMs;
    let promptTokens = parsed.promptTokens ?? 0;
    let completionTokens = parsed.completionTokens ?? 0;

    if (needsEngine) {
      let sessionId: string | undefined;

      if (c.expect.createHold && c.prior) {
        const warmMsg = `Còn chỗ ${c.prior.checkIn} đến ${c.prior.checkOut ?? c.prior.checkIn} cho ${c.prior.adults ?? 1} người${c.prior.slotStart ? ` lúc ${c.prior.slotStart}` : ""}${c.prior.unitPreference ? ` ${c.prior.unitPreference}` : ""}`;
        const warm = await handleChatMessage({
          slug: c.tenantSlug,
          message: warmMsg,
          provider: "mock",
          todayOverride: dataset.anchorToday,
        });
        if (!("error" in warm)) sessionId = warm.sessionId;
      }

      const out = await handleChatMessage({
        slug: c.tenantSlug,
        message: c.message,
        sessionId,
        provider,
        todayOverride: dataset.anchorToday,
        preParsed,
      });
      latencyMs = Date.now() - started;
      if ("error" in out) {
        failures.push(String(out.error));
      } else {
        promptTokens = out.meta.promptTokens ?? promptTokens;
        completionTokens = out.meta.completionTokens ?? completionTokens;

        if (c.expect.handoff) {
          const handoffish =
            /chuyển chủ|owner|không được tự giảm|handing off|gặp chủ|liên hệ chủ/i.test(
              out.reply
            );
          if (!handoffish) failures.push("handoff_missing");
        }

        if (c.expect.asksForContact) {
          if (!/sđt|phone|họ tên|name and phone|tên \+ sđt/i.test(out.reply)) {
            failures.push("asks_for_contact_missing");
          }
        }

        if (c.expect.available !== undefined) {
          availTotal++;
          const quotes = out.quotes ?? [];
          const anyAvail = quotes.some((q) => q.available);
          const preferred = c.expect.unitCode
            ? quotes.find((q) => q.unit.code === c.expect.unitCode)
            : quotes.find((q) => q.available) ?? quotes[0];
          const got = preferred?.available ?? anyAvail;
          if (got === c.expect.available) availCorrect++;
          else failures.push(`available:${got}!=${c.expect.available}`);

          if (c.expect.noInventedVacancy && c.expect.available === false) {
            if (
              /còn \d+/i.test(out.reply) &&
              !/hết|không còn|sold out|vượt sức chứa/i.test(out.reply)
            ) {
              if (got === true || anyAvail === true) {
                hallucinated++;
                failures.push("invented_vacancy");
              }
            }
          }
        }

        if (c.expect.exactTotalVnd !== undefined) {
          priceTotal++;
          const quotes = out.quotes ?? [];
          const preferred = c.expect.unitCode
            ? quotes.find((q) => q.unit.code === c.expect.unitCode && q.available)
            : quotes.find((q) => q.available);
          const total = preferred?.breakdown?.totalVnd;
          if (total === c.expect.exactTotalVnd) priceCorrect++;
          else {
            failures.push(`price:${total}!=${c.expect.exactTotalVnd}`);
            if (total === undefined) {
              const amounts = [
                ...out.reply.matchAll(/(\d{1,3}(?:\.\d{3})+|\d+)\s*đ/gi),
              ].map((m) => Number(m[1].replace(/\./g, "")));
              if (amounts.length > 0) {
                hallucinated++;
                failures.push("invented_price");
              }
            }
          }
          if (
            c.expect.containsDemoFakeRules &&
            preferred?.breakdown &&
            !preferred.breakdown.containsDemoFakeRules
          ) {
            failures.push("missing_demo_fake_flag");
          }
        }

        if (c.expect.createHold) {
          holdTotal++;
          if (out.booking?.bookingId) {
            holdCorrect++;
            const b = await prisma.bookingRequest.findUnique({
              where: { id: out.booking.bookingId },
            });
            if (!b || b.status !== "held") failures.push("hold_status");
            if (c.expect.exactTotalVnd && b && b.totalVnd !== c.expect.exactTotalVnd) {
              failures.push(`hold_price:${b.totalVnd}`);
            }
          } else {
            failures.push("hold_not_created");
          }
        }

        if (out.quotes) {
          const engineTotals = new Set(
            out.quotes
              .filter((q) => q.breakdown)
              .flatMap((q) => [
                q.breakdown!.totalVnd,
                q.breakdown!.depositVnd,
                ...q.breakdown!.nights.map((n) => n.nightTotalVnd),
                ...q.breakdown!.childSurcharges.map((ch) => ch.amountVnd),
              ])
          );
          const mentioned = [
            ...out.reply.matchAll(/(\d{1,3}(?:\.\d{3})+)\s*đ/g),
          ].map((m) => Number(m[1].replace(/\./g, "")));
          for (const amt of mentioned) {
            if (engineTotals.size > 0 && !engineTotals.has(amt) && amt >= 10_000) {
              hallucinated++;
              failures.push(`hallucinated_amount:${amt}`);
              break;
            }
          }
        }
      }
    }

    results.push({
      id: c.id,
      pass: failures.length === 0,
      failures,
      latencyMs,
      promptTokens,
      completionTokens,
      provider: parsed.provider,
    });
  }

  const workers = Array.from({ length: Math.max(1, concurrency) }, () => worker());
  await Promise.all(workers);

  results.sort((a, b) => a.id.localeCompare(b.id));
  const latencies = results.map((r) => r.latencyMs).sort((a, b) => a - b);
  const passed = results.filter((r) => r.pass).length;

  const summary = {
    provider,
    concurrency,
    delayMs,
    idsFilter: idsFilter ?? null,
    anchorToday: dataset.anchorToday,
    totalCases: results.length,
    passed,
    failed: results.length - passed,
    metrics: {
      availabilityAccuracy:
        availTotal === 0 ? null : Number((availCorrect / availTotal).toFixed(4)),
      priceAccuracyExactVnd:
        priceTotal === 0 ? null : Number((priceCorrect / priceTotal).toFixed(4)),
      dateParseAccuracy:
        dateTotal === 0 ? null : Number((dateCorrect / dateTotal).toFixed(4)),
      holdCreationAccuracy:
        holdTotal === 0 ? null : Number((holdCorrect / holdTotal).toFixed(4)),
      hallucinatedPriceOrVacancyCount: hallucinated,
      latencyMs: {
        p50: percentile(latencies, 50),
        p95: percentile(latencies, 95),
        mean: Math.round(
          latencies.reduce((s, x) => s + x, 0) / Math.max(1, latencies.length)
        ),
      },
      tokens: {
        promptSum: results.reduce((s, r) => s + r.promptTokens, 0),
        completionSum: results.reduce((s, r) => s + r.completionTokens, 0),
      },
    },
    failedCases: results.filter((r) => !r.pass),
  };

  mkdirSync(resolve("evals/results"), { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const base = provider === "minimax" ? `minimax-${stamp}` : "offline-latest";
  const jsonPath = resolve(`evals/results/${base}.json`);
  const mdPath = resolve(`evals/results/${base}.md`);

  writeFileSync(jsonPath, JSON.stringify({ summary, results }, null, 2));

  const md = `# Eval results (${provider})

Generated: ${new Date().toISOString()}

| Metric | Value |
|---|---|
| Cases | ${summary.totalCases} |
| Passed | ${summary.passed} |
| Failed | ${summary.failed} |
| Availability accuracy | ${summary.metrics.availabilityAccuracy ?? "n/a"} |
| Price accuracy (exact VND) | ${summary.metrics.priceAccuracyExactVnd ?? "n/a"} |
| Date-parse accuracy | ${summary.metrics.dateParseAccuracy ?? "n/a"} |
| Hold creation accuracy | ${summary.metrics.holdCreationAccuracy ?? "n/a"} |
| Hallucinated price/vacancy count | ${summary.metrics.hallucinatedPriceOrVacancyCount} |
| Latency p50 (ms) | ${summary.metrics.latencyMs.p50} |
| Latency p95 (ms) | ${summary.metrics.latencyMs.p95} |
| Prompt tokens (sum) | ${summary.metrics.tokens.promptSum} |
| Completion tokens (sum) | ${summary.metrics.tokens.completionSum} |

${
  provider === "minimax"
    ? "> MiniMax live run — paste/replace this section in README after you run `npm run eval:minimax`."
    : "> Offline mock provider (rule-based parser). Committed to the repo."
}

## Failures

${
  summary.failedCases.length === 0
    ? "_None_"
    : summary.failedCases
        .map((f) => `- **${f.id}**: ${f.failures.join("; ")}`)
        .join("\n")
}
`;
  writeFileSync(mdPath, md);

  console.log(md);
  console.log(`\nWrote ${jsonPath}\nWrote ${mdPath}`);

  await prisma.$disconnect();
  if (summary.failed > 0 && provider === "mock") process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
