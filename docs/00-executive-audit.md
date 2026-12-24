# 00 — Executive Audit

> Audit of October 2026, kept as history. The current one is [PROJECT_AUDIT_REPORT.md](../PROJECT_AUDIT_REPORT.md).

Status: Batch 1 of 5 (generated 2026-10-12). Evidence labels used throughout the handbook:

- **[REPO]** confirmed by reading repository files
- **[TEST]** confirmed by automated tests (`bun run test`, Vitest, 11 files in `src/test/`)
- **[LIVE]** confirmed against the live backend (read-only queries / function calls)
- **[UNVERIFIED]** not yet confirmed

## What Algo Insight is
A paper-trading and market-analysis app (India + US stocks, crypto) shipped as:
- a web app (React 18 + Vite 5 + Tailwind, HashRouter) at algoinsight.in / www.algoinsight.in [REPO]
- an Android app (`com.algo.insight`, Capacitor 8) and an iOS app (Capacitor 8, SPM) [REPO]
- a web-only SEO shell (BrowserRouter, prerendered by `scripts/prerender-seo.ts`) [REPO]

Backend: Lovable Cloud (managed Supabase: Postgres, Auth, Edge Functions, pg_cron, pg_net) [REPO][LIVE].

## Size at a glance [REPO]
| Area | Count |
|---|---|
| Tracked source files (excl. built Android web bundle) | 1,162 (see `inventory/files.csv`) |
| Edge Functions | 68 + `_shared/` |
| Supabase migrations (`supabase/migrations/`) | 324 (2026-03-20 → 2026-10-07) |
| Drizzle custom migrations (`drizzle/migrations/`) | 9 (0000–0008) |
| Public tables | ~97 |
| pg_cron jobs | 41 active [LIVE] |
| Automated test files | 11 (61 tests passing at last run) [TEST] |

## Top risks (ordered)
1. **Write rights on practice-money tables.** Fixed by migration `20261223130000_close_client_writes.sql`; see [the current report](../PROJECT_AUDIT_REPORT.md#release-order). [REPO]
2. **Two accounts with negative virtual cash** remain uncorrected pending owner decision. [LIVE]
3. **Android Apple Sign-In** rebuilt with PKCE but never tested on a device; installed 5.6 still has the broken flow. [REPO]
4. **Low test coverage** of backend logic: no automated tests for edge functions, RPCs, billing or notifications. [REPO]
5. **Dual migration paths** (Supabase CLI-style + Drizzle) — documented in `05-migration-runbook.md` (Batch 2). [REPO]
6. **Single backend instance** serves preview and production; no staging environment. [LIVE]
7. **Credit ledger / balance mismatches** — resets not recorded in the ledger (roadmap item). [REPO]

See `17-known-issues-decisions.md` for the full register.

## Handbook map
| # | Doc | Batch | Status |
|---|---|---|---|
| 00 | executive-audit | 1 | done |
| 01 | system-architecture | 1 | done |
| 02 | repository-file-catalog | 1 | done |
| 03–05 | database schema / operations / migrations | 2 | done |
| 06–10 | backend, trading, auth+payments, market+AI, notifications | 3 | done |
| 11–16 | security, perf/cost, testing, deployment, backup/DR, Lovable independence | 4 | pending |
| 17 | known-issues-decisions | 1 | done |
| — | coverage report | 5 | pending |
