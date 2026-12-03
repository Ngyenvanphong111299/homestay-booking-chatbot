# MiniMax eval — v1 baseline (pre-fix)

Generated: 2026-12-03T07:11:20.138Z

Provider: MiniMax-M3.1-Flash · concurrency 1 · 1500ms inter-case gap · 0 rate-limit errors

| Metric | Value |
|---|---|
| Cases | 65 |
| Passed | 51 (78.5%) |
| Failed | 14 |
| Availability accuracy | 0.8537 (35/41) |
| Price accuracy (exact VND) | 0.8182 (27/33) |
| Date-parse accuracy | 0.8864 (39/44) |
| Hold creation accuracy | 1 (3/3) |
| Handoff | 6/6 |
| Hallucinated price/vacancy count | 1 (qc-03) |
| Latency p50 (ms) | 8070 |
| Latency p95 (ms) | 37493 |
| Prompt tokens (sum) | 31126 |
| Completion tokens (sum) | 36418 |
| Tokens (total) | 67544 |

> Honest v1 baseline before architectural fixes (deterministic date resolution, parse-once, contact/guest extractors, max_tokens/timeout, reply validation). Do not treat as a success claim.

## Failures

- **gm-04**: checkOut:2027-03-07!=2027-03-08; price:680000!=1360000
- **gm-05**: checkOut:undefined!=2027-03-03; available:false!=true; price:undefined!=350000
- **gm-16**: checkOut:2027-03-07!=2027-03-08; price:770000!=840000
- **gm-17**: available:false!=true
- **gm-18**: checkOut:undefined!=2027-03-04; available:false!=true; price:undefined!=550000
- **gm-21**: intent:book!=provide_contact
- **qc-03**: available:true!=false; invented_vacancy
- **qc-09**: available:false!=true; price:undefined!=130000
- **qc-12**: adults:3!=4
- **vb-03**: checkOut:2027-03-07!=2027-03-08
- **vb-04**: adults:undefined!=5
- **vb-14**: intent:book!=provide_contact
- **vb-15**: price:4800000!=8640000; missing_demo_fake_flag
- **vb-18**: available:false!=true
