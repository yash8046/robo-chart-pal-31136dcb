# Timezone-Aware Market Notifications

Add per-user timezone + per-market notification scheduling so users worldwide get NSE/US/Crypto alerts at the correct local time, with DST auto-handled.

## 1. Database (single migration)

Extend `notification_preferences` (keep existing columns for backward compat):

- `user_timezone text` — IANA zone, default `'Asia/Kolkata'`
- `notifications_enabled boolean default true` — global kill switch
- `selected_notification_markets text[] default '{IN,US,CRYPTO}'`
- `market_schedule_preferences jsonb default '{}'` — per-market toggles:
  ```
  {
    "IN": { "pre_open_15": true, "open": true, "post_open_30": false,
            "hourly": false, "midday": true, "pre_close_60": true,
            "close": true, "eod_summary": true },
    "US": { ... }, "CRYPTO": { "daily_summary": true }
  }
  ```
- `top_gainers_frequency text default 'open_close'` — `off | open | 30m | 1h | 2h | eod | open_close`
- `top_losers_frequency text default 'off'` — same enum
- New notification-type booleans (default true except where noted): `portfolio_updates`, `take_profit_hit` already exists, `breaking_news` already exists, `ai_insights` already exists. Add any missing.

Backfill existing rows with defaults (auto-detected zone falls back to `Asia/Kolkata` server-side; client overrides on next login).

## 2. Timezone detection & storage

- On first auth + on Settings mount, call `Intl.DateTimeFormat().resolvedOptions().timeZone` and upsert into `notification_preferences.user_timezone` if currently null/default and differs.
- Settings page exposes a searchable IANA timezone picker (use `Intl.supportedValuesOf('timeZone')`) for manual override.

## 3. Market hours utility (`src/lib/marketHours.ts`)

Pure client helper, DST-safe via `Intl`:

- `MARKET_SESSIONS = { IN: {open:'09:15', close:'15:30', zone:'Asia/Kolkata'}, US: {open:'09:30', close:'16:00', zone:'America/New_York'} }`
- `getMarketTimesInUserTZ(market, userTz, date)` → returns `{ openLocal, closeLocal, opensNextDay, opensPrevDay }` strings like `"7:00 PM"` plus day offset label.
- `getScheduledSlots(market, userTz)` → list of `{ id, label, localTime }` for all 8 slot types.

Reused on Settings preview AND server cron.

## 4. Settings UI (`src/pages/SettingsPage.tsx` → new `NotificationsMarketsSection`)

New collapsible section "Notifications & Markets":

1. **Global pause** switch (`notifications_enabled`)
2. **Timezone** — auto-detected badge + override select
3. **Markets** — chips: Indian Stocks / US Stocks / Crypto (multi-select)
4. **Market Hours Preview** — card per selected market showing native hours + converted local hours (live updated, DST-aware), Crypto shows "24/7"
5. **Per-market schedule toggles** — for IN & US: 8 switches (15min pre-open, open, +30, hourly, midday, -1h close, close, EOD summary), each row shows the computed local time
6. **Top Gainers/Losers frequency** — two segmented selects per market
7. **Notification types** — existing toggles consolidated (limit filled, SL, TP, watchlist, AI insights, breaking news, portfolio updates)

All writes go through a single `useNotificationPreferences` hook with optimistic update + supabase upsert.

## 5. Server scheduling (`supabase/functions/notify-market-insight`, `notify-top-gainers`, new `notify-market-sessions`)

- New edge function `notify-market-sessions` runs every 5 min via pg_cron.
- For each market (IN, US), compute current session phase in market-local time using same logic as `tradingCalendar.ts`. For each enabled slot whose target minute matches now (±2 min tolerance), query users where `selected_notification_markets @> ARRAY[market]` AND the slot flag is true AND `notifications_enabled` AND not in quiet hours (computed in user's tz). Send via `send-push`.
- Extend existing `notify-top-gainers` to honor `top_gainers_frequency` per user/market and skip when market closed.
- All cron rows already in `cron.schedule`; add one new entry for `notify-market-sessions` via `supabase--insert`.

## 6. Backward compatibility

- Existing `notification_preferences` rows: migration sets sane defaults; no breaking column removals.
- Existing toggles (`market_open`, `market_close`, `daily_summary`, …) remain as fallbacks; new `market_schedule_preferences` JSON takes precedence when present.
- Trading, currency, portfolio code untouched.

## Files

**Created**
- `supabase/migrations/*_notif_markets.sql`
- `src/lib/marketHours.ts`
- `src/hooks/useNotificationPreferences.ts`
- `src/components/settings/NotificationsMarketsSection.tsx`
- `supabase/functions/notify-market-sessions/index.ts`

**Edited**
- `src/pages/SettingsPage.tsx` (mount new section)
- `supabase/functions/notify-top-gainers/index.ts` (frequency-aware)
- `src/integrations/supabase/types.ts` (auto-regen)

## Out of scope (per request)

- No changes to trading region, currency conversion, portfolio, or balances.
- No changes to existing SIP / order-execution flows.
