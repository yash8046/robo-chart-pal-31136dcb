# Sell Order — Redesign + Logic Audit

This is a large task split into two tracks. I'll ask you to confirm scope before implementing, because the audit track touches server-side execution, cron, and notifications — I want to change only what's actually broken, not rewrite working systems.

---

## Track A — UI Redesign (SipSellDialog.tsx)

Full rewrite of `src/components/sip/SipSellDialog.tsx`. Behavior preserved, visuals rebuilt.

**New structure**

```text
┌───────────────────────────────────────────┐
│  Sell AXISBANK                            │
│  3.8791 units available                   │
├───────────────────────────────────────────┤
│  [Market ₹1328.50] [Avg ₹1288.70] [+₹153 (+3.07%)]   ← chip row
├───────────────────────────────────────────┤
│  QUANTITY                                 │
│   ┌─────────────────────────────────┐     │
│   │   0.0000                        │     │  ← large auto-focus input, no spinners
│   └─────────────────────────────────┘     │
│   ( 25% ) ( 50% ) ( 75% ) ( Max )         │  ← animated pills
│   Remaining after sell: 2.8791            │  ← only shows once qty > 0
├───────────────────────────────────────────┤
│  PRICE                                    │
│   Market open  → "Market Price ₹1328.50"  │
│   Market closed→ Limit Price input        │
├───────────────────────────────────────────┤
│  Estimated Proceeds        ₹5,153         │
│  Estimated Profit          +₹153 (+3.07%) │  ← green only when profit
│                                           │
│  ▸ View details                           │  ← expands: FIFO cost basis,
│                                             remaining units/invested/unrealized
├───────────────────────────────────────────┤
│         [  Review Order  ]                │  ← single primary CTA
└───────────────────────────────────────────┘
```

**Design tokens (all via existing semantic vars)**
- 20px rounded outer sheet, 16px inner cards
- Chips: `bg-muted/40`, no borders, 12px radius
- Pills: `bg-card/60`, active = `bg-primary/15 text-primary` with scale spring
- Only P/L uses `text-gain` (green) or `text-loss` (red); everything else `text-foreground`/`text-muted-foreground`
- Divider = `border-border/40` hairline, not full cards-in-cards
- Framer-motion (already in deps) for pill selection, profit number tween, details expand
- Haptics via existing `@/lib/haptics` on Review + Place
- Auto-focus quantity input on open
- Skeleton (shimmer div) while `useSipFifoPreview` is loading

**Confirm stage**: compact — symbol, qty, price, proceeds, profit, market status, Place button.
**Success stage**: check icon + one line + realized P/L.

Queued-orders list + cancel is preserved but restyled as inline chips at bottom.

---

## Track B — Logic Audit (report + surgical fixes only)

I'll read the following files and produce a written audit table before touching code:

- `supabase/functions/sip-cron/*` — SIP execution scheduler
- `supabase/functions/_shared/tradingCalendar.ts` — holidays / next-trading-day
- `src/lib/sipSchedule.ts` — client `isMarketOpenNow`
- `src/hooks/useSipData.ts` — `useSellSipUnits`, `useQueueSipSell`, `useSipSellOrders`, `useSipFifoPreview`
- Whatever RPC/edge function actually performs FIFO sell (`sell_sip_units` or similar)
- Notification wiring for sell fills (`notify-*` functions, `_shared/notify-*.ts`)

**Audit deliverable** (posted back to you as a table):

| # | Concern | Current behavior | Verdict | Proposed fix |
|---|---|---|---|---|
| 1 | IN market hours gate | | | |
| 2 | US market hours gate | | | |
| 3 | Crypto immediate exec | | | |
| 4 | SIP → auto region routing | | | |
| 5 | NSE/NYSE holiday queueing | | | |
| 6 | Status flow (queued→pending→executing→executed) | | | |
| 7 | Notifications (exactly-once, dedupe) | | | |
| 8 | FIFO cost basis + realized P/L | | | |
| 9 | Portfolio refresh (invalidations) | | | |
| 10 | Edge cases (100%, dust, offline, restart, rapid taps) | | | |

Only after you approve the audit will I ship fixes for the rows marked broken. I will NOT rewrite working code just to reformat it.

---

## Suggested execution order

1. **Now** — I ship Track A (UI redesign only). Fast, low-risk, visible immediately.
2. **Next turn** — I post the Track B audit table.
3. **Turn after** — You pick which audit rows to fix; I ship those.

---

## One question before I start

**Do you want me to proceed exactly like this (redesign now, audit next turn), or ship redesign + full audit fixes in one big pass?** The "one big pass" version will be much longer, will touch edge functions + migrations, and may need OTP re-auth for you if RPCs change signatures.
