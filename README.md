# Multi-tenant AI booking chatbot (portfolio demo)

Vietnamese-first demo for **small hospitality businesses**: one chatbot per business that answers **availability and price** from a **deterministic engine**, then collects name + phone, places a **15-minute inventory HOLD**, notifies the owner via a **simulated Zalo inbox**, and waits for human approve/reject.

> **Demo data disclaimer:** All three tenants, prices, holiday/Tết multipliers, child surcharges, phones, and bank details are **FICTIONAL fixtures**. They are labeled in the UI, seed file, and this README. Do not treat them as real businesses or real payment instructions. **No real payment integration.**

## Fictional tenants

| Slug | Name | Type |
|---|---|---|
| `homestay-gio-muoi` | Homestay Gió Muối | Homestay (room classes) |
| `villa-ba-mai` | Villa Ba Mái | Whole villa |
| `quan-com-da-nhat` | Quán Cơm Đá Nhạt | Restaurant (table by time slot + party size) |

Holiday/Tết price rules and child surcharge tables are **DEMO FAKE** fixtures (`_demoFake: true` in seed JSON).

## Architecture

```mermaid
flowchart LR
  Guest[Guest chat widget] --> API["/api/chat"]
  API --> LLM["LLM intent parser\n(mock default / MiniMax)"]
  LLM -->|structured intent only| Orch[Orchestrator]
  Orch --> Engine["Deterministic engine\navailability + pricing"]
  Engine -->|quotes VND / vacancy| Orch
  Orch -->|phrase reply from engine output| Guest
  Orch -->|name+phone| Hold["Create HOLD 15 min\nblock inventory"]
  Hold --> Zalo["Zalo mock inbox"]
  Hold --> Admin[Owner admin]
  Admin -->|approve / reject| Inventory[(SQLite via Prisma)]
  Hold --> Inventory
```

### How the engine prevents hallucination

1. The LLM (or offline mock parser) extracts **slots only** (raw date expressions, nights, guests, preference, contact). It does **not** resolve relative dates to ISO and never invents vacancy or VND.
2. A TypeScript `normalizeGuestIntent` layer deterministically resolves Vietnamese relative dates (`mai`, `cuối tuần này`, …), phones, guest counts, and unit preference against a fixed Asia/Saigon “today”.
3. **All** vacancy and VND amounts come from pure TypeScript functions in `src/lib/engine/` (unit-tested).
4. Replies are phrased from engine quotes and then validated — a reply that claims vacancy or prices the engine did not produce is replaced.
5. Bargaining and out-of-FAQ questions **handoff** to the owner — the bot never invents discounts or rooms.
6. Each chat turn parses the LLM **once**; the orchestrator reuses that result (no second parse).

### How holds expire

- When a guest provides name + phone after a valid quote, the system creates a booking in status `held` and writes `CalendarBlock` rows with `reason=hold`.
- `holdExpiresAt = now + 15 minutes` (`HOLD_MINUTES`).
- Owner admin / chat paths call `expireStaleHolds()`: held bookings past expiry become `expired`, blocks are deleted, and a Zalo-mock notice is recorded.
- States: `pending` → `held` → `confirmed` | `rejected` | `expired`.

## Stack

- Next.js App Router + TypeScript + Tailwind
- Prisma + SQLite
- Vitest unit tests
- Eval harness (`evals/`) with ≥60 Vietnamese guest messages

## Quickstart

```bash
cp .env.example .env
npm install
npx prisma db push
npm run db:seed
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Optional MiniMax (OpenAI-compatible):

```bash
# .env
LLM_PROVIDER=mock
MINIMAX_API_KEY=
MINIMAX_BASE_URL=https://api.minimax.io/v1
MINIMAX_MODEL=MiniMax-M3.1-Flash
```

Set `LLM_PROVIDER=minimax` and a local `MINIMAX_API_KEY` to use the live API. Never commit keys. HTTP 429 responses are retried with exponential backoff in `src/lib/llm/minimax.ts`.

### Useful scripts

| Script | Purpose |
|---|---|
| `npm run dev` | Local app |
| `npm test` | Engine + parser unit tests |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm run eval` | Offline mock eval → `evals/results/offline-latest.*` |
| `npm run eval:minimax` | Live MiniMax eval (concurrency 1, 1500ms delay). Flags: `--ids=a,b` `--delay-ms=ms` |
| `npm run db:seed` | Reseed fictional tenants |

## Pages

- `/` — landing + tenant picker
- `/t/[slug]` — guest chat
- `/widget/[slug]` — embeddable widget demo
- `/admin/[slug]` — owner requests, calendar/inventory, approve/reject, **Zalo mock inbox**, DEMO FAKE rules panel

Deposit amount shown to guests uses tenant `depositPercent` and **mock bank transfer** fields clearly labeled demo.

## Evals

Dataset: `evals/dataset.json` (65 cases across 3 tenants).

Metrics: availability accuracy, price accuracy (exact VND), zero hallucinated prices/vacancy, date-parse accuracy, hold creation, latency p50/p95, tokens.

### Offline results (committed)

| Metric | Value |
|---|---|
| Cases | 65 |
| Passed | 65 |
| Availability accuracy | 1.00 |
| Price accuracy (exact VND) | 1.00 |
| Date-parse accuracy | 1.00 |
| Hold creation accuracy | 1.00 |
| Hallucinated price/vacancy count | 0 |
| Latency p50 (ms) | 5 |
| Latency p95 (ms) | 14 |
| Prompt / completion tokens | 0 / 0 (mock) |

Source: `evals/results/offline-latest.md`.

### MiniMax v1 baseline (pre-fix, committed)

Source: `evals/results/minimax-baseline-v1.md` — MiniMax-M3.1-Flash, concurrency 1, 1500ms gap, 0 rate-limit errors. These numbers are an honest pre-fix baseline, **not** a success claim.

| Metric | Value |
|---|---|
| Cases | 65 |
| Passed | 51 (78.5%) |
| Availability accuracy | 0.8537 (35/41) |
| Price accuracy (exact VND) | 0.8182 (27/33) |
| Date-parse accuracy | 0.8864 (39/44) |
| Hold creation accuracy | 1.00 (3/3) |
| Hallucinated price/vacancy count | 1 (qc-03) |
| Latency p50 / p95 (ms) | 8070 / 37493 |
| Tokens (prompt / completion) | 31126 / 36418 (67544 total) |

Main failure classes: LLM-resolved relative dates (weekend = 1 night), missing checkout for `mai`/`ngày kia`, contact intent not forced from phone+name, guest-count misses (`villa 5 người`, `bàn 4 người … 1 trẻ`), one invented vacancy when `bàn 4` preference was not applied, and a double-parse price drift on Tết dates (vb-15).

### MiniMax post-fix (placeholder)

> **TODO:** After pulling these architectural fixes, re-run `npm run eval:minimax` and paste numbers here (and/or send the result files). Fresh `minimax-*.{json,md}` outputs remain gitignored except `minimax-baseline-v1.*`.

| Metric | Value |
|---|---|
| Cases | _pending post-fix run_ |
| Passed | _pending_ |
| Availability accuracy | _pending_ |
| Price accuracy (exact VND) | _pending_ |
| Date-parse accuracy | _pending_ |
| Hold creation accuracy | _pending_ |
| Hallucinated price/vacancy count | _pending_ |
| Latency p50 / p95 (ms) | _pending_ |
| Tokens (prompt / completion) | _pending_ |

## CI

GitHub Actions (`.github/workflows/ci.yml`): install → Prisma db + seed → lint → typecheck → unit tests → offline eval.

## Screenshots

![Landing](docs/screenshots/landing.png)

![Guest chat](docs/screenshots/chat.png)

![Owner admin / Zalo mock](docs/screenshots/admin-zalo.png)

## Roadmap (not in this demo)

- Bidirectional iCal sync with Booking.com / Agoda / Airbnb
- Production Zalo OA / Facebook Messenger channels
- Automatic deposit collection (real payments)
- Pre-check-in messages (parking, door code, wifi) — door codes must never ship in a public demo

## License

MIT — see `LICENSE`.
