# Anchored VWAP — Implementation Spec (v1)

Status: build spec. Module inside the Charts page, alongside SMC and Liquidity Sweep.
Audience: Lovable agent (build directly), quant/product reviewers.

---

## 1. Feature Overview

**User-facing name:** Anchored VWAP
**Beginner subtitle:** "See the average price traders have paid since a key moment."
**Lives at:** Charts → Bottom Toolbar → **AVWAP** button (new dock item, between **SMC** and **Indicators**).
**Purpose:** Plot up to 3 VWAP lines, each starting from a user-chosen anchor candle, so beginners can see whether buyers/sellers since that moment are in profit.

**Out of scope (v1):** Manual tap-to-place (picker only), earnings/corp-action anchors (no data feed). Both documented in §14.

**Coexists with** all existing indicators (EMA/SMA/BB/RSI/etc.), SMC overlays, and Liquidity Sweep. Renders on top via separate `LineSeries` per anchor + one anchor marker per line.

---

## 2. Anchor Type Logic

| Anchor | Detection | Beginner blurb | When to use |
|---|---|---|---|
| **Today's Open** | First candle whose timestamp falls inside today's session. Stocks (`isIndianYahooSymbol`) → NSE 09:15 IST; US stocks → 09:30 ET; crypto (Binance) → 00:00 UTC. Uses `todayMarketSessionUtcSec(region)` + the candle array — no new data fetch. | "Average price paid since today's open." | Intraday bias. |
| **Yesterday's Open** | Same logic, prior trading day. | "Average price for the prior session." | Compare today's tape vs yesterday's. |
| **Last Swing High** | `detectStrictSwings(candles, 3)` from `smcSweepPipeline` (exported for reuse) → most recent `kind:'high'` whose index ≤ `len - 3 - 1` (confirmed). | "Average price since the recent top." | Are top-sellers in profit? |
| **Last Swing Low** | Same, `kind:'low'`. | "Average price since the recent bottom." | Are bottom-buyers in profit? |
| **Custom** | Scrollable list of the last 200 visible candles (timestamp + close); user taps one. No chart-tap gesture. | — | Anything the auto anchors miss. |

**Pure math** (in `src/lib/anchoredVwap.ts`):

```
calculateAnchoredVWAP(candles, anchorIndex):
  cumPV = 0, cumV = 0, out = []
  for i in [anchorIndex .. candles.length-1]:
    tp = (high + low + close) / 3
    v  = volume ?? 0  (fallback: treat as 1 when entire series has no volume)
    cumPV += tp * v
    cumV  += v
    out.push({ time, value: cumV > 0 ? cumPV / cumV : tp })
  return out
```

No daily reset, no look-ahead. Pure, synchronous, O(n) per anchor.

---

## 3. User Flow

```
Bottom Toolbar
  └─ AVWAP  ← new button (Anchor icon)
      Opens bottom sheet:

      [ Quick Anchors ]
        • Today's Open       (one tap → adds line)
        • Yesterday's Open
        • Last Swing High
        • Last Swing Low

      [ Custom Anchor ]
        Scrollable candle picker (date · time · close), last 200 bars.

      [ Active Anchors ]   (0..3)
        ● Color swatch · "Swing Low — 18 Jun 10:30" · ₹2,348.50 · [×]
        ● Color swatch · "Today's Open"             · ₹2,361.20 · [×]

      [ Settings ]
        Max anchors (1–3), Line style, Show anchor labels,
        Auto-remove session anchors on new session.
```

Tapping a quick anchor that's already plotted → removes it (toggle). Adding when at cap → toast: "Max 3 anchored VWAPs — remove one first."

---

## 4. Chart Overlay Design

All rendering uses **lightweight-charts** primitives — no HTML overlays.

### 4.1 VWAP line — `chart.addSeries(LineSeries)` per anchor
- Colors (assigned in order, distinct from EMA/SMA/BB/SMC):
  1. `hsl(270 80% 65%)` — violet
  2. `hsl(38 92% 58%)` — amber
  3. `hsl(190 85% 55%)` — cyan
- Line style: solid (default), user-toggleable to dashed. `lineWidth: 2`.
- `lastValueVisible: true`, `priceLineVisible: false`, `title: "AVWAP · {anchorLabel}"`.
- Recomputed only when `(candles identity, anchor list)` changes.

### 4.2 Anchor marker — `createSeriesMarkers(candleSeries)`
- Shape: `'circle'` `position: 'inBar'`, color matches its line, `text: "⚓ {short label}"` (e.g. `⚓ Swing Lo`).
- Distinct from SMC markers (which are arrows/triangles), distinct from sweep markers (arrowUp/Down + LS label).

### 4.3 Multi-line readability
- Hard cap at 3 simultaneous lines (configurable 1–3).
- When `> 2` active **and** SMC enabled, auto-shorten anchor labels to letter codes (`TO`/`YO`/`SH`/`SL`/`C1`).
- Tap any active anchor row in the sheet → that line stays full opacity, others drop to 40% (focus mode), 4s timeout.

---

## 5. Signal Card / Info Panel

Trigger: tap the anchor marker (`subscribeCrosshairMove` hit-test within 18px of marker time/price). Renders bottom sheet:

1. Header: color dot · `Anchored VWAP` · close ×.
2. **Anchor:** type + exact timestamp (formatted via `formatIstFull`) + anchor price.
3. **Current VWAP:** ₹X (or $X for US, INR-converted per app convention).
4. **Distance:** `+2.3%` (price above) or `−1.1%` (price below). Big colored number.
5. **Interpretation** (plain language, observational only):
   - Above: "Price is 2.3% above this VWAP — on average, buyers since this anchor are in profit. This level may act as **support** on a pullback."
   - Below: "Price is 1.1% below this VWAP — on average, buyers since this anchor are underwater. This level may act as **resistance** on a bounce."
   - Tagged "AI Insight • Observational" footer. No buy/sell/targets.
6. "What is Anchored VWAP?" → opens Learn drawer.

---

## 6. Learn Section

Add to `tradingEducation.ts` under key `anchored_vwap` (plus subsidiary `vwap_anchor_session`, `vwap_anchor_swing`, `vwap_mistakes`, `vwap_pro_usage`). Each entry uses the existing `{term, definition, whyItMatters, commonMistake, proTip}` schema.

Cards (≤180 words each, beginner tone, consistent with SMC/Sweep voice):
1. **What is VWAP?** — average price weighted by volume.
2. **Why "Anchored"?** — diff from session VWAP: you choose the start.
3. **Anchored VWAP as Support/Resistance** — pullback retests.
4. **Common Anchor Points Pros Use** — session opens, swing highs/lows, earnings (note "earnings coming soon"), gap days.
5. **Common Mistakes** — too many lines, anchoring noise, ignoring volume gaps.

Surfaced inside the AVWAP sheet ("Learn" pill) and linked from each Signal Card.

---

## 7. Settings (persisted in `localStorage`, key `algo.avwap.settings.v1`)

| Setting | Type | Default | Plain explanation |
|---|---|---|---|
| Max simultaneous anchors | 1–3 | 3 | "Too many lines clutter the chart." |
| Line style | solid \| dashed | solid | "Dashed makes the AVWAP look different from indicators." |
| Show anchor labels | toggle | on | "Hide the ⚓ labels for a cleaner chart." |
| Auto-remove session anchors on new session | toggle | on | "Yesterday's session anchors clear when a new day starts." |

Active anchors themselves persist per-symbol in `algo.avwap.anchors.v1.{symbol}` (max 3, oldest dropped on add).

---

## 8. Performance

- O(n) single pass per anchor, ≤ 1,000 candles. Memoize by `(candleArrayIdentity, anchorIndex)` — recompute only when these change. Up to 3 anchors → ≤ 3,000 ops on candle change. No worker needed.
- Recompute triggers: candle array reference changes (symbol/timeframe switch, new live bar) OR anchor list mutates. **Never** on pan/zoom.
- Cleanup: removing an anchor calls `chart.removeSeries(line)` + `markers.setMarkers(rest)`; symbol switch clears the whole renderer store.

---

## 9. Empty & Edge States

| State | UI |
|---|---|
| No swing detected (e.g. very flat or very short series) | Anchor row disabled, subtitle: "No confirmed swing in the visible range. Try a session anchor." |
| Anchor out of loaded range (after panning back to earlier history doesn't apply — anchor lives in candle array; if user changes timeframe and the array no longer contains that timestamp, anchor is auto-dropped with toast "Anchor outside data range"). | toast |
| At max (3) → tapping a 4th | toast: "Max 3 anchored VWAPs — remove one to add another." |
| Loading / computing | Sheet shows skeleton chips (200ms max — compute is sync, this is just a perceived-loading shield). |
| Volume missing entire series | Falls back to equal-weight VWAP (= SMA of typical price); subtitle in card: "No volume data — using equal weighting." |

---

## 10. Analytics (`productAnalytics.ts`)

| Event | Properties |
|---|---|
| `avwap_anchor_added` | symbol, tf, anchorType, anchorTime |
| `avwap_anchor_removed` | symbol, tf, anchorType |
| `avwap_quick_used` | symbol, tf, anchorType |
| `avwap_custom_used` | symbol, tf, anchorTime |
| `avwap_card_opened` | symbol, tf, anchorType, distancePct |
| `avwap_learn_viewed` | cardId |
| `avwap_settings_changed` | field, oldValue, newValue |

---

## 11. Success Metrics

- **Adoption:** % of Charts sessions with ≥ 1 anchor added (target 20% d30).
- **Engagement:** avg anchors / chart session (target ≥ 1.4), most-used anchor type histogram.
- **Retention:** d7 retention delta for AVWAP users vs not (target +3 pp).
- **Learning:** Learn card view rate among adopters (target 25%).

---

## 12. Edge Cases

1. First N + last N candles have no swings → swing options disabled.
2. Volume = 0 on first anchor bar → still safe (fallback `cumV → tp`).
3. Symbol switch → anchors load from `algo.avwap.anchors.v1.{symbol}`, renderer wipes stale series first.
4. Live bar updates → recompute only the *last* point of every line; cheaper than full pass when only the tip changes (v1 may simply re-run full pass — still trivially cheap).
5. Replay/bar-replay mode → renderer reads the truncated candle slice the chart already uses; anchorIndex remains valid because it indexes the original array — clamp to slice length.
6. Theme switch → line colors are HSL CSS tokens; primitive reads on next draw.

---

## 13. Build Checklist (Lovable)

- [x] `src/lib/anchoredVwap.ts` — pure `calculateAnchoredVWAP`, anchor finders (`findSessionOpenIndex`, `findPrevSessionOpenIndex`, `findLastSwingIndex`), settings & instance storage helpers.
- [x] Export `detectStrictSwings` from `src/lib/smcSweepPipeline.ts` so anchored VWAP reuses (does not re-implement) swing detection.
- [x] `src/lib/anchoredVwapRenderer.ts` — `syncAnchoredVwap(chart, candleSeries, candles, instances, settings, store)` + `clearAnchoredVwap`.
- [x] `src/hooks/useAnchoredVwap.ts` — per-symbol instances state, settings state, add/remove/clear.
- [x] `src/components/AnchoredVwapSheet.tsx` — bottom sheet with Quick / Custom / Active / Settings sections + Learn pill.
- [x] `src/hooks/useDockOrder.ts` — add `'avwap'` id (placed after `'smc'`, before `'indicators'`).
- [x] `src/components/BottomToolDock.tsx` — render new item (Anchor icon), pass `onOpenAvwap` + `avwapActive` props.
- [x] `src/components/TradingChart.tsx` — wire hook, renderer, sheet.
- [x] `src/components/CryptoChart.tsx` — same wiring.
- [x] `src/lib/tradingEducation.ts` — add `anchored_vwap` + sub-entries.
- [ ] QA pass: NIFTY 50 1m/15m/1H/1D, AAPL 1H/1D, BTCUSDT 5m/1H/1D — verify line continuity, anchor marker placement, session boundaries, swing reuse.

---

## 14. Future Enhancements (v2+)

- **Tap-to-place anchor** on the chart (gesture handler + nearest-candle snap).
- **Earnings anchor** — requires earnings calendar data source (not in app today).
- **Standard deviation bands** around each AVWAP (±1σ / ±2σ).
- **Cross-anchor alerts** (price crossing AVWAP line).
- **Multi-timeframe anchored VWAP** (e.g. always show "1D today-open AVWAP" while looking at 5m).
