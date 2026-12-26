# Drawing tools and indicators

Valid for the charts of shares, crypto, F&O and replay. They share one drawing layer, one tool list and one indicator renderer.

## Drawings

| File | Task |
|---|---|
| `src/lib/drawings/tools.ts` | The list of tools: number of points, freehand or open line, text, letters at the points, colour |
| `src/lib/drawings/shapes.ts` | Turns the points of a drawing into lines, areas, ellipses and texts, and measures how far a finger is from them |
| `src/lib/drawings/timeAxis.ts` | Where a moment lies on the chart, also between two candles and in the empty space |
| `src/lib/drawings/history.ts` | Load, save, undo, redo |
| `src/lib/chartPrimitives/drawingsPrimitive.ts` | Paints the shapes as part of the chart (series primitive) |
| `src/components/ChartOverlay.tsx` | Touch, mouse and keyboard: place, select, move, change a point, two fingers for the chart |
| `src/hooks/useChartDrawings.ts` | Drawings of one symbol, saved on the device |

**Rules**

- The chart paints the drawings in the same frame as the candles. A canvas above the chart lagged behind, and on the F&O and replay charts it lay *below* the chart's own layers: invisible and without touch.
- A transparent layer lies above the chart only while a tool is active or a drawing is chosen. Otherwise the chart gets every touch.
- Never ask the chart library for the place of a time directly. It knows only times that have a candle; a drawing made at 5 minutes vanished on the daily chart. Use `timeAxis()`.
- While a finger moves, only the chart repaints. React and the storage hear of it once, at the end. That is one undo step.
- A new tool needs a line in `TOOLS` and a case in `shapesOf()`. `src/test/drawingTools.test.ts` fails when one is missing.

**How a tool is placed**

| Kind | How |
|---|---|
| One point (horizontal line, flag, text) | Tap |
| Two points (trend line, rectangle, Fibonacci) | Drag, or tap twice |
| Three or more points (channel, pitchfork, harmonic, Elliott) | Drag or tap the first two, then tap each further point. A bar says which one is next |
| Polyline, path | Tap each point; tap the last one again or press Done |
| Pen, brush, highlighter | Draw |

## Indicators

- `indicatorPlots()` is a pure function: candles and settings in, lines out.
- `syncIndicators()` brings the result to the chart after every new candle, live price, change of timeframe and changed setting. It sends only the end that has changed.
- Overlays (EMA, Bollinger) lie on the candles. Each oscillator has a pane of its own with its usual guide levels.
- The currency sign belongs to the price series (`priceFormat`), never to `localization.priceFormatter` of the chart: that one also printed an RSI of 61 as ₹61.
- The chosen indicators are remembered on the device for each of the four charts.

## What was checked

On 26 December 2026, with touch events in a real browser at 375 × 812, on the layout of the F&O chart, where nothing worked before. Every tool was placed, chosen, moved, changed at one point, deleted, brought back with undo, saved and loaded, scrolled and zoomed, and looked at on 15 minutes and one day.

**Result: all 86 tools pass every step.** "–" means that the tool has no single point to change; Long and Short Position set three points with one tap, and each can be moved. In the old code none of the five tools tried on the same layout (trend line, horizontal line, rectangle, Fibonacci, pen) could be placed.

| Tool | Points | Place | Choose | Move | Change a point | Delete, undo | Save, load | Scroll, zoom | 15 min and 1 day |
|---|---|---|---|---|---|---|---|---|---|
| **Lines** | | | | | | | | | |
| Trend Line | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| Ray | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| Extended Line | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| Info Line | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| Trend Angle | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| Horizontal Line | 1 | yes | yes | yes | – | yes | yes | yes | yes |
| Vertical Line | 1 | yes | yes | yes | – | yes | yes | yes | yes |
| Cross Line | 1 | yes | yes | yes | – | yes | yes | yes | yes |
| Arrow Line | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| Horizontal Ray | 1 | yes | yes | yes | – | yes | yes | yes | yes |
| Vertical Ray | 1 | yes | yes | yes | – | yes | yes | yes | yes |
| H-Segment | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| Arrow Marker | 1 | yes | yes | yes | – | yes | yes | yes | yes |
| **Channels** | | | | | | | | | |
| Parallel Channel | 3 | yes | yes | yes | yes | yes | yes | yes | yes |
| Disjoint Channel | 3 | yes | yes | yes | yes | yes | yes | yes | yes |
| Regression Channel | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| Flat Top/Bottom | 3 | yes | yes | yes | yes | yes | yes | yes | yes |
| Pitchfork | 3 | yes | yes | yes | yes | yes | yes | yes | yes |
| Schiff Pitchfork | 3 | yes | yes | yes | yes | yes | yes | yes | yes |
| Inside Pitchfork | 3 | yes | yes | yes | yes | yes | yes | yes | yes |
| **Gann** | | | | | | | | | |
| Gann Fan | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| Gann Box | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| Gann Square | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| **Fibonacci** | | | | | | | | | |
| Fib Retracement | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| Fib Extension | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| Trend-Based Fib | 3 | yes | yes | yes | yes | yes | yes | yes | yes |
| Fib Fan | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| Fib Arc | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| Speed Resistance | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| Fib Spiral | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| Fib Time Zones | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| Fib Channel | 3 | yes | yes | yes | yes | yes | yes | yes | yes |
| Fib Wedge | 3 | yes | yes | yes | yes | yes | yes | yes | yes |
| **Shapes** | | | | | | | | | |
| Rectangle | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| Rotated Rect | 3 | yes | yes | yes | yes | yes | yes | yes | yes |
| Circle | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| Ellipse | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| Triangle | 3 | yes | yes | yes | yes | yes | yes | yes | yes |
| Bezier Curve | 3 | yes | yes | yes | yes | yes | yes | yes | yes |
| Polyline | 2 or more | yes | yes | yes | yes | yes | yes | yes | yes |
| Path Tool | 2 or more | yes | yes | yes | yes | yes | yes | yes | yes |
| Arc | 3 | yes | yes | yes | yes | yes | yes | yes | yes |
| **Draw** | | | | | | | | | |
| Pen | freehand | yes | yes | yes | – | yes | yes | yes | yes |
| Brush | freehand | yes | yes | yes | – | yes | yes | yes | yes |
| Highlighter | freehand | yes | yes | yes | – | yes | yes | yes | yes |
| **Annotate** | | | | | | | | | |
| Text | 1 | yes | yes | yes | – | yes | yes | yes | yes |
| Anchored Text | 1 | yes | yes | yes | – | yes | yes | yes | yes |
| Note Box | 1 | yes | yes | yes | – | yes | yes | yes | yes |
| Callout | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| Arrow Up | 1 | yes | yes | yes | – | yes | yes | yes | yes |
| Arrow Down | 1 | yes | yes | yes | – | yes | yes | yes | yes |
| Flag | 1 | yes | yes | yes | – | yes | yes | yes | yes |
| Price Label | 1 | yes | yes | yes | – | yes | yes | yes | yes |
| **Measure** | | | | | | | | | |
| Price Range | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| Date Range | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| Bars Pattern | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| Risk/Reward | 3 | yes | yes | yes | yes | yes | yes | yes | yes |
| Long Position | 1 | yes | yes | yes | yes | yes | yes | yes | yes |
| Short Position | 1 | yes | yes | yes | yes | yes | yes | yes | yes |
| Forecast Range | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| **Harmonic** | | | | | | | | | |
| Gartley (XABCD) | 5 | yes | yes | yes | yes | yes | yes | yes | yes |
| Bat Pattern | 5 | yes | yes | yes | yes | yes | yes | yes | yes |
| Alternate Bat | 5 | yes | yes | yes | yes | yes | yes | yes | yes |
| Butterfly | 5 | yes | yes | yes | yes | yes | yes | yes | yes |
| Crab Pattern | 5 | yes | yes | yes | yes | yes | yes | yes | yes |
| Deep Crab | 5 | yes | yes | yes | yes | yes | yes | yes | yes |
| Shark Pattern | 5 | yes | yes | yes | yes | yes | yes | yes | yes |
| Cypher Pattern | 5 | yes | yes | yes | yes | yes | yes | yes | yes |
| ABCD Pattern | 4 | yes | yes | yes | yes | yes | yes | yes | yes |
| 3-Drives Pattern | 7 | yes | yes | yes | yes | yes | yes | yes | yes |
| Anti-Bat | 5 | yes | yes | yes | yes | yes | yes | yes | yes |
| **Elliott** | | | | | | | | | |
| Elliott Impulse (1-5) | 6 | yes | yes | yes | yes | yes | yes | yes | yes |
| Elliott Corrective (A-B-C) | 4 | yes | yes | yes | yes | yes | yes | yes | yes |
| Elliott Triangle | 6 | yes | yes | yes | yes | yes | yes | yes | yes |
| Elliott Double Combo | 4 | yes | yes | yes | yes | yes | yes | yes | yes |
| Elliott Triple Combo | 6 | yes | yes | yes | yes | yes | yes | yes | yes |
| Elliott Diagonal | 6 | yes | yes | yes | yes | yes | yes | yes | yes |
| **Structure** | | | | | | | | | |
| Order Block (Bull) | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| Order Block (Bear) | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| Fair Value Gap | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| Liquidity Zone | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| Breaker Block | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| Mitigation Block | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| BOS (Break of Structure) | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| CHoCH (Change of Character) | 2 | yes | yes | yes | yes | yes | yes | yes | yes |
| Equal Highs / Lows | 1 | yes | yes | yes | – | yes | yes | yes | yes |

- **Eraser** and **laser pointer** save nothing of their own; `src/test/chartDrawing.test.tsx` covers them.
- A regression channel lies on the candles, not where the finger was. Tap its line to choose it.
- Looked at in the app itself, as a guest: F&O chart (trend line, 5 and 15 minutes, reload, EMA and RSI), stock chart (Elliott wave, hide all, EMA and RSI, line chart), Bitcoin in the light theme (Fibonacci, moved). The replay chart was tried with the built-in sample day, because replay needs a sign-in.
- 581 indicators were calculated on 1,200 candles: median 0.24 ms, slowest about 4 ms on a desktop computer.
- **Not checked:** a real phone, and candles that arrive while the market is open.

Tests: `src/test/drawingTools.test.ts`, `src/test/chartDrawing.test.tsx`, `src/test/chartIndicators.test.tsx`.
