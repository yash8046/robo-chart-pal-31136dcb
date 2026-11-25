# Algo Insight — Futures & Options page · Lovable build spec

This document is a **paste-ready Lovable prompt** plus a detailed engineering spec to add a
**Futures & Options (F&O)** section to Algo Insight. It is written to match the existing
codebase 1:1 — same design system, same paper-trading model, same conventions — so the new
page feels native to the app rather than bolted on.

> **How to use it:** Paste **Part 1** into Lovable as the build instruction. Keep **Part 2–4**
> open as the reference Lovable (and you) can consult while building. Build in the phases in
> Part 5 so each piece is testable.

---

## Part 1 — The prompt to paste into Lovable

**Context — this is an existing app. Reuse, don't reinvent.**

You are extending **Algo Insight**, a React + TypeScript + Vite + Tailwind + shadcn/ui app,
packaged for web and native (Capacitor). It is a **paper-trading / market-research product only**
— no real orders, no broker credentials, not investment advice. Backend is **Supabase**
(Postgres + RPC + edge functions). State is **Zustand** with `persist`. Charts use
**lightweight-charts**. Server state uses **@tanstack/react-query**. i18n uses **react-i18next**.

Add a new **Futures & Options** experience. It must reuse the app's existing systems exactly:

- **Design system (do not introduce new colors):** use the semantic HSL tokens already defined
  in `src/index.css` / `tailwind.config.ts` — `bg-background`, `text-foreground`,
  `text-muted-foreground`, `text-primary` (teal `172 66%`), `text-gain` (green), `text-loss`
  (red), `text-warning` (amber), and the utility classes already in use: `glass-card`,
  `glass-card-strong`, `glass-input`, `btn-gradient-primary`, `pill-chip` / `pill-chip-active`,
  `glow-primary`, `animate-fade-in`, `scrollbar-thin`. Support **light and dark** themes (dark is
  pure black). Mono numbers use the existing `font-mono`. Match the rounded-2xl glassy card look
  of `StrategyBuilderPage`.
- **Layout:** wrap pages in `DesktopLayout`; show `TopBar` on mobile; respect `useIsMobile()` for
  mobile-first layouts; register the route with the existing `lazyWithRetry` pattern in
  `src/App.tsx` and add it to the bottom dock / desktop sidebar the same way Crypto and Strategy
  Builder are registered.
- **Paper trading:** mirror the existing `src/stores/tradingStore.ts` model exactly (balance /
  lockedBalance / initialBalance, `Position`, `Trade`, `LimitOrder`, `OrderStatus`, market/limit/
  bracket orders, the `paperTrade` edge function + `place_limit_*` / `cancel_limit_order` RPC
  pattern, persistence via `zustand/persist`, `portfolio-balance-updated` CustomEvent). Create a
  **parallel `fnoStore`** for derivatives instead of overloading the equity store.
- **Monetization & gamification:** gate expensive actions (AI, strategy analyze) with the existing
  `useRewardedAd(...)` + credits flow and `LowCreditsPopup` / `CreditConfirmPopup`; award XP /
  achievements via `useGamificationContext()` the same way `StrategyBuilderPage` does.
- **AI voice:** any AI output is **"Observations, never recommendations"** — BULLISH / BEARISH /
  NEUTRAL bias only, no targets, no buy/sell calls. Reuse the `nl-to-strategy` edge-function
  pattern for any AI generation.
- **Compliance:** show the app's standard disclaimer (paper trading, simulated funds, not SEBI/SEC
  registered, data may be delayed). No real-money language anywhere.

**Market-data rule (important):** The app has **no options data feed** (Yahoo/Binance don't carry
option chains). **Do not scrape NSE or any third-party option-chain API.** Instead, build the
chain **analytically**: take the live underlying price from the existing Yahoo path
(`fetchYahooFinanceData`), generate standard strikes and weekly/monthly expiries, and price each
option with **Black-Scholes** (European) using an IV input (start with a flat/VIX-style IV, allow
a simple skew). Compute greeks the same way. Expose this behind a `OptionChainProvider` interface
with one `computeChain()` implementation now, so a real market-data adapter can be dropped in
later without touching the UI.

**Build these features** (full detail in the spec that accompanies this prompt):

1. **F&O home / instrument picker** — index derivatives (NIFTY, BANKNIFTY, FINNIFTY, MIDCPNIFTY,
   SENSEX) and stock F&O; search; live underlying LTP + change; lot size + current expiry badge.
2. **Option chain** — strike ladder with CE (left) / PE (right), columns LTP, chg%, OI, OI chg,
   volume, IV, and greeks (δ θ); ATM row highlighted, ITM shading per side, spot marker line,
   expiry selector (weekly/monthly), strike-count / "near ATM" filter, tap a cell to open the
   trade ticket. Virtualized/perf-safe; polls every `N` seconds (config) like the equity live feed.
3. **Futures panel** — per-expiry futures LTP, basis vs spot, OI, lot size; buy/sell to a paper
   position.
4. **Trade ticket (bottom sheet)** — buy/sell, qty in **lots** (× lot size), market or limit,
   optional bracket SL/TP, live premium × lot × lots = order value, margin estimate for shorts,
   confirm → paper position. Mirror `CryptoTradeBottomSheet` / `CryptoTradePanel` UX.
5. **Positions / Open orders / History (F&O)** — per-leg premium, qty (lots), LTP, MTM P&L,
   greeks, square-off, net position greeks; open limit orders with cancel; trade history.
6. **Options Strategy Builder** — pick a template (Long/Short Call·Put, Bull/Bear Call·Put spread,
   Long/Short Straddle·Strangle, Iron Condor, Iron Butterfly, Covered-ish combos) or build legs
   manually; show **payoff diagram** (P&L vs underlying at expiry + T+0 line), **max profit / max
   loss / breakeven(s)**, **net premium / margin**, and **net greeks**; "Add to paper positions"
   executes all legs at once. Reuse the glass look, charts, and the AI-generate pattern.
7. **Greeks & payoff engine** — shared Black-Scholes lib (price, δ, γ, θ, ν, ρ, IV solve) used by
   chain, ticket, positions, and strategy payoff.

**Done when:** a user can open F&O, pick NIFTY, see a live-updating option chain, buy 1 lot of an
ATM call on paper, watch MTM update, build an Iron Condor and see its payoff + greeks, add it to
paper positions, and square everything off — all in the existing design language, on mobile and
desktop, light and dark, with credits/XP wired and the disclaimer shown.

*(End of paste-in prompt. The sections below are the detailed spec.)*

---

## Part 2 — Data model & stores

Create `src/stores/fnoStore.ts` mirroring `tradingStore.ts` conventions (Zustand + `persist`,
Supabase load/save, `portfolio-balance-updated` event, `requireAuth`, feature-flag kill switch).

```ts
export type OptionType = 'CE' | 'PE';
export type InstrumentKind = 'index' | 'stock';

export interface FnoInstrument {
  symbol: string;            // 'NIFTY', 'BANKNIFTY', 'RELIANCE'
  name: string;              // display name
  kind: InstrumentKind;
  underlyingYahoo: string;   // '^NSEI', '^NSEBANK', 'RELIANCE.NS' — reuse Yahoo path
  lotSize: number;           // 75, 35, ... (from config, see Part 4)
  tickSize: number;          // 0.05
  strikeStep: number;        // 50 (NIFTY), 100 (BANKNIFTY), per-instrument
  expiries: string[];        // ISO dates, weekly + monthly (computed)
}

export interface OptionQuote {
  strike: number;
  type: OptionType;
  ltp: number;               // premium (Black-Scholes)
  iv: number;                // implied vol used
  delta: number; gamma: number; theta: number; vega: number; rho: number;
  oi?: number; oiChange?: number; volume?: number;   // simulated/optional
  intrinsic: number; timeValue: number;
  moneyness: 'ITM' | 'ATM' | 'OTM';
}

export interface FnoLeg {
  id: string;
  instrument: string;        // 'NIFTY'
  kind: 'option' | 'future';
  optionType?: OptionType;   // for options
  strike?: number;           // for options
  expiry: string;            // ISO
  side: 'buy' | 'sell';
  lots: number;
  lotSize: number;
  entryPremium: number;      // per unit
  currentPremium: number;
  entryUnderlying: number;
}

export interface FnoPosition {
  id: string;
  legs: FnoLeg[];            // single-leg or multi-leg strategy
  strategyName?: string;     // 'Iron Condor' etc. (optional)
  openedAt: number;
  // derived: netPremium, mtm, net greeks
}

export interface FnoOrder {       // mirror LimitOrder/OrderStatus from tradingStore
  id: string; legs: FnoLeg[]; type: 'market' | 'limit' | 'bracket';
  limitPremium?: number; stopLoss?: number; target?: number;
  status: OrderStatus;      // reuse the existing union
  lockedAmount: number; createdAt: number;
}
```

**Supabase tables** (mirror the equity schema; add `market = 'fno'` where the existing tables use a
`market` discriminator, or create `paper_fno_positions`, `paper_fno_trades`, `fno_orders`). Reuse
`portfolio_balance` with `market='fno'` so cash is shared/segregated consistently with how
`stock` and `crypto` already work. Reuse the `paperTrade` edge function by adding actions
`fno_market`, `fno_close`, `fno_fill_order`, `fno_square_off` that compute premiums server-side
with the same Black-Scholes lib (price integrity: never trust client premiums for fills).

**Paper-trading maths**

- **Order value / premium paid (buy):** `premium × lotSize × lots`.
- **Margin (sell/short):** approximate SPAN+exposure — use a simple, documented heuristic
  (e.g. `max(underlying × lotSize × lots × marginPct, premium × lotSize × lots)`,
  `marginPct ≈ 0.12` for index, configurable). Lock it in `lockedBalance` exactly like
  `place_limit_*` locks cash today.
- **MTM:** `(currentPremium − entryPremium) × lotSize × lots × sign(side)` summed over legs.
- **Square-off:** reverse the legs at current computed premium; realize P&L into balance.
- **Expiry settlement:** on/after expiry, settle each option at intrinsic value
  (`max(0, spot−K)` for CE, `max(0, K−spot)` for PE), futures at spot; auto-close and realize P&L.
- **Charges:** extend the existing `calculateCharges` / `tradingCharges` lib with an F&O row
  (brokerage flat + STT on sell premium + exchange txn + GST + stamp) so P&L is realistic.

---

## Part 3 — Screens & components (match existing design language)

Put page(s) in `src/pages/` and components in `src/components/fno/`. Reuse `AppSelect`,
`Tooltip`, `AnimatedNumber`, `DesktopLayout`, `TopBar`, sonner `toast`, lucide icons.

### 3.1 `FnoPage.tsx` (route `/fno`)
- `TopBar` (mobile) inside `DesktopLayout`.
- **Instrument header:** `AppSelect` (searchable) of F&O instruments; shows live underlying LTP via
  `AnimatedNumber`, day change% in `text-gain`/`text-loss`, lot size + expiry `pill-chip`.
- **Tabs** (`@radix-ui/react-tabs`, styled as `pill-chip`): **Option Chain · Futures · Positions ·
  Strategy**.
- **Expiry selector:** horizontal scroll of `pill-chip` weekly/monthly expiries.

### 3.2 `OptionChainTable.tsx`
- Center column = strikes; **CE left, PE right** (standard Indian chain layout).
- Columns per side: **LTP, chg%, OI, OIΔ, Vol, IV, δ** (hide some on mobile via `hidden sm:table-cell`).
- **ATM** row: `glass-card-strong` highlight + spot marker line; **ITM** cells shaded
  (`bg-gain/5` CE-ITM, `bg-loss/5` PE-ITM); OTM default.
- Controls: strike-range filter (±N strikes around ATM), "all/weekly", refresh spinner.
- Poll every `fnoChainPollSeconds` (remote-config/feature-flag, default 3–5s) using react-query;
  pause when tab hidden.
- Tap a premium cell → open `FnoTradeSheet` prefilled (instrument, expiry, strike, type, side).
- Perf: cap rendered rows / windowing; memoize; reuse `scrollbar-thin`.

### 3.3 `FuturesPanel.tsx`
- Per expiry: futures LTP (spot + cost-of-carry estimate), **basis** (fut − spot), OI, lot size.
- Buy/Sell buttons → `FnoTradeSheet` in futures mode.

### 3.4 `FnoTradeSheet.tsx` (bottom sheet; mirror `CryptoTradeBottomSheet`)
- Header: instrument · expiry · strike · CE/PE (or FUT) · ATM badge.
- Buy/Sell segmented control (`btn-gradient-primary` active).
- **Qty in lots** stepper → shows `lots × lotSize = units`.
- Order type: Market / Limit (premium input `glass-input`) / Bracket (SL & Target premium).
- Live summary card: premium, order value, margin (if sell), available cash, charges estimate.
- Confirm → `fnoStore.execute(...)`; sonner toast; haptics (`@capacitor/haptics`) on native.
- Respect market hours via the existing `tradePriceSafety` helpers (queue as limit when closed,
  exactly like `executeTrade` does for stocks).

### 3.5 `FnoPositions.tsx` / `FnoOpenOrders.tsx` / `FnoTradeHistory.tsx`
- Mirror `CryptoPositions` / `CryptoOpenOrders` / `CryptoTradeHistory`.
- Position card: strategy name (if any), legs list (side · lots · strike · type · entry→LTP),
  **MTM P&L** (`text-gain`/`text-loss`, `AnimatedNumber`), **net greeks** row, Square-off button.
- Open orders: pending limit/bracket with Cancel (`cancel_limit_order` pattern).
- History: realized P&L per closed position, charges, timestamps; CSV export via existing `saveCSV`.

### 3.6 `OptionStrategyBuilder.tsx` (tab or route `/fno/strategy`)
- Reuse the `StrategyBuilderPage` visual grammar (glass sidebar + main, `SectionHeader`,
  `GlassMetricCard`, templates as `pill-chip`, sticky bottom action bar).
- **Templates:** Long Call, Long Put, Short Call, Short Put, Covered Call, Bull Call Spread,
  Bear Put Spread, Bull Put Spread, Bear Call Spread, Long/Short Straddle, Long/Short Strangle,
  Iron Condor, Iron Butterfly, Call/Put Ratio, Calendar (same-strike different expiry).
- **Leg editor:** add/remove legs (buy/sell · CE/PE/FUT · strike `AppSelect` · expiry · lots).
- **Payoff diagram:** P&L vs underlying across a strike range — expiry line + current-T line —
  rendered with `lightweight-charts` (LineSeries, zero line) or `recharts` AreaChart;
  green above zero, red below (reuse `--gain`/`--loss`).
- **Metric cards (`GlassMetricCard`):** Max Profit, Max Loss, Breakeven(s), Net Premium (debit/
  credit), Margin, Net δ/θ/ν, Risk:Reward, Probability-of-profit (from delta/IV).
- **AI generate** (optional): "Describe a view" → `nl-to-strategy`-style edge fn returns legs;
  gate with credits; label non-advisory.
- **"Add to paper positions":** executes all legs atomically as one `FnoPosition`.

### 3.7 AI Insight (optional, reuse existing pattern)
- An "Explain this chain / strategy" button (like `ExplainTradeButton`) returning BULLISH/BEARISH/
  NEUTRAL structural observations only. Credits-gated. Never prescriptive.

---

## Part 4 — Options maths & config

### 4.1 `src/lib/optionsMath.ts` (new, framework-free, unit-tested)
Black-Scholes European pricing + greeks + IV solver:

```ts
export function bsPrice(type: 'CE'|'PE', S: number, K: number, T: number, r: number, iv: number): number;
export function greeks(type: 'CE'|'PE', S: number, K: number, T: number, r: number, iv: number):
  { delta:number; gamma:number; theta:number; vega:number; rho:number };
export function impliedVol(type: 'CE'|'PE', price: number, S: number, K: number, T: number, r: number): number; // Newton/bisection
export function intrinsic(type: 'CE'|'PE', S: number, K: number): number;
// T in years = (expiryEndOfDayIST - now) / (365*24*3600*1000); r default ~0.065 (configurable)
```

### 4.2 `src/lib/optionChain.ts` — the provider
```ts
export interface OptionChainProvider {
  computeChain(inst: FnoInstrument, expiry: string, spot: number, opts?: { ivBase?: number; skew?: number }): OptionQuote[];
  listExpiries(inst: FnoInstrument, from?: Date): string[]; // weekly (Tue/Thu per segment) + monthly last-week
  genStrikes(spot: number, step: number, count: number): number[]; // ATM ± count*step, rounded to step
}
```
- Default `computeChain`: for each strike/side, `iv = ivBase ± skew*|strike-ATM|/ATM`, then `bsPrice`
  + `greeks`; `intrinsic`/`timeValue`; optional pseudo-OI/volume (deterministic hash of strike for
  stable UI — clearly marked simulated).
- `ivBase`: start from a constant per segment (e.g. 12–18%) or wire India VIX via Yahoo `^INDIAVIX`
  if available; otherwise configurable.
- **Adapter seam:** a real feed later implements the same interface; UI unchanged.

### 4.3 `src/config/fnoInstruments.ts`
Static config (editable), e.g. lot sizes & strike steps (verify current values before ship — SEBI/
exchange revise them):
```ts
export const FNO_INSTRUMENTS = [
  { symbol:'NIFTY',      name:'Nifty 50',        kind:'index', underlyingYahoo:'^NSEI',    lotSize:75,  strikeStep:50,  tickSize:0.05 },
  { symbol:'BANKNIFTY',  name:'Nifty Bank',      kind:'index', underlyingYahoo:'^NSEBANK', lotSize:35,  strikeStep:100, tickSize:0.05 },
  { symbol:'FINNIFTY',   name:'Nifty Fin',       kind:'index', underlyingYahoo:'NIFTY_FIN_SERVICE.NS', lotSize:65, strikeStep:50, tickSize:0.05 },
  { symbol:'MIDCPNIFTY', name:'Nifty Midcap',    kind:'index', underlyingYahoo:'^NSEMDCP50',lotSize:120, strikeStep:25, tickSize:0.05 },
  { symbol:'SENSEX',     name:'Sensex',          kind:'index', underlyingYahoo:'^BSESN',    lotSize:20,  strikeStep:100, tickSize:0.05 },
  // stock F&O: { symbol:'RELIANCE', ... underlyingYahoo:'RELIANCE.NS', lotSize:500, strikeStep:10 }
];
```
Store this in Supabase (`fno_instruments` table) so lot sizes can be updated without an app release,
mirroring how `watchlist_stocks` is DB-driven.

### 4.4 Remote config / feature flags (reuse `src/lib/featureFlags.ts`)
- `fno_enabled`, `fno_trading_kill`, `fno_chain_poll_seconds`, `fno_ai_enabled`, `fno_margin_pct`.

---

## Part 5 — Build phases (each independently testable)

1. **Maths core:** `optionsMath.ts` + `optionChain.ts` + unit tests (price/greeks sanity, put-call
   parity, IV round-trip). No UI.
2. **Read-only chain:** `/fno` route, instrument picker, expiry pills, `OptionChainTable` driven by
   live Yahoo spot + computed chain, polling. No trading yet.
3. **`fnoStore` + ticket:** paper buy/sell single options & futures; positions/MTM; square-off;
   Supabase persistence + `paperTrade` actions.
4. **Orders:** limit + bracket for F&O (reuse the limit-order watcher pattern & notifications).
5. **Strategy builder:** templates, leg editor, payoff chart, metric cards, "add to positions".
6. **Polish:** AI insight, credits/XP gating, i18n strings, haptics, light/dark QA, mobile layout,
   disclaimer, expiry auto-settlement cron (Supabase scheduled function).

---

## Part 6 — Guardrails (keep it Algo-Insight-correct)

- **Paper only.** No real orders, no broker/KYC, no real-money words. Keep the existing disclaimer
  component on the page footer and in the trade sheet.
- **AI = observations, never advice.** No targets, no "buy/sell this strike."
- **Don't scrape** NSE/BSE/third-party option-chain endpoints; compute locally (Part 4). If a real
  feed is added later, it must be properly licensed and go behind the `OptionChainProvider` seam.
- **Server prices fills.** The edge function recomputes premiums; the client never dictates fill
  price (same integrity rule the equity `paperTrade` path follows).
- **Reuse, match, don't fork the design.** Every new surface uses the existing tokens, glass
  utilities, `AppSelect`, charts, toasts, and layout so it is visually indistinguishable from the
  Crypto and Strategy Builder pages.
- **Verify lot sizes / expiry rules** against current exchange circulars before release; keep them
  DB-driven so they can be corrected without an app update.
