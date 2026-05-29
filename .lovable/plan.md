## Goal

Introduce two account regions — **Indian User (₹10,00,000 start)** and **Global User ($100,000 start)** — chosen during onboarding. Decouple "market interest" from trading: it only drives notifications. Existing users stay on INR with no balance changes.

---

## 1. Database changes

**`profiles` table** (new columns):
- `user_region TEXT NOT NULL DEFAULT 'INDIA'` — values: `'INDIA' | 'GLOBAL'` (designed to extend later)
- `display_currency TEXT NOT NULL DEFAULT 'INR'` — `'INR' | 'USD'`
- `region_chosen_at TIMESTAMPTZ` — null for legacy users (drives the one-time info card)
- `notification_markets TEXT[] DEFAULT '{}'` — any of `'IN_STOCKS' | 'US_STOCKS' | 'CRYPTO'`
- `notification_timezone TEXT DEFAULT 'Asia/Kolkata'`

**`notification_preferences` table** (extend):
- Add booleans: `market_open`, `market_close`, `daily_summary`, `watchlist_alerts`, `limit_filled`, `stop_loss_hit`, `take_profit_hit`, `breaking_news`, `major_price_moves` (keep existing `ai_insights`, `price_alerts`, etc.)
- New `notification_schedules JSONB DEFAULT '{}'` — per-market schedule:
  ```json
  { "IN_STOCKS": {"summary_time":"18:00","open_offset_min":15,"enabled":true}, "US_STOCKS": {...}, "CRYPTO": {...} }
  ```

Existing users: `user_region='INDIA'`, `display_currency='INR'`, `region_chosen_at=NULL` (so onboarding card shows once). New signup trigger leaves them NULL until user picks.

---

## 2. Onboarding flow (new users only)

After auth, before landing on dashboard, gate on `region_chosen_at IS NULL`:

```
┌─────────────────────────────────┐
│   Choose your account region    │
│                                 │
│   🇮🇳 Indian User                │
│      ₹10,00,000 virtual balance │
│      INR display                │
│                                 │
│   🌍 Global User                │
│      $100,000 virtual balance   │
│      USD display                │
└─────────────────────────────────┘
```

On select:
- Write `user_region`, `display_currency`, `region_chosen_at`
- Seed virtual balance in `wallets`/`profiles` (whichever holds it) — ₹10,00,000 or $100,000
- Move to **Market interests** step (multi-select: IN Stocks, US Stocks, Crypto) — purely for notifications
- Move to **Notification categories** step (toggles for all 10 categories listed)
- Done → dashboard

New component: `src/components/onboarding/RegionOnboarding.tsx` with three sub-steps. Route gate in `ProtectedRoute` or `Index.tsx`.

---

## 3. Existing user one-time info card

If `region_chosen_at IS NULL` AND user has any trade/position/balance history → show a dismissible card on dashboard:

> "Algo Insight now supports Global mode with USD trading. Your account stays on Indian (₹) — your balance and history are unchanged. You can switch regions anytime in Settings."

Dismiss writes `region_chosen_at = now()` with `user_region='INDIA'` (already default).

---

## 4. Currency display

New helper `src/lib/userCurrency.ts`:
- `useDisplayCurrency()` hook reads `display_currency` from profile
- `formatMoney(amount, ctx)` — formats as ₹ or $ based on user region
- For GLOBAL users: convert internal INR values → USD using existing `exchangeRate.ts` (extend with USD/INR inverse)
- Apply across: Portfolio, P&L, balances, orders, achievements, leaderboards

**Important:** internal storage stays consistent (don't migrate historical INR records). The display layer converts. GLOBAL users start with $100,000 stored as USD natively in their wallet — flag the wallet row with a `currency` column to avoid mixing.

---

## 5. Trading rules (unchanged)

Both regions can trade IN stocks, US stocks, and crypto. Market interest does NOT gate any UI or order placement.

---

## 6. Notification engine

Update `hourly-market-notifications`, `notify-crypto-movers`, etc. edge functions:
- Filter recipients by `notification_markets` containing the relevant market
- Respect per-market `notification_schedules.summary_time` & `open_offset_min`
- Respect category toggles

---

## 7. Settings screen

Two new sections in Profile/Settings:

**A. Account Region**
- Shows current region + starting balance label
- "Switch region" button (allowed; warn that historical data display may change). Updates `user_region` + `display_currency`.

**B. Markets & Notifications**
- Multi-select markets (IN / US / Crypto)
- All notification category toggles
- Per-market schedule editor (time picker + offset)
- Timezone picker

---

## 8. Files

**New:**
- `src/components/onboarding/RegionOnboarding.tsx`
- `src/components/onboarding/RegionInfoCard.tsx`
- `src/components/settings/AccountRegionSection.tsx`
- `src/components/settings/MarketsNotificationsSection.tsx`
- `src/lib/userCurrency.ts`
- `src/hooks/useUserRegion.ts`

**Edit:**
- `src/contexts/AuthContext.tsx` — load region/currency into context
- `src/components/ProtectedRoute.tsx` — gate onboarding
- `src/pages/ProfilePage.tsx` — add new sections
- `src/components/NotificationSettings.tsx` — extend with new categories
- `src/stores/tradingStore.ts` — currency-aware initial balance
- `supabase/functions/hourly-market-notifications/*`, `notify-crypto-movers/*` — filter by markets + schedules
- Display components for P&L/balance/orders — wrap currency formatting

---

## Order of execution

1. **Migration first** (schema only) — adds columns, backfills existing users to `INDIA`
2. Build currency layer + hooks
3. Build onboarding flow
4. Wire settings sections
5. Update notification edge functions

---

## Open question

For GLOBAL users starting at $100,000: should crypto/US trading use **live USD prices directly** (no INR conversion) and IN stocks be **converted to USD for display**? Default plan: yes — store native currency per asset, convert to user's `display_currency` at render. Confirm before I build, since this affects all P&L math.
