# 18 — Handbook Verification and Coverage Report (Batch 5)

> State of October 2026, kept as history.

Date: 2026-10-12. The audit is **documented, not complete**: items below marked open remain open.

## 1. Documents
| Doc | Status |
|---|---|
| 00–10 | Written (Batches 1–3) |
| 11 Security | KI-10 + linter/RPC/policy review (Batch 5) |
| 12–16 | Written (Batch 4) |
| 17 Known issues | Updated with KI-13, KI-14 |
| 18 This report | — |
| inventory/files.csv | 1,162 files; most still "inventoried" |

## 2. Re-verification of key claims (2026-10-12) [LIVE/TEST]
| Claim | Re-check | Result |
|---|---|---|
| 61 tests pass | `bunx vitest run` | 61/61 pass |
| Active cron jobs | `cron.job` | **39** (docs 03/04 said 41 — superseded) |
| Server-only tables have no policies | linter | Confirmed, 2 tables |
| DB / storage size | catalog | 319 MB / 469 MB |
| Admin RPCs guarded | function bodies | 50/53 guarded; 1 real gap (KI-13) |
| Android version | build.gradle | versionCode 57 / 5.7 |

## 3. Evidence coverage by area
| Area | Code read | Automated tests | Live checked | Gaps |
|---|---|---|---|---|
| Trading | yes | charges/bracket only | yes (manual) | no regression tests |
| Auth | yes | Apple flows | provider config | Android device test |
| Payments | yes | none | workers run | KI-11, Apple final step |
| Notifications | yes | none | yes | delivery webhook |
| DB security | partial | none | linter + catalog | 36 unchecked definer functions |
| Cost | partial | — | ledger + sizes | runtime meters, compute size |
| Backup/DR | — | — | none visible | backups unconfirmed, no drill |

## 4. Open items
KI-11 Play purchases failing verification · KI-12 dead cron job · KI-13 resolved (ordinary-user live test pending) · KI-14 reviewed: 7 confirmed + auto_ban_user, fixes awaiting approval · direct-write lock (waits on build 57) · 2 negative-cash accounts (waits on your choice) · Android Apple device test · website publish (callback + signature logo) · backups confirmation · Resend delivery webhook · welcome email test.

## 5. Not done
Per-file review of all 1,162 files; restore drill; migration-off-Lovable rehearsal.
