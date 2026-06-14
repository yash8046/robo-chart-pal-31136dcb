---
name: Trading Engine Zero-Trust Audit (2026-06)
description: Findings and remediation status from the Global Account / multi-currency audit of the order engine, currency layer, notifications, and isolation paths
type: feature
---

# Audit findings & status

## Already-safe (verified at DB layer)
RPCs `execute_limit_buy_order`, `execute_limit_sell_order`, `execute_bracket_leg` all:
- Use `SELECT … FOR UPDATE` with `status IN ('pending','open','triggered')`
- Atomically flip to `status='executing'` before doing work
- Enforce `auth.uid() IS DISTINCT FROM _user_id` → service-role-only or self
- Sibling bracket leg cancel scoped by `user_id` + `bracket_group_id`
→ **No double-fill, no cross-user fill possible via these RPCs.** (Audit BUG-07/14/17 are mitigated.)

`VIRTUAL_USD_INR_RATE = 100` is an **intentional cash peg** so global users see clean $100k starting balance. NOT a bug — used pervasively in TradePanel, CryptoTradeBottomSheet, SipCreateModal, CreditsPage. Only the *live FX rate* is used for holdings/P&L/prices.

## limit_orders columns added
- `price_currency text NOT NULL DEFAULT 'INR'` (CHECK INR|USD)
- `fx_rate_at_placement numeric`
Foundation for: storing the order's original currency so notifications and fills never silently re-interpret after a region/FX change.

## system_settings table added
`key='usd_inr_rate'` row holds last-known FX so edge functions stop falling back to hardcoded 85.5 during FX outages.

## Fixed
- BUG-02: cryptoStore initial `usdToInr` now reads `getCachedUsdToInrRate()` (was hardcoded 84.5, diverged from 85.5 fallback)
- BUG-10: region selection now uses `Intl.DateTimeFormat().resolvedOptions().timeZone` (was hardcoded NY/Kolkata)
- BUG-16: guest → first sign-in transition now triggers `resetUserScopedState()` (previously only fired on user-switch / signout, so guest balance/orders leaked into first signed-in render)

## TODO (next rounds)
- Wire `place_limit_buy_order` / `place_limit_sell_order` RPCs to accept and store `price_currency` + `fx_rate_at_placement`
- Edge function `execute-limit-orders` should read order's `price_currency` to decide whether to convert market price (instead of assuming INR)
- Edge function notification formatter should use order's stored currency, not user's current `display_currency` (BUG-12)
- `execute-limit-orders` + `sip-cron`: replace hardcoded 85.5 fallback with `system_settings.usd_inr_rate` lookup, and write fresh rate on every successful fetch (BUG-05)
- `sip-cron/fetchLivePrice`: pass `sipMarket` and use ET-date for US assets instead of always-IST `isSameIstDate` (BUG-11)
- `execute-limit-orders`: paginate beyond 500 rows or alert when cap hit (BUG-06)
- Remove `normalizeStoredStockPrice` `< 5000` heuristic; rely on stored source currency (BUG-01)
- Re-derive crypto `accountPriceInr` at fill time from current USD/INR, not stored snapshot (BUG-09)
