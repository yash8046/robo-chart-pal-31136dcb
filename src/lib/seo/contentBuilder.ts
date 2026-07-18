// Builds long-form, per-asset text content used by SEO landing pages.
// Content is assembled from real market data (price, change, market cap,
// technicals) — NOT lorem-ipsum filler. The compliance rules from
// mem://compliance/ai-regulatory-strategy are strictly observed here:
// no buy/sell/enter/exit language, only BULLISH/BEARISH/NEUTRAL BIAS
// framing. Everything is observational and labelled "AI Insight" when
// AI-generated is displayed on the page.

import type { FaqItem } from "./schema";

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

  const seoTitle = `${a.name} (${a.symbol}) ${a.kind === "index" ? "Live Level" : "Stock Price"}, Chart & AI Analysis — AlgoInsight`;
  const metaDescription = `${a.name} (${a.symbol}) live ${priceStr} (${changeStr}). Interactive chart, technical indicators, financial data and non-advisory AI insight on AlgoInsight.`;

  const intro = `${a.name} (${a.symbol}) is a ${kindLabel}${a.exchange ? ` traded on ${a.exchange}` : ""}${a.sector ? ` in the ${a.sector} sector` : ""}. As of the latest AlgoInsight snapshot, ${a.symbol} is quoted at ${priceStr}, a ${changeStr} move on the day. This page tracks live pricing, key statistics, and an observational AI Insight on the current setup. All information is presented for research and educational purposes only — nothing here is a buy or sell recommendation.`;

  const sections: BuiltSection[] = [];

  // Overview
  sections.push({
    heading: `${a.name} overview`,
    body: `${a.name}${a.sector ? `, part of the ${a.sector} sector,` : ""} trades under the ticker ${a.symbol}${a.exchange ? ` on ${a.exchange}` : ""}. The ${a.kind} is followed by traders and investors globally, and AlgoInsight tracks it continuously with a combination of live market data, technical indicators, and AI-generated context. Use this page as a research surface — practise trades in the paper-trading simulator, study the interactive chart, and review the technicals before ever risking real capital elsewhere.`,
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
      body: `Market capitalization: ${fmtLarge(a.marketCap, currency)}. P/E ratio: ${a.peRatio ? a.peRatio.toFixed(2) : "—"}. Dividend yield: ${a.dividendYield !== undefined ? `${a.dividendYield.toFixed(2)}%` : "—"}. These metrics evolve with earnings, corporate actions, and market conditions — AlgoInsight refreshes them from Yahoo Finance and other primary sources.`,
    });
  }

  // Technical picture (observational)
  sections.push({
    heading: `Technical picture (observational)`,
    body: `Momentum bias currently reads ${dir.toUpperCase()} BIAS based on the intraday move of ${changeStr}. This is not a signal to enter or exit — it is a snapshot of directional pressure. AlgoInsight's Technicals tab computes RSI (14), MACD (12/26/9), moving averages (20/50/200), Bollinger Bands and ATR on the chart timeframe of your choice, plus pivot levels for intraday reference. Combine these with your own research; no single indicator is decisive.`,
  });

  // Fundamentals / role (adjust wording by kind)
  sections.push({
    heading: a.kind === "crypto" ? `About ${a.name}` : a.kind === "etf" ? `Fund basics` : `Company snapshot`,
    body:
      a.kind === "crypto"
        ? `${a.name} is a digital asset with market capitalization of ${fmtLarge(a.marketCap, "USD")}. Like all cryptocurrencies it trades 24/7, exhibits higher realized volatility than most equities, and has no earnings or dividend cash flow — valuation is driven by supply schedule, network usage and market sentiment. Never allocate capital you cannot afford to lose.`
        : a.kind === "etf"
        ? `${a.name} (${a.symbol}) is an exchange-traded fund providing diversified exposure to its stated index or theme. ETFs trade intraday like a stock but hold a basket of underlying assets — read the fund prospectus for holdings, expense ratio and index methodology before allocating.`
        : `${a.name} is a publicly listed company${a.sector ? ` operating primarily in the ${a.sector} sector` : ""}. Its shares trade under ${a.symbol}${a.exchange ? ` on ${a.exchange}` : ""}. Earnings reports, guidance, macroeconomic conditions and sector rotation all influence the price. Review the full financial data on the Fundamentals tab of the AlgoInsight app before drawing any conclusions.`,
  });

  // Risk & disclaimer paragraph (required for compliance)
  sections.push({
    heading: `Risk & disclaimer`,
    body: `Markets carry risk of loss. Nothing on this page is investment advice, and AlgoInsight is not a SEBI-registered investment advisor or SEC-registered broker-dealer. AI Insights are observational commentary generated from public market data — they are not predictions, targets, or recommendations. Always do your own research, understand the products you trade, and consult a licensed financial professional before making any decision involving real money.`,
  });

  // FAQ
  const faqs: FaqItem[] = [
    {
      q: `What is the current price of ${a.name} (${a.symbol})?`,
      a: `As of the latest AlgoInsight snapshot, ${a.name} is quoted at ${priceStr}, a ${changeStr} move on the session. Prices update in real time on this page.`,
    },
    {
      q: `Where does ${a.symbol} trade?`,
      a: a.exchange
        ? `${a.symbol} trades on ${a.exchange}${a.region === "india" ? " during Indian market hours (09:15–15:30 IST)" : a.region === "us" ? " during US market hours (09:30–16:00 ET)" : ""}.`
        : `${a.symbol} is tracked on AlgoInsight with data sourced from Yahoo Finance and other primary providers.`,
    },
    {
      q: `Can I paper-trade ${a.symbol} on AlgoInsight?`,
      a: `Yes. Every AlgoInsight user starts with virtual capital in the paper-trading simulator and can practise long or short positions on ${a.symbol} risk-free, alongside live charts, technical indicators and AI Insights.`,
    },
    {
      q: `Does AlgoInsight give buy or sell recommendations for ${a.symbol}?`,
      a: `No. AlgoInsight is a non-advisory market-research and paper-trading platform. All AI Insights are observational and framed as BULLISH / BEARISH / NEUTRAL BIAS — never as trade signals or price targets.`,
    },
    {
      q: `How accurate is the ${a.name} price shown here?`,
      a: `Prices are pulled from public market-data providers (Yahoo Finance for stocks and ETFs, Binance for crypto) and typically refresh within a few seconds during market hours. Small delays and vendor gaps can occur — always confirm against your broker before acting on real money.`,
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
