# Multi-Chart Comparison (Split Screen)

## Goal
On `/charts`, let the user compare two charts side-by-side (or stacked on portrait mobile), each pane independently selecting its own symbol and timeframe. Mode (stocks/crypto) is shared. Existing single-chart flow stays the default.

## UX

- New **Compare** toggle in the top header (next to the symbol pill / fullscreen button).
- When ON:
  - On portrait phone (≤640px wide) → **stacked vertically** (top pane / bottom pane).
  - On landscape & wider screens → **side-by-side**.
  - Each pane gets its own compact header strip showing: symbol pill (tap to open the same search dropdown, scoped to that pane) + timeframe selector.
  - A small "X" on Pane 2 returns to single chart.
- When OFF (default): current behavior unchanged.

## Technical Plan

### 1. TradingChart / CryptoChart — accept overrides (small, additive)
Add optional props that, when provided, replace the store reads:
- `symbolOverride?: string`
- `timeframeOverride?: string`
- `marketRegionOverride?: 'IN' | 'US'` (TradingChart only)
- `intervalOverride?: string` (CryptoChart only)
- `onTimeframeChange?: (tf: string) => void` — so the in-chart timeframe buttons update local state instead of the store

Internally:
```ts
const symbol = symbolOverride ?? storeSymbol;
const timeframe = timeframeOverride ?? storeTimeframe;
const setTf = onTimeframeChange ?? setStoreTimeframe;
```
Drawings/alerts already key off `symbol`, so they continue to work per-pane.

### 2. ChartsPage — pane state
Add:
```ts
const [compareOn, setCompareOn] = useState(false);
const [pane2Symbol, setPane2Symbol] = useState<string>(/* sensible default per mode */);
const [pane2Tf, setPane2Tf] = useState<string>(activeTf);
const [pane2Region, setPane2Region] = useState<'IN'|'US'>(marketRegion);
const [pane2Pair, setPane2Pair] = useState<string>(selectedPair);
const [pane2Interval, setPane2Interval] = useState<string>(selectedInterval);
const [searchTarget, setSearchTarget] = useState<1 | 2>(1); // which pane the dropdown writes to
```
The existing search dropdown already exists — repurpose it to accept `searchTarget` so picking a stock/pair updates pane 1 OR pane 2.

### 3. Layout
Wrap the chart area:
```tsx
<div className={cn(
  'flex-1 min-h-0 flex',
  compareOn
    ? (isPhonePortrait ? 'flex-col divide-y divide-border/40' : 'flex-row divide-x divide-border/40')
    : 'flex-col'
)}>
  <Pane index={1} ... />
  {compareOn && <Pane index={2} ... />}
</div>
```
Each `Pane` renders a tiny header (symbol pill + tf strip + close-on-pane-2) above `<TradingChart .../>` or `<CryptoChart .../>` with the override props.

### 4. Things to keep working
- Fullscreen toggle: applies to whole grid (both panes scale).
- Drawings: each pane's symbol gets its own drawings via existing `useChartDrawings(symbol)` keying.
- Indicators / AI overlays: per-pane (since TradingChart already scopes them by symbol).
- AlgoBot is already hidden on /charts (prior fix).
- Bottom mobile-nav inset spacer applies to the whole container, not per-pane.

### 5. Out of scope (call out, not building)
- Synchronizing crosshair between panes.
- Mixing stock + crypto in different panes (mode stays shared — keeps complexity manageable).
- More than 2 panes / saving compare layouts.

## Files to change
- `src/components/TradingChart.tsx` — add override props (~10 lines).
- `src/components/CryptoChart.tsx` — add override props (~10 lines).
- `src/pages/ChartsPage.tsx` — compare state, second symbol search, split layout, second pane render.

## Risk
Low: overrides are opt-in, so single-chart users see no change. Largest surface area is `ChartsPage` layout.
