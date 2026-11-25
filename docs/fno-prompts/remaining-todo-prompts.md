# Algo Insight — F&O remaining To-Do · paste-ready Lovable prompts

Paste these into Lovable **one at a time**, in order. Lovable already has the F&O build (option
chain, `fnoStore`, trade ticket, positions, strategy builder), so each prompt references existing
code by name. Ship + test each before moving to the next.

**Shared reuse rules (true for every prompt below):** Reuse the existing design tokens and glass
utilities (`glass-card`, `btn-gradient-primary`, `pill-chip`, `text-gain`/`text-loss`/`text-warning`,
`text-primary`), `DesktopLayout`/`TopBar`, `AppSelect`, sonner `toast`, lucide icons, light+dark,
mobile-first via `useIsMobile()`. Keep it **paper-only** (no real orders/money), **server prices
every fill** (client never sends a price), and mirror the equity patterns in `tradingStore.ts`
(`place_limit_*` RPCs, `checkLimitOrders` watcher, `notifyLimit*`, `portfolio-balance-updated`
event, `requireAuth`, `isFeatureEnabled` kill switch). Don't scrape any option-chain feed.

---

## Prompt 1 — F&O limit & bracket orders (Phase 4)

> Add **limit** and **bracket** orders to the F&O practice flow, mirroring the equity limit/bracket
> system in `tradingStore.ts` exactly, but for options/futures legs in `fnoStore`.
>
> **Order types in the F&O trade sheet** (`FnoTradeSheet`): add **Limit** (target premium) and
> **Bracket** (entry + Stop-Loss premium + Target premium) next to the existing Market option, as a
> segmented control styled like the equity ticket.
> - Limit: user sets a **premium** (not underlying) limit; lock `premium × lotSize × lots` (buy) or
>   the margin estimate (sell) into `lockedBalance`, exactly like `place_limit_buy_order` locks cash.
> - Bracket: enter at market, then two child legs — SL and Target — on the **premium** of the
>   position; square off the leg when premium crosses the level (SL for longs triggers when premium
>   falls to/below; Target when it rises to/above; inverted for shorts).
> - Time-in-force **DAY** and **IOC**, same semantics as equities (IOC cancels if not immediately
>   triggered; DAY expires at session close; keep-open across holidays via the same reschedule path).
>
> **Backend:** add Supabase RPCs `fno_place_limit_order`, `fno_cancel_limit_order`,
> `fno_place_bracket_order`, `fno_modify_sl_tp`, and a `paperTrade` action `fno_fill_order` that
> **recomputes the option premium server-side** (Black-Scholes, same lib the chain uses) and fills
> only if the trigger still holds. Store in an `fno_orders` table mirroring `limit_orders`
> (status union `pending|open|filled|partially_filled|cancelled|rejected`, `locked_amount`,
> `time_in_force`, `order_category`, `stop_loss_price`, `target_price`, `parent_order_id`,
> `bracket_group_id`).
>
> **Watcher:** add `fnoStore.checkFnoOrders()` modeled on `checkLimitOrders()` — on each tick during
> market hours, fetch the live underlying, recompute the leg premium, evaluate triggers, fill via
> `fno_fill_order`, and fire push/toasts using the existing `notifyLimit*`/`send-push` pattern
> (category `price_alert`, dedupe keys). Respect market hours via `tradePriceSafety`; queue when
> closed; reschedule DAY orders over holidays.
>
> **UI:** show F&O open orders in `FnoOpenOrders` with Cancel and (for bracket) Modify SL/TP. Toasts
> on place/fill/cancel. Update `lockedBalance` and emit `portfolio-balance-updated`.
>
> **Done when:** a user can place a limit buy on an ATM call at a chosen premium, see cash locked,
> watch it fill when the computed premium reaches the limit, place a bracket that auto-squares at SL
> or Target, and cancel a pending order with the lock released — all paper, server-priced, on mobile
> and desktop. Keep behind an `fno_trading_kill` flag.

---

## Prompt 2 — AI insight on chain & strategies (Phase 6)

> Add **AI Insight** to the F&O page and strategy builder, reusing the `ExplainTradeButton` /
> `nl-to-strategy` edge-function pattern and the app's **"Observations, never recommendations"**
> voice. Output **BULLISH / BEARISH / NEUTRAL bias** plus structural observations only — **no**
> price targets, stop levels, strike calls, or buy/sell advice. Non-advisory label always visible.
>
> **Two entry points:**
> 1. **"Explain this chain"** button on the option chain: sends the current instrument, expiry,
>    spot, ATM strike, IV level (India VIX), and the visible chain summary (PCR if derivable from
>    your computed OI proxy, IV skew shape, ATM straddle premium) to a new `fno-ai-insight` edge
>    function; renders a short read-out of what the structure implies (e.g. "elevated IV vs
>    20-day", "put skew steeper than call") as observations.
> 2. **"Explain this strategy"** in `OptionStrategyBuilder`: sends the legs, net greeks, max
>    profit/loss, breakevens, and payoff shape; returns a plain-language description of the
>    position's risk/behaviour and what market view it expresses — descriptive, never prescriptive.
>
> **Also:** an optional **"Describe a view → strategy"** generator (like the Strategy Builder's AI
> generate) that returns suggested legs for the user to review; label it clearly as a starting
> point, not advice.
>
> **Reuse:** the edge-function + Supabase invoke pattern of `nl-to-strategy`; stream/short responses;
> `react-markdown` for formatting; the glass card look. Gate every AI call with credits (see
> Prompt 3). Behind `fno_ai_enabled` flag.
>
> **Done when:** both buttons return bias + observations in the app voice, cost credits, never give
> directives, and show the non-advisory disclaimer.

---

## Prompt 3 — Credits & XP rewards (Phase 6)

> Wire the F&O surfaces into the existing monetization + gamification systems, exactly as
> `StrategyBuilderPage` does.
>
> **Credits (`useRewardedAd`):** gate the credit-costing actions — AI insight (Prompt 2), strategy
> "analyze/AI generate", and any heavy compute — with `useRewardedAd('F&O ...')`, showing
> `LowCreditsPopup` and `CreditConfirmPopup`. Use the same per-action credit costs/config source as
> the rest of the app (don't hardcode new numbers; read the existing credit cost config).
>
> **XP / achievements (`useGamificationContext`):** award XP and unlock achievements on meaningful
> F&O actions, mirroring `awardXP('BACKTEST_USED')` / `unlockAchievement('used_backtest')`:
> - first F&O paper trade, first multi-leg strategy added, first square-off in profit, first
>   payoff analyzed, CSV export. Add the new XP keys/achievement ids to the existing gamification
>   config (reuse existing ones where they fit — e.g. an "export" achievement already exists).
> - Respect the daily XP cap (`useDailyXPCap`) and existing celebration modal.
>
> **Done when:** F&O AI/analyze actions consume credits with the standard popups, and the listed
> F&O milestones grant XP/achievements through the existing system (no parallel economy), capped as
> usual.

---

## Prompt 4 — Scheduled expiry close-out (Phase 6)

> Replace the client-side "close at expiry if page is open" behaviour with a **server-side scheduled
> settlement** so positions settle reliably even if the app is closed.
>
> **Supabase scheduled function** `fno-settle-expiries` (pg_cron / scheduled edge function), running
> after each F&O session close (and a catch-up run intraday):
> - Find all open `fno_positions`/legs whose `expiry` is today or past.
> - Settle each option at **intrinsic value** at that expiry's official close (CE: `max(0, close−K)`,
>   PE: `max(0, K−close)`), futures at the settlement/close price; use the same price-integrity path
>   as fills (server-sourced underlying close, never client).
> - Realize P&L into the F&O practice balance, write `paper_fno_trades` rows with reason
>   `expiry_settlement`, release any locked margin, and send the user a push/toast via the existing
>   `send-push` pattern summarizing settled P&L.
> - Be **idempotent** (safe to re-run; don't double-settle) and respect the **trading-holiday
>   calendar** so "expiry" resolves to the actual last trading day (e.g. NIFTY 10 Nov → 9 Nov for
>   Diwali Balipratipada). Read holidays from the DB table in Prompt 5.
>
> **Keep** the client auto-close as a fallback only; the cron is the source of truth.
>
> **Done when:** an open position left past expiry is settled server-side at the correct close,
> P&L realized, margin released, user notified — without the app being open — and re-running the job
> changes nothing.

---

## Prompt 5 — Admin on/off switches + editable lot sizes & holiday calendar (Phase 6)

> Make F&O operationally controllable from the existing **admin** area and move hardcoded F&O data
> into the **database**, so nothing needs an app release to change.
>
> **Feature flags (reuse `featureFlags.ts` + admin flags page):** expose togglable flags —
> `fno_enabled` (hide/show the whole F&O section), `fno_trading_kill` (block new orders, keep
> read-only chain), `fno_ai_enabled`, `fno_chain_poll_seconds`, `fno_margin_pct`. Surface them in the
> existing `AdminFlagsPage` so an admin can flip them live; the app reads them via `isFeatureEnabled`.
>
> **DB-driven instrument config:** create `fno_instruments` (symbol, name, kind, underlying_yahoo,
> lot_size, strike_step, tick_size, is_active) and load the F&O instrument list + **lot sizes** from
> it (seed with current values: NIFTY 65, BANKNIFTY 30, FINNIFTY 60, MIDCPNIFTY 120, SENSEX 20),
> mirroring how `watchlist_stocks` is DB-driven. Add a simple **admin editor** (like the other admin
> tables) to change lot sizes / strike steps / toggle instruments without a release.
>
> **DB-driven holiday calendar:** create `trading_holidays` (date, exchange, name, is_full_day) and
> read it in both expiry resolution (chain + builder) and the settlement cron (Prompt 4), so holiday
> expiry shifts are a data edit. Seed the current NSE/BSE holiday list; add an admin editor.
>
> **Done when:** an admin can disable F&O, flip the trading kill switch, change the chain poll
> interval and margin %, edit any lot size, and add a trading holiday — all from admin, reflected in
> the app with no redeploy — and the January-2026 lot sizes are seeded and marked for periodic review.

---

### Suggested order & testing
1. **Prompt 5 first** is also reasonable (gets flags + DB lot sizes in before the rest leans on
   them) — or keep the numeric order. 2 and 3 pair naturally (AI needs credits).
4. Test each on **mobile + desktop, light + dark**, signed in, with the market **open** where fills
   matter (limit/bracket, settlement). Keep new unit tests for premium/trigger/settlement maths.
