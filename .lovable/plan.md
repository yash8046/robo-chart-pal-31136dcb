# Chart Indicators v2 — TradingView-grade library

## What ships

**30+ indicators across 5 categories** (Fibonacci Retr/Ext are already chart drawing tools; Volume Profile skipped — needs custom canvas pane, out of scope for this pass):

- **Trend:** SMA, EMA, WMA, HMA, VWMA, Supertrend, Ichimoku Cloud, Parabolic SAR
- **Momentum:** RSI, Stochastic RSI, MACD, Stochastic, CCI, Momentum, ROC, Williams %R
- **Volume:** Volume*, OBV, VWAP, A/D Line, MFI, Chaikin Money Flow  *(Volume is always on; library exposes it as toggleable too)*
- **Volatility:** Bollinger Bands, Keltner Channels, Donchian Channels, ATR
- **Advanced:** ADX/DMI, Aroon, Pivot Points (daily), Linear Regression, Standard Deviation, Elder Ray

## UX

- **One "Indicators" modal** — already exists, fully redesigned:
  - Sticky search
  - Tabs: **Favorites · Recent · All · Trend · Momentum · Volume · Volatility · Advanced**
  - ★ on each row toggles favorite
  - Adding any indicator pushes it to "Recent" (capped 8)
  - "Active" list at bottom with **inline period/length editor** + remove
- Mobile portrait: stacked layout (already works), desktop/landscape: split list+active panel
- No new chart toolbar buttons — same single Indicators entry point

## Architecture

```
src/lib/
  indicatorLibrary.ts    # NEW — catalog: id, label, category, params schema, defaults, pane, color
  extendedIndicators.ts  # NEW — all new calc functions (WMA, HMA, Supertrend, Ichimoku, PSAR, StochRSI, …)
  technicalIndicators.ts # UNCHANGED — keeps signal engine stable
src/hooks/
  useChartIndicators.ts  # REWRITE — params object, favorites + recent (localStorage, per-user)
src/components/
  IndicatorManagerModal.tsx  # REWRITE — favorites/recent/tabs/inline settings
  TradingChart.tsx           # PATCH indicator effect only — library-driven renderer, separate panes for oscillators
```

`IndicatorConfig` becomes:
```ts
{ id, type: string, params: Record<string, number>, color: string }
```
Backward compatible — existing 6 types map cleanly to library entries.

## Rendering

- One renderer per indicator in a `renderers` map keyed by type.
- Oscillators (RSI, StochRSI, Stoch, MACD, CCI, Momentum, ROC, Williams%R, MFI, CMF, ADX, Aroon, ElderRay, StdDev) get **dedicated priceScaleId** so they share separate bottom panes when stacked.
- Price-overlay indicators (MAs, BB, Keltner, Donchian, Supertrend, Ichimoku, PSAR, Pivots, LinReg) draw on main scale.
- Each calc runs only when the indicator is added (lazy). Calcs are pure & cheap.

## Out of scope
- Volume Profile (needs custom canvas histogram overlay — separate task)
- Fibonacci tools (already in ChartDrawingTools as drawing primitives)
- Saving indicator presets server-side (localStorage only for now)
