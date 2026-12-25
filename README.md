# Algo Insight

**Learn trading in Indian and US markets, crypto and options with virtual money.**

Algo Insight is a trading education app for the web, Android and iOS. Beginners practise with real market prices and virtual cash, replay past sessions candle by candle and test option strategies, before they risk any money. Built with React, Capacitor and Supabase; developed and maintained with [Claude Code](https://claude.com/claude-code).

- **Website:** [algoinsight.in](https://www.algoinsight.in) · **Android:** [Google Play](https://play.google.com/store/apps/details?id=com.algo.insight) · **iOS:** [App Store](https://apps.apple.com/us/app/algoinsight-ai-stock-crypto/id6808922826)
- **License:** MIT

> For education only. Virtual money, no real orders, no investment advice, not registered with SEBI or the SEC.

**Contents:** [Why](#why-it-exists) · [Features](#features) · [Tech stack](#tech-stack) · [Architecture](#architecture) · [Setup](#setup) · [Configuration](#configuration) · [Build](#build) · [Tests](#tests) · [Deployment](#deployment) · [Integrations](#integrations) · [Reusable modules](#reusable-modules) · [Documentation](#documentation) · [Contributing](#contributing)

## Why it exists

Most tools for learning options in India are paid, web-only, or put beginners straight into real money. Algo Insight offers a free place to practise: prices come from the server, option premiums follow one published formula, and a past trading day can be traded again bar by bar to see how an idea would have turned out.

## Features

| Area | What it does |
|---|---|
| Practice trading | Indian and US stocks and crypto with ₹1 crore of virtual cash; market, limit and bracket orders, real charges, SIPs |
| Futures and options | Option chain, futures, tickets with margin, limit orders, GTT, expiry settlement |
| Strategy builder | Payoff, break-even points, greeks, probability of profit, 17 templates |
| Market replay | Real past sessions with play, pause, step and speed; trades stay on the device |
| Charts | Candles, indicators, drawing tools, many intervals |
| Backtests | Ready-made and own strategies on real history |
| Tools | Journal, margin, market breadth, heatmap, FII and DII money flow, global indices |
| AI | Explains a chart, a trade or a journal in plain words. Observations, no recommendations |
| Learning | Achievements, levels and streaks |
| Accounts | Guest mode, email, Google and Apple sign-in, sync for paid plans, 13 languages |

## Tech stack

React 18 · TypeScript 5 · Vite 5 · Tailwind CSS 3 · shadcn/ui · Zustand · React Query · Dexie · lightweight-charts · Capacitor 8 · Supabase (Postgres, Auth, Edge Functions) · Vitest 3

## Architecture

```text
React app (web, Android, iOS)  →  Supabase: Auth, Postgres, Edge Functions, scheduled jobs
                                   →  market data · Google Play, App Store, Razorpay · AI · push · email
```

The app reads its own data directly under row level security. Everything about money, prices, purchases and AI runs in Edge Functions. Diagrams and details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Setup

**You need:** Node.js 20 or newer and npm. For native apps also Android Studio (JDK 21), or a Mac with Xcode.

```bash
git clone https://github.com/yash8046/robo-chart-pal-31136dcb.git
cd robo-chart-pal-31136dcb
npm install
npm run dev
```

Open http://localhost:8080. `npm install` also patches three native plugins; if a patch stops with a version message, a package was upgraded and its patch needs a review.

The development app uses the **live backend**. Sign in with a test account, or continue as a guest: guest trades stay in the browser.

## Configuration

Create `.env` in the project folder:

| Name | Needed | Purpose |
|---|---|---|
| `VITE_SUPABASE_URL` | Yes | Address of the Supabase project |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Yes | Its public key |
| `VITE_FNO_SUPABASE_URL`, `VITE_FNO_SUPABASE_PUBLISHABLE_KEY` | No | Project for F&O market data; the main project if empty |
| `VITE_MARKET_API_BASE` | No | Proxy address, see [cloudflare-worker](cloudflare-worker/README.md) |
| `VITE_IOS_TEST_ADS` | No | Test ads on iOS |

These values end up in the app and are public. Backend secrets are set in each Supabase project and are listed by name in [AGENTS.md](AGENTS.md#environment-variables). Never commit a secret; this repository is public.

## Build

| Command | Result |
|---|---|
| `npm run build` | Website in `dist/` |
| `npm run android:sync` | Native build, copied into `android/` |
| `npm run ios:build` | Native build, copied into `ios/` (Mac) |
| `npm run preview` | Shows the finished website build |

Always use the native commands for the apps: they build with `CAP_BUILD=1`, which leaves out the public website pages. On Windows run them with Git Bash as script shell:

```powershell
npm run android:sync --script-shell="C:/Program Files/Git/bin/bash.exe"
```

## Tests

```bash
npm test                                   # all tests
npx vitest run src/test/payments           # one folder
npx tsc -p tsconfig.app.json --noEmit      # types
npm run lint                               # style; has old findings, add no new ones
```

Tests are in [`src/test/`](src/test) and cover option pricing, orders, the practice ledger, replay, payments, notifications, ads and the native patches. The payment tests run the real function handlers against a fake database and fake stores. A few tests need the Lovable CLI and are skipped without it. There is no automatic test run on push.

## Deployment

Order for a change that touches several parts: **database → functions → app.** There are two live backends; read [Two backends](docs/ARCHITECTURE.md#two-backends) first.

| Part | How |
|---|---|
| Database | Migration in `supabase/migrations`; Supabase CLI for the own project, the Lovable agent for Lovable Cloud |
| Edge Functions | `npx supabase functions deploy <name> --use-api --remote=<project>`; the Lovable agent for Lovable Cloud |
| Website | **Publish** in Lovable |
| Android | `npm run android:sync`, signed bundle in Android Studio, Play Console |
| iOS | Xcode or Xcode Cloud, App Store Connect |

More: [docs/14-deployment-operations.md](docs/14-deployment-operations.md).

## Integrations

| Service | Used for |
|---|---|
| Supabase (own project) and Lovable Cloud | Backend |
| Yahoo Finance, Binance, Indian market data provider | Prices |
| Google Play Billing, StoreKit 2, Razorpay | Payments, see [docs/PAYMENT_DOCUMENTATION.md](docs/PAYMENT_DOCUMENTATION.md) |
| Lovable AI gateway | AI |
| Firebase | Push, native Google sign-in |
| Resend | Email |
| AdMob | Ads for free accounts |
| Cloudflare | Proxy |

## Reusable modules

Pure TypeScript without dependencies, free to use in your own project:

| Module | What it does |
|---|---|
| [`options/math.ts`](supabase/functions/_shared/options/math.ts) | Black-Scholes prices, greeks, implied volatility |
| [`options/strategy.ts`](supabase/functions/_shared/options/strategy.ts) | Payoff of several legs, maximum profit and loss, break-even points |
| [`replay/engine.ts`](supabase/functions/_shared/replay/engine.ts) | Replay ledger: the same actions on the same data always give the same result |
| [`replay/historical.ts`](supabase/functions/_shared/replay/historical.ts) | Replay data from real candles and contract terms |

One pricing core serves the live chain and the replay, so shown and filled premiums always match.

## Documentation

| File | Content |
|---|---|
| [AGENTS.md](AGENTS.md) | Rules and overview; **start here** as an AI agent or new developer |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | System, modules, flows |
| [docs/API_DOCUMENTATION.md](docs/API_DOCUMENTATION.md) | Backend functions |
| [docs/DATABASE.md](docs/DATABASE.md) | Tables, jobs, migrations |
| [docs/PAYMENT_DOCUMENTATION.md](docs/PAYMENT_DOCUMENTATION.md) | Payments |
| [docs/PROJECT_AUDIT_REPORT.md](docs/PROJECT_AUDIT_REPORT.md) | Audit of December 2026, with [admin](docs/ADMIN_AUDIT.md) and [payment](docs/PAYMENT_AUDIT.md) details |
| [docs/](docs) | Topic files |

## Contributing

Issues and pull requests are welcome. Read [AGENTS.md](AGENTS.md) first, keep changes small and add a test for logic. The pricing, strategy and replay modules are a good place to start.

## License

[MIT](LICENSE) © Yash (yash8046)
