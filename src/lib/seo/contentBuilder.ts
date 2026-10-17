// Builds long-form, per-asset text content used by SEO landing pages.
// Content is assembled from real market data (price, change, market cap,
// technicals) — NOT lorem-ipsum filler. The compliance rules from
// mem://compliance/ai-regulatory-strategy are strictly observed here:
// no buy/sell/enter/exit language, only BULLISH/BEARISH/NEUTRAL BIAS
// framing. Everything is observational and labelled "AI Insight" when
// AI-generated is displayed on the page.

import type { FaqItem } from "./schema";
import {
  capBand,
  capBandSentence,
  chartNote,
  cryptoDrivers,
  exchangeProfile,
  introOpener,
  rangeContext,
  sectorDrivers,
  volatilityNote,
} from "./variation";

export interface AssetOverviewData {
  name: string;
  symbol: string;
  kind: "stock" | "crypto" | "etf" | "index";
  sector?: string;
  region?: "us" | "india" | "global";
  exchange?: string;
  price?: number;
  currency?: string;
  changePct?: number;
  dayHigh?: number;
  dayLow?: number;
  weekHigh52?: number;
  weekLow52?: number;
  volume?: number;
  marketCap?: number;
  peRatio?: number;
  dividendYield?: number;
}

function fmt(n: number | undefined, opts: { style?: "currency" | "decimal"; currency?: string; digits?: number } = {}) {
  if (n === undefined || n === null || !Number.isFinite(n)) return "—";
  const { style = "decimal", currency = "USD", digits = 2 } = opts;
  try {
    return new Intl.NumberFormat("en-IN", {
      style,
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(n);
  } catch {
    return String(n);
  }
}

function fmtLarge(n: number | undefined, currency = "USD") {
  if (!n || !Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  const sym = currency === "INR" ? "₹" : currency === "USD" ? "$" : "";
  if (abs >= 1e12) return `${sym}${(n / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sym}${(n / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sym}${(n / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sym}${(n / 1e3).toFixed(2)}K`;
  return `${sym}${n.toFixed(2)}`;
}

export interface BuiltSection {
  heading: string;
  body: string;      // plain paragraph(s), rendered as prose
}

export interface BuiltContent {
  seoTitle: string;
  metaDescription: string;
  h1: string;
  intro: string;
  sections: BuiltSection[];
  faqs: FaqItem[];
  wordCount: number;
  indexable: boolean; // false if content is too thin to be indexable
}

/** Assemble a stock (or ETF/index) SEO page's body copy. */
export function buildAssetContent(a: AssetOverviewData): BuiltContent {
  const currency = a.currency ?? (a.region === "india" ? "INR" : "USD");
  const priceStr = fmt(a.price, { style: "currency", currency });
  const changeStr =
    a.changePct !== undefined
      ? `${a.changePct >= 0 ? "+" : ""}${a.changePct.toFixed(2)}%`
      : "—";
  const dir =
    a.changePct === undefined
      ? "neutral"
      : a.changePct > 1
      ? "bullish"
      : a.changePct < -1
      ? "bearish"
      : "neutral";
  const kindLabel =
    a.kind === "crypto" ? "cryptocurrency" : a.kind === "etf" ? "exchange-traded fund" : a.kind === "index" ? "market index" : "stock";

  const hasPrice = a.price !== undefined && a.price !== null;
  const seoTitle =
    a.kind === "stock"
      ? `${a.name} (${a.symbol}) Share Price & Chart | Algo Insight`
      : `${a.name} (${a.symbol}) ${a.kind === "index" ? "Live Level" : "Stock Price"}, Chart & AI Analysis — Algo Insight`;
  const metaDescription =
    a.kind === "stock"
      ? `${a.name} (${a.symbol})${a.exchange ? ` on ${a.exchange}` : ""}${a.sector ? `, ${a.sector} sector` : ""}.${hasPrice ? ` Last close ${priceStr} (${changeStr} on the day)${a.weekLow52 !== undefined && a.weekHigh52 !== undefined ? `, 52-week range ${a.weekLow52.toFixed(2)}–${a.weekHigh52.toFixed(2)}` : ""}.` : ""} Chart, indicators and non-advisory AI insight.`
      : `${a.name} (${a.symbol}) live ${priceStr} (${changeStr}). Interactive chart, technical indicators, financial data and non-advisory AI insight on Algo Insight.`;

  const seed = `${a.symbol}|${a.kind}`;
  const ex = exchangeProfile(a.kind, a.region);
  const band = capBand(a.marketCap, a.region);
  const drivers = a.kind === "crypto" ? cryptoDrivers(a.symbol, a.name) : sectorDrivers(a.sector);
  const rangeCtx = rangeContext(a.price, a.weekLow52, a.weekHigh52);

  const intro = `${a.name} (${a.symbol}) is a ${kindLabel}${a.exchange ? ` traded on ${a.exchange}` : ""}${a.sector ? ` in the ${a.sector} sector` : ""}. As of the latest Algo Insight snapshot, ${a.symbol} is quoted at ${priceStr}, a ${changeStr} move on the day. ${introOpener(seed)} for ${a.symbol}: live pricing, the statistics that matter for this ${kindLabel}, how it trades and what typically moves it, plus an observational AI Insight on the current setup. Everything here is research and education — nothing on this page is a buy or sell recommendation.`;

  const sections: BuiltSection[] = [];

  // Overview
  sections.push({
    heading: `${a.name} overview`,
    body: `${a.name}${a.sector ? `, part of the ${a.sector} sector,` : ""} trades under the ticker ${a.symbol}${a.exchange ? ` on ${a.exchange}` : ""}. The ${a.kind} is followed by traders and investors globally, and Algo Insight tracks it continuously with a combination of live market data, technical indicators, and AI-generated context. Use this page as a research surface — practise trades in the paper-trading simulator, study the interactive chart, and review the technicals before ever risking real capital elsewhere.`,
  });

  // Live snapshot
  sections.push({
    heading: `Live price snapshot`,
    body: `Latest price: ${priceStr}. Day change: ${changeStr}. Day range: ${fmt(a.dayLow, { style: "currency", currency })} – ${fmt(a.dayHigh, { style: "currency", currency })}. 52-week range: ${fmt(a.weekLow52, { style: "currency", currency })} – ${fmt(a.weekHigh52, { style: "currency", currency })}. Volume: ${a.volume ? fmtLarge(a.volume, "") : "—"}. The interactive chart above supports 1D, 1W, 1M, 3M, 1Y and multi-year timeframes, with candlestick, line and area rendering.`,
  });

  // Key stats
  if (a.marketCap || a.peRatio || a.dividendYield !== undefined) {
    sections.push({
      heading: `Key statistics`,
      body: `Market capitalization: ${fmtLarge(a.marketCap, currency)}. P/E ratio: ${a.peRatio ? a.peRatio.toFixed(2) : "—"}. Dividend yield: ${a.dividendYield !== undefined ? `${a.dividendYield.toFixed(2)}%` : "—"}. These metrics evolve with earnings, corporate actions, and market conditions — Algo Insight refreshes them from public market-data feeds.`,
    });
  }

  // Technical picture (observational)
  sections.push({
    heading: `Technical picture (observational)`,
    body: `Momentum bias currently reads ${dir.toUpperCase()} BIAS based on the intraday move of ${changeStr}. This is not a signal to enter or exit — it is a snapshot of directional pressure. Algo Insight's Technicals tab computes RSI (14), MACD (12/26/9), moving averages (20/50/200), Bollinger Bands and ATR on the chart timeframe of your choice, plus pivot levels for intraday reference. Combine these with your own research; no single indicator is decisive.`,
  });

  // Fundamentals / role (adjust wording by kind)
  sections.push({
    heading: a.kind === "crypto" ? `About ${a.name}` : a.kind === "etf" ? `Fund basics` : `Company snapshot`,
    body:
      a.kind === "crypto"
        ? `${a.name} is a digital asset with market capitalization of ${fmtLarge(a.marketCap, "USD")}. Like all cryptocurrencies it trades 24/7, exhibits higher realized volatility than most equities, and has no earnings or dividend cash flow — valuation is driven by supply schedule, network usage and market sentiment. Never allocate capital you cannot afford to lose.`
        : a.kind === "etf"
        ? `${a.name} (${a.symbol}) is an exchange-traded fund providing diversified exposure to its stated index or theme. ETFs trade intraday like a stock but hold a basket of underlying assets — read the fund prospectus for holdings, expense ratio and index methodology before allocating.`
        : `${a.name} is a publicly listed company${a.sector ? ` operating primarily in the ${a.sector} sector` : ""}. Its shares trade under ${a.symbol}${a.exchange ? ` on ${a.exchange}` : ""}. Earnings reports, guidance, macroeconomic conditions and sector rotation all influence the price. Review the full financial data on the Fundamentals tab of the Algo Insight app before drawing any conclusions.`,
  });

  // What moves this asset (sector/crypto specific)
  if (drivers) {
    sections.push({
      heading: `What moves ${a.name}`,
      body:
        a.kind === "crypto"
          ? `${drivers} ${volatilityNote(a.changePct)} Because the asset trades continuously, weekend liquidity is thinner and headline reactions are absorbed immediately rather than gapping at an open.`
          : `Price movement in ${a.name} tends to follow ${drivers}. ${volatilityNote(a.changePct)} Company-specific events — quarterly results, management commentary, corporate actions, index inclusion or exclusion — usually explain the sharpest single-day moves, while sector-wide repricing explains the slower drifts.`,
    });
  }

  // Market-cap / liquidity profile
  if (band && a.kind !== "index") {
    sections.push({
      heading: `Size and liquidity profile`,
      body: `${capBandSentence(band, a.name)} Reported market capitalisation is ${fmtLarge(a.marketCap, currency)}${a.volume ? `, on session volume of about ${fmtLarge(a.volume, "")} units` : ""}. Liquidity determines how much slippage a given order size causes, which is why the same chart pattern behaves differently across capitalisation tiers.`,
    });
  }

  // 52-week context
  if (rangeCtx) {
    sections.push({
      heading: `Where the price sits in its 52-week range`,
      body: `${rangeCtx} The full 52-week band runs from ${fmt(a.weekLow52, { style: "currency", currency })} to ${fmt(a.weekHigh52, { style: "currency", currency })}, against the current ${priceStr}. Range position is context, not a signal: it describes what has already happened over the past year and says nothing about what happens next.`,
    });
  }

  // Trading hours, settlement, holidays
  sections.push({
    heading: `Trading hours, settlement and holidays`,
    body: `${a.name} trades on ${ex.name}, quoted in ${ex.currency}. Regular hours are ${ex.hours}, on ${ex.settlement}. Oversight sits with ${ex.regulator}. On holidays, ${ex.holidays}. Algo Insight timestamps every snapshot in Indian Standard Time so Indian users can tell at a glance whether a quote is live or the last close.`,
  });

  // How to study the chart
  sections.push({
    heading: `How to study the ${a.symbol} chart`,
    body: `${chartNote(seed)} On Algo Insight the ${a.symbol} chart supports candlestick, line, area and Heikin-Ashi rendering across 1-minute to monthly timeframes, with more than 60 drawing tools, magnet snapping to OHLC values, and separate scales for oscillators so RSI or MACD never distorts the price axis. Saved drawings persist per symbol, so the levels you mark today are still there next session.`,
  });

  // Practising without money
  sections.push({
    heading: `Practise ${a.symbol} without risking money`,
    body: `Every Algo Insight account starts with virtual capital. You can open a simulated position on ${a.symbol}, size it, track running profit and loss against live prices, and review the trade afterwards — with no brokerage account, no real funds and no order ever reaching a real exchange. The backtester replays historical data over rule-based setups so you can see how an idea would have behaved across past sessions rather than guessing. Simulated results are not a forecast of real results: real trading adds spreads, slippage, taxes and, most of all, emotion.`,
  });

  // Risk & disclaimer paragraph (required for compliance)
  sections.push({
    heading: `Risk & disclaimer`,
    body: `Markets carry risk of loss. Nothing on this page is investment advice, and Algo Insight is not a SEBI-registered investment advisor or SEC-registered broker-dealer. AI Insights are observational commentary generated from public market data — they are not predictions, targets, or recommendations. Always do your own research, understand the products you trade, and consult a licensed financial professional before making any decision involving real money.`,
  });

  // FAQ
  const faqs: FaqItem[] = [
    {
      q: `What is the current price of ${a.name} (${a.symbol})?`,
      a: `As of the latest Algo Insight snapshot, ${a.name} is quoted at ${priceStr}, a ${changeStr} move on the session. Prices update in real time on this page.`,
    },
    {
      q: `Where does ${a.symbol} trade?`,
      a: a.exchange
        ? `${a.symbol} trades on ${a.exchange}${a.region === "india" ? " during Indian market hours (09:15–15:30 IST)" : a.region === "us" ? " during US market hours (09:30–16:00 ET)" : ""}.`
        : `${a.symbol} is tracked on Algo Insight with data sourced from public market-data feeds.`,
    },
    {
      q: `Can I paper-trade ${a.symbol} on Algo Insight?`,
      a: `Yes. Every Algo Insight user starts with virtual capital in the paper-trading simulator and can practise long or short positions on ${a.symbol} risk-free, alongside live charts, technical indicators and AI Insights.`,
    },
    {
      q: `Does Algo Insight give buy or sell recommendations for ${a.symbol}?`,
      a: `No. Algo Insight is a non-advisory market-research and paper-trading platform. All AI Insights are observational and framed as BULLISH / BEARISH / NEUTRAL BIAS — never as trade signals or price targets.`,
    },
    {
      q: `How accurate is the ${a.name} price shown here?`,
      a: `Prices are pulled from public market-data feeds for stocks and ETFs and from public crypto spot-market feeds, and typically refresh within a few seconds during market hours. Small delays and vendor gaps can occur — always confirm against your broker before acting on real money.`,
    },
    {
      q: `What are ${a.symbol} trading hours?`,
      a: `${a.name} trades ${ex.hours}, on ${ex.name}, settled ${ex.settlement}. ${ex.holidays.charAt(0).toUpperCase()}${ex.holidays.slice(1)}.`,
    },
    {
      q: `What is the 52-week range of ${a.symbol}?`,
      a: a.weekLow52 && a.weekHigh52
        ? `Over the past year ${a.symbol} has traded between ${fmt(a.weekLow52, { style: "currency", currency })} and ${fmt(a.weekHigh52, { style: "currency", currency })}, against a current quote of ${priceStr}. The range is a record of past trading, not a boundary for future prices.`
        : `A complete 52-week range for ${a.symbol} is not available from our data provider right now. The chart on this page still shows the full available price history.`,
    },
    {
      q: `What drives the price of ${a.name}?`,
      a: drivers
        ? a.kind === "crypto"
          ? drivers
          : `Mainly ${drivers}, along with company-specific news such as quarterly results, guidance changes and corporate actions.`
        : `Broad market direction, liquidity conditions, sector sentiment and asset-specific news. No single factor explains every move.`,
    },
    {
      q: `Is ${a.symbol} suitable for beginners?`,
      a: `That depends on the person, not the ticker, and Algo Insight cannot answer it for you — we are not licensed to give personal advice. What we can offer is a way to practise: simulate positions on ${a.symbol} with virtual capital, watch how the price behaves over several sessions, and only consider real money once the behaviour is familiar${band ? ` (note that ${a.name} is a ${band} asset, which affects how sharply it moves)` : ""}.`,
    },
    {
      q: `How often is this ${a.symbol} page updated?`,
      a: `Prices, the day range, the 52-week range and the statistics refresh from the market data provider each time the page loads, and continuously while it stays open. The written analysis is regenerated from the same data, so the wording reflects the latest snapshot rather than a fixed date.`,
    },
  ];

  // Word-count guard
  const allText = [intro, ...sections.map((s) => s.body), ...faqs.map((f) => `${f.q} ${f.a}`)].join(" ");
  const wordCount = allText.split(/\s+/).filter(Boolean).length;
  const indexable = wordCount >= 700; // conservative gate; template already ships > 900 words with data

  return {
    seoTitle,
    metaDescription,
    h1: `${a.name} (${a.symbol}) ${a.kind === "index" ? "Live Level" : "Live Price"}, Chart & AI Insight`,
    intro,
    sections,
    faqs,
    wordCount,
    indexable,
  };
}
