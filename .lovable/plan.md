## Goal
Replace the Experiments placeholder with a working A/B testing system: create experiments with variants, assign users into sticky cohorts, track exposures + conversions, and view results in admin.

## Data model (new tables)

```text
experiments
  id, key (unique), name, description, hypothesis,
  status ('draft'|'running'|'paused'|'completed'),
  traffic_percentage (0-100),
  primary_metric (text key, e.g. 'credits_purchase'),
  start_at, end_at, created_by, created_at, updated_at

experiment_variants
  id, experiment_id, key, name, weight (int), is_control,
  payload jsonb (optional config delivered to client)

experiment_assignments  (sticky cohort, append-only-ish)
  id, experiment_id, user_id, variant_id, assigned_at
  unique(experiment_id, user_id)

experiment_events  (exposures + conversions)
  id, experiment_id, variant_id, user_id,
  event_type ('exposure'|'conversion'),
  metric_key text null, value numeric default 1,
  metadata jsonb, created_at
```

RLS: admins read all (`panel.read.experiments`), users read own assignments, service role writes events. Add `panel.read.experiments` + `panel.write.experiments` permissions for admin/super_admin.

## RPCs (security definer)
- `admin_list_experiments()` → list with rollup counts (assignments, exposures, conversions per variant).
- `admin_upsert_experiment(payload jsonb)` → create/update experiment + variants atomically.
- `admin_set_experiment_status(_id, _status)`
- `admin_delete_experiment(_id)` (super_admin)
- `admin_experiment_results(_id)` → per-variant: assigned, exposures, conversions, conversion rate, lift vs control.
- `assign_experiment_variant(_key)` → returns sticky variant for `auth.uid()` using deterministic hash + weights, respects `traffic_percentage` and status.
- `record_experiment_event(_experiment_key, _event_type, _metric_key, _value, _metadata)` → writes to `experiment_events`; idempotent for exposure (one per user per day per experiment).

## Admin UI (`/admin/experiments`)
- List view: table of experiments with status pill, traffic %, # variants, exposures, conversion rate, control vs winning variant.
- "New experiment" sheet: name, key, description, hypothesis, traffic %, primary metric, variants list (key, name, weight, is_control toggle, payload JSON).
- Row click → detail drawer:
  - Status controls (Draft → Running → Paused → Completed) with audit log.
  - Variants table with live results (assigned, exposures, conversion rate, lift %).
  - Edit / Delete (super_admin only for delete).
- All mutations call RPCs, refresh on success, toast errors.

## Client SDK helper (`src/lib/experiments.ts`)
- `useExperiment(key)` hook: calls `assign_experiment_variant`, caches result in memory + sessionStorage so SSR/refresh stays sticky, fires `record_experiment_event('exposure')` once per session.
- `trackConversion(key, metric?, value?)` helper.

Not wired into any feature yet — just the platform. Future features can call `useExperiment('onboarding_v2')`.

## Files
- `supabase/migrations/<ts>_experiments.sql` — tables, RLS, permissions, RPCs, indexes.
- `src/pages/admin/AdminExperimentsPage.tsx` — list + detail drawer + create sheet.
- `src/lib/experiments.ts` — client SDK.
- `src/App.tsx` — swap `<AdminPlaceholderPage>` → `<AdminExperimentsPage>` (wrapped in `AdminGuard require="admin"`).

## Out of scope
- Statistical significance computation (will show raw rates + lift; add Bayesian/p-value later).
- Segment targeting beyond global traffic %.
- Mutual exclusion between experiments.
