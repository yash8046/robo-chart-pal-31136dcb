# Crypto bracket orders (SL/TP) + legal docs refresh

## 1. Crypto Stop-Loss / Target-Profit (bracket orders)

Today crypto only supports plain limit BUY/SELL. Stocks already have a full bracket-order flow (`placeBracketOrder` in `tradingStore`, persisted in `limit_orders` with `bracket_group_id`, `stop_loss_price`, `target_price`, `order_category`). We'll mirror that exact pattern for crypto so behavior, UI and copy stay consistent.

### Behavior (matches stock spec)
- User opens **Buy** sheet on a crypto pair → toggles **Bracket order** → enters Entry (limit), SL and TP.
- Validation: SL < Entry < TP, RR ratio shown, same `calculateBracketOrder` helper reused.
- On submit:
  1. A **parent** limit BUY order is created (status `pending`).
  2. Cash is locked the same way as a regular limit (already wired via `lockedBalance`).
  3. When the parent fills, two **child** orders auto-spawn:
     - SL = SELL stop (triggers when live price ≤ SL)
     - TP = SELL limit (triggers when live price ≥ TP)
  4. When either child fires, the position is closed and the **other child is auto-cancelled** (OCO).
- Cancelling the parent (while pending) refunds the lock. Cancelling a filled bracket cancels both children but keeps the position.
- A `bracket_group_id` ties parent+children together so the UI can show them as one card.

### Data model
Crypto orders today live **only in client state + Zustand persist + a `crypto_limit_orders` JSON snapshot**. To stay aligned with stocks we'll extend `CryptoLimitOrder` with:
- `orderCategory: 'limit' | 'bracket' | 'stop_loss' | 'target'`
- `bracketGroupId?: string`
- `parentOrderId?: string`
- `stopLossPriceUsd?: number`
- `targetPriceUsd?: number`

No new Supabase table required — we persist the extra fields inside the existing JSON snapshot row. (If a dedicated table is needed later we can migrate; staying in JSON keeps this change tight and avoids cross-cutting RLS work.)

### Files
- `src/stores/cryptoStore.ts`
  - Extend `CryptoLimitOrder` interface.
  - Add `placeBracketOrder(pair, entryUsd, qty, slUsd, tpUsd)`.
  - On parent fill inside `checkLimitOrders`, spawn SL+TP children with shared `bracketGroupId`.
  - In the watcher tick, evaluate children: SL fills if `price ≤ slUsd`, TP fills if `price ≥ tpUsd`. On fill, cancel sibling, close position via `executeTrade` SELL.
  - Cancel logic respects bracket groups (cancel parent → no children yet; cancel one child → cancel sibling).
- `src/components/CryptoTradeBottomSheet.tsx`
  - Add **Bracket order** toggle next to Market / Limit.
  - Reuse `calculateBracketOrder` and SL/TP inputs from the stock sheet for visual parity.
  - Disable bracket mode for SELL side (matches stocks — bracket = entry-to-exit BUY flow).
- `src/components/CryptoOpenOrders.tsx`
  - Render bracket groups as one card with Entry / SL / TP rows and a single Cancel button.
- `src/components/CryptoLimitOrderWatcher.tsx` — already polls every 15s; no change needed beyond what the store does internally.

### Out of scope for this round
- Trailing stops, partial fills, server-side execution. Same as stocks today.

## 2. Privacy Policy & Terms of Service refresh

User has gathered more detail on what data is collected and how it's stored/deleted. We'll rewrite both pages to reflect current reality.

### Privacy Policy (`src/pages/PrivacyPolicy.tsx`) — new sections
- **What we collect**: account (email, name, avatar from Google), device tokens (FCM), region preference, paper-trading data (positions, orders, balances, P&L), watchlists, drawings/indicators, gamification (XP, achievements), AI usage logs, ad-event logs, payment records (Razorpay / Google Play purchase tokens, no card data), crash + analytics (Firebase).
- **Where it's stored**: Lovable Cloud (Supabase) in EU/US regions; device-local storage for chart drawings + watchlist favorites + cached prices.
- **How long we keep it**: account data until deletion; AI usage 90 days; ad-event logs 30 days; cached market data ≤ 24 h.
- **Sharing**: AI providers (Google Gemini / OpenAI) for chart analysis only; Razorpay / Google Play for payments; Firebase Cloud Messaging for push; **never sold**.
- **Your rights** (DPDP Act / GDPR): access, correction, export, deletion. How to request: Settings → Delete account, or email support.
- **Account deletion**: in-app delete wipes auth row, profile, positions, orders, watchlists, drawings, notifications, device tokens, gamification within 30 days. AI usage + payment records retained anonymously for audit (per SEBI/RBI rules).
- **Children**: 18+ only.
- **Disclaimer reminder**: educational paper-trading, non-advisory, no real money.
- Last updated date bumped to June 2026.

### Terms of Service (`src/pages/TermsOfService.tsx`) — refreshed sections
- **Nature of service**: paper-trading + observational AI commentary, not investment advice (SEBI/SEC non-advisory).
- **Account**: one per person, 18+, accurate info, you're responsible for credentials.
- **Acceptable use**: no scraping, no abuse of free credits, no reverse engineering of AI prompts/responses.
- **Virtual currency & credits**: have no monetary value, non-refundable, expire per credit-system rules.
- **Paid plans**: Razorpay (web) / Google Play (Android); refunds per Play policy or Razorpay 7-day window for accidental charges.
- **Data deletion**: link to Privacy Policy section.
- **AI output**: best-effort, may be inaccurate, never financial advice; user accepts risk.
- **Termination**: we can suspend for abuse, fraud, or legal reasons.
- **Governing law**: India (Mumbai jurisdiction).
- **Changes**: 30-day notice for material changes via in-app banner + email.
- Last updated date bumped to June 2026.

Both pages keep the existing layout/typography and the back-button shell — we only swap the body copy.

## Order of operations
1. Crypto store: extend types + add `placeBracketOrder` + OCO logic in `checkLimitOrders`.
2. Crypto trade sheet: add Bracket toggle + SL/TP inputs (mirroring stock sheet visuals).
3. Crypto open-orders card: group bracket children visually.
4. Rewrite Privacy Policy + Terms.
5. Quick manual test in preview: place a bracket BUY on BTCUSDT with SL just above and TP just below current price to confirm one-side fills and the sibling auto-cancels.

## Technical notes
- All prices stored in **USD** in the store (existing convention); UI converts to INR via `usdToInr` for display only.
- Reuse `bracketOrder.ts` helpers (`calculateBracketOrder`, `getBracketErrorMessage`, `formatSignedINR`).
- Locked balance accounting already lives in `useTradingStore`; bracket parent uses the same path as today's limit BUY, so no balance-math changes.
- No DB migration required.
