# F&O build pack — overview + UI/UX architecture (read first)

**Audience:** the Lovable builder. These files are prescriptive — implement and test exactly what's
written; don't redesign. Build in the phase order given. Everything is **paper-only**,
**server-priced** (the client never sends a fill price or writes a balance), and uses Algo Insight's
existing design system and backend. Do **not** copy any other app's visual design or code — this is
your own implementation of standard patterns.

## Files in this pack
- `00-OVERVIEW-and-UI-UX.md` — this file: the unified F&O page IA + shared rules.
- `01-GTT.md` — Good Till Triggered orders.
- `02-AMO.md` — After Market Orders.
- `03-CHART-REPLAY.md` — historical bar-replay trading.
- `04-LIVE-FILL.md` — live order-fill updates via Supabase Realtime.

## Reuse these existing pieces (do NOT rebuild)
- Design: `glass-card`, `glass-card-strong`, `glass-input`, `btn-gradient-primary`, `pill-chip`,
  tokens `text-gain` / `text-loss` / `text-warning` / `text-primary`; `DesktopLayout`, `TopBar`,
  `AppSelect`, `AnimatedNumber`, sonner `toast`, lucide icons. Light + dark. Mobile-first via `useIsMobile`.
- Backend: `supabase/functions/_shared/fno/*` (adapter, model, normalize, pipeline),
  `_shared/options/*` (math, chain, orders, orderWorker, quote, settlement, volatility, ledger),
  `_shared/replay/*` (engine, types, fixtures, access), `_shared/idempotency.ts`.
- Pricing: `options/math.ts` (`bsPrice`, `greeks`, `impliedVol`, `yearsTo`, `DEFAULT_RATE`).
- Config/flags: `featureFlags.ts` (`isFeatureEnabled`), `fno_instrument_specs` (lot sizes), `trading_holidays`.

## Hard data constraints (do not fake)
- **No open-interest feed.** So **OI, OI-change, PCR, and Max Pain cannot be shown with real values.**
  Render those cells/stats only when the data adapter actually returns OI; otherwise show a muted
  "OI · PCR · Max Pain unavailable" line. **Never invent OI/PCR/Max Pain numbers.**
- **Replay uses the dataset's data.** Real past-day replay needs the historical ingestion in
  `03-CHART-REPLAY.md`. Until a date has a real dataset, label the session "Synthetic sample".

---

## Unified F&O page — information architecture (the redesign)

Replace the current split (a separate "Futures Replay" silo + a separate live page) with **one F&O
screen** that has tabs. Route: `/fno` (redirect old `/fno/:kind`, `/fno/market` here).

```
/fno
└─ <FnoPage>  (DesktopLayout + TopBar on mobile)
   ├─ Header (sticky):
   │   • Instrument picker (AppSelect, searchable) — grouped "Indices" / "Stocks"
   │   • Spot LTP + day change% (AnimatedNumber, text-gain/loss)
   │   • Badges: lot size · current expiry · "Market open/closed" · IV source
   ├─ Tab bar (pill-chip):  Chain | Futures | Positions | Orders | Strategy | Replay
   └─ Tab panels:
       Chain     → <OptionChainTable>      (industry-standard layout, below)
       Futures   → <FuturesPanel>          (expiry contracts + basis + Buy/Sell)
       Positions → <FnoPositions>          (MTM + net greeks + square-off; live via Realtime)
       Orders    → <FnoOrders>             (open limit/bracket/GTT/AMO; cancel/modify; live)
       Strategy  → <OptionStrategyBuilder> (multi-leg + payoff; keep)
       Replay    → <ReplayWorkspace>       (see 03-CHART-REPLAY.md)
   └─ <FnoTradeSheet> (bottom sheet) — shared order ticket, opened from Chain/Futures/Positions
```

### Shared order ticket `<FnoTradeSheet>` (bottom sheet)
One component used everywhere an order is placed. Segmented **order-type** control:
`Market | Limit | Bracket | GTT | AMO` (GTT/AMO per `01`/`02`). Common fields: side (Buy/Sell
segmented, green/red), **lots stepper** (× lot size → shows units), live premium, order value,
estimated margin (for sell), available cash, charges estimate, Confirm (btn-gradient-primary).
Market-hours aware (reuse `tradePriceSafety`): outside hours, default to AMO (see `02`).

### Option chain layout (industry-standard formatting — your styling)
Grid, Calls on the left, Puts on the right, strikes down the centre:
```
 OI(L) | Chg% | LTP  ||  STRIKE  ||  LTP | Chg% | OI(L)
  CE  …                                        … PE
```
- **ATM row** highlighted (`glass-card-strong`) with a spot-marker line across it; **ITM** cells
  shaded (`bg-gain/5` for ITM calls, `bg-loss/5` for ITM puts).
- **Header strip:** spot + day change; **PCR**, **Max Pain**, and a **CE/PE total-OI sentiment bar**
  — *rendered only if the adapter returns OI; otherwise hidden with the "unavailable" note.*
- Controls: expiry pills (weekly/monthly), strike-range filter (±N around ATM), "Calls only /
  Puts only / both" toggle.
- Premiums = Black-Scholes at the current context (live snapshot, or the replay cursor bar in replay).
- Mobile: hide OI columns first (`hidden sm:table-cell`); tap any LTP cell → opens `<FnoTradeSheet>`.
- Perf: windowed rows, memoized, poll on the freshness policy (tiered free/pro via flags).

### How the 4 features slot into this IA
| Feature | Where it lives in the UI |
|---|---|
| GTT | an order type in `<FnoTradeSheet>` + rows in the **Orders** tab (`01-GTT.md`) |
| AMO | an order type in `<FnoTradeSheet>` (shown when market closed) + **Orders** tab (`02-AMO.md`) |
| Chart replay | the **Replay** tab `<ReplayWorkspace>` (`03-CHART-REPLAY.md`) |
| Live fill | how **Positions** + **Orders** rows update (Realtime), app-wide (`04-LIVE-FILL.md`) |

## Build order (phases across the whole pack)
1. **UI/UX shell** — unify into `<FnoPage>` with the tab bar + shared `<FnoTradeSheet>`; migrate the
   existing Chain/Futures/Positions/Strategy/Replay into tabs; add the **Orders** tab. (This file.)
2. **Live fill** (`04`) — switch Positions/Orders to Realtime; it underpins everything else's UX.
3. **GTT** (`01`) and **AMO** (`02`) — order types + Orders-tab rows + their crons.
4. **Chart replay** (`03`) — polish the workspace + add the historical dataset pipeline.

## Global acceptance checks (every phase)
- Builds with no TypeScript errors; existing F&O/replay tests still pass.
- Works on mobile + desktop, light + dark; no horizontal scroll.
- Server prices every fill; no client-sent prices/balances.
- OI/PCR/Max Pain never show fabricated values.
- Nothing regresses the existing option chain, strategy builder, or replay engine.
