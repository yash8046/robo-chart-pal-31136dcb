# Algo Insight

**A free, risk-free way to learn Indian & US markets — paper trading, options practice, and bar-by-bar market replay — on virtual money.**

Algo Insight is a cross-platform (web + Android + iOS) trading-education app. It lets beginners practise stocks, crypto and **Futures & Options** with virtual cash, replay past market sessions candle-by-candle, and analyse option strategies — without risking real money. Built with React, Capacitor and Supabase; developed and maintained with [Claude Code](https://claude.com/claude-code).

- **Platforms:** Web, Android (`com.algo.insight`), iOS
- **License:** MIT
- **Status:** Actively developed

> Educational / paper-trading only. Virtual money; not investment advice; not SEBI/SEC registered.

## Why it exists

Most options-learning tools for Indian retail traders are paid, web-only, or throw beginners straight into real money. Algo Insight fills that gap with a free practice environment: a server-priced paper-trading engine, a model-priced option chain, and a deterministic **market replay** so you can trade a real past day bar-by-bar and see how a strategy would have played out — before risking capital.

## Features

- **Paper trading** — stocks and crypto with virtual cash; all fills priced server-side (clients never send prices).
- **Futures & Options practice** — option chain (Calls / Both / Puts), futures board, multi-leg **strategy builder** with payoff, breakevens, greeks and probability-of-profit.
- **Market replay** — deterministic, bar-by-bar replay of real past sessions with play/pause/step/seek, speed control, on-chart entry markers and live P&L.
- **Charts** — candlesticks, indicators, drawing tools (lightweight-charts).
- **SIP simulation, watchlists, AI insights, gamification.**

## Reusable, provider-independent modules

These are written as pure, dependency-light modules that others building trading-education tools can reuse directly:

| Module | What it does |
|---|---|
| [`options/math.ts`](supabase/functions/_shared/options/math.ts) | Black-Scholes pricing, greeks and implied-volatility solver |
| [`options/strategy.ts`](supabase/functions/_shared/options/strategy.ts) | Multi-leg payoff, max P/L, breakevens, net greeks, 17 strategy templates |
| [`replay/engine.ts`](supabase/functions/_shared/replay/engine.ts) | Deterministic replay ledger — `ledger = f(initialCash, actions, dataset, cursor)` |
| [`replay/historical.ts`](supabase/functions/_shared/replay/historical.ts) | Builds replay datasets from real underlying candles + live contract specs |

The same Black-Scholes core prices both the live chain and replay fills, so displayed and filled premiums come from one formula.

## Tech stack

React 18 · TypeScript · Vite 5 · Tailwind CSS · shadcn/ui · Capacitor 8 (Android/iOS) · Supabase (Postgres + Auth + Edge Functions) · lightweight-charts · Vitest.

## Getting started

```bash
npm install
npm run dev          # web dev server
npm test             # unit tests (Vitest)
npm run build        # production web build
npm run android:sync # build + sync the Android app
```

## Testing

Unit tests live in [`src/test/`](src/test) (Vitest) and cover the Black-Scholes core, the expiry calendar, option-chain logic, the strategy analyzer, the practice ledger and the replay engine.

```bash
npm test
```

## Contributing

Issues and pull requests are welcome. The pricing, strategy and replay modules above are the most reusable pieces and a good place to start.

## License

[MIT](LICENSE) © Yash (yash8046)
