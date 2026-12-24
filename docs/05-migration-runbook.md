# 05 — Migration Runbook

> Migrations that are waiting for release, and their order: [DATABASE.md](../DATABASE.md#migrations).

> The numbers below describe Lovable Cloud. For the own project see [Two backends](../ARCHITECTURE.md#two-backends).

## Two directories, one database [REPO][LIVE]
| Path | Files | Tracking table (live) | Period | Status |
|---|---|---|---|---|
| `supabase/migrations/` | 338 `.sql` (December 2026) | `supabase_migrations.schema_migrations` — 326 rows, last `20261007082807` | 2026-03-20 → 2026-10-07 | Historical + still written by Lovable's built-in migration tool |
| `drizzle/migrations/` | 47 (December 2026) + `meta/` | `drizzle.__drizzle_migrations` — 9 rows | 2026-10 | Current path used by the agent's Drizzle migration tool |

They are **not** duplicates: key objects introduced by the Drizzle files (`notif_eligible_devices`, `market_session_due_users`, `push_deliveries`, `pt_market_sell`, `email_dispatches`) appear in no `supabase/migrations/` file [REPO, grep-checked]. Together they are the full history, applied to the **same** database. The 2-row difference between 324 files and 326 tracked rows means two tracked versions have no file in the repo [LIVE] — schema produced by them is only recoverable from the live database (`pg_dump --schema-only`).

### Rules
1. Never re-run either directory against the existing database.
2. To rebuild from scratch, use a schema dump of production (doc 15), not file replay — replay is unverified and the 2 missing files make it incomplete.
3. New changes: one path only. In Lovable, the agent's migration tool writes to `drizzle/migrations/`. For the own project use files in `supabase/migrations/` with the Supabase CLI.
4. `drizzle/schema.ts` is a blank placeholder; there are no Drizzle ORM models. Do not run `drizzle-kit generate/pull`.

## Drizzle migrations (purpose) [REPO]
| File | Purpose |
|---|---|
| 0000 | Keyset-paged notification targeting RPCs |
| 0001 | `market_session_due_users` |
| 0002 | `push_alerts` / `push_deliveries` tracking |
| 0003 | Targeting query-plan improvements |
| 0004 | Push reliability, portfolio holders |
| 0005 | Email-queue RPCs service-role only; trading grants |
| 0006 | Server trade engine (`pt_*` RPCs) |
| 0007 | SIP sell service, order symbol binding |
| 0008 | `email_dispatches` idempotency |

## Writing a migration
- Zero-downtime only: additive columns (nullable or with DEFAULT), backfill, switch code, then constrain later. No drop/rename/type change while any app version uses the column. Mark retired objects with `COMMENT ... 'DEPRECATED: ...'`.
- Every new public table: `CREATE TABLE` → `GRANT` → `ENABLE ROW LEVEL SECURITY` → policies.
- Helper functions before the policies that call them; `SECURITY DEFINER` functions must `SET search_path = public`.
- Time-dependent validation via triggers, not CHECK constraints.
- Add constraints to populated tables `NOT VALID`, fix data, then `VALIDATE` later.

## Native-app compatibility
Installed Android/iOS builds keep calling old tables/RPCs for months. Before revoking grants or changing RPC signatures, raise `app_releases.minimum_supported_build` and confirm adoption (example: KI-1 lock waits on build 57).

## Rollback limitations
- No down-migrations exist in either directory.
- Rollback = write a forward migration that reverses the change.
- Data-destroying changes cannot be rolled back except by point-in-time/backup restore (doc 15).
- Function changes: keep the previous body in the migration comment or git history to restore with `CREATE OR REPLACE`.

## Pre-flight checklist
- [ ] SQL reviewed for drops/renames/type changes
- [ ] Grants + RLS for new tables
- [ ] Oldest supported app build still works
- [ ] Health checks (doc 04) run before and after
- [ ] Types regenerated (`src/integrations/supabase/types.ts`)
