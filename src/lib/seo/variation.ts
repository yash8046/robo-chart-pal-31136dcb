// Deterministic content-variation helpers for the public research pages.
//
// Programmatic pages are rejected by search engines (and AdSense reviewers)
// when every page repeats the same sentences. These helpers vary wording and
// add genuinely asset-specific substance — exchange mechanics, sector
// context, market-cap band, volatility framing — chosen deterministically
// from the symbol so a given page always renders identically (important for
// prerender + hydration) while neighbouring pages read differently.

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/** Deterministically pick one variant for a seed (optionally offset). */
export function pick<T>(seed: string, arr: readonly T[], offset = 0): T {
  if (arr.length === 0) throw new Error("pick(): empty variants");
  return arr[(hashString(seed) + offset * 7919) % arr.length];
}

// ---------------------------------------------------------------- exchanges

export interface ExchangeProfile {
  name: string;
  regulator: string;
  hours: string;
  settlement: string;
  currency: string;
  holidays: string;
}

const NSE: ExchangeProfile = {
  name: "the National Stock Exchange of India (NSE)",
  regulator: "the Securities and Exchange Board of India (SEBI)",
  hours: "09:15–15:30 IST, Monday to Friday, with a pre-open session from 09:00 to 09:15 IST",
  settlement: "T+1 rolling settlement",
  currency: "Indian rupees (₹)",
  holidays:
    "Indian exchanges close for roughly 14 trading holidays a year, including Republic Day, Holi, Good Friday, Independence Day, Ganesh Chaturthi, Diwali (with a separate Muhurat trading session) and Christmas",
};

const US: ExchangeProfile = {
  name: "the US equity market (NASDAQ / NYSE)",
  regulator: "the US Securities and Exchange Commission (SEC)",
  hours:
    "09:30–16:00 ET, Monday to Friday, with pre-market from 04:00 ET and after-hours trading until 20:00 ET",
  settlement: "T+1 rolling settlement",
  currency: "US dollars ($)",
  holidays:
    "US exchanges observe nine market holidays a year — New Year's Day, Martin Luther King Jr. Day, Presidents' Day, Good Friday, Memorial Day, Juneteenth, Independence Day, Labor Day, Thanksgiving and Christmas — plus several early 13:00 ET closes",
};

const CRYPTO: ExchangeProfile = {
  name: "global crypto exchanges (spot data sourced from Binance)",
  regulator:
    "no single securities regulator; rules vary by jurisdiction and, in India, gains are taxed under the VDA regime",
  hours: "24 hours a day, 7 days a week, including weekends and public holidays",
  settlement: "instant on-exchange settlement, with on-chain withdrawals confirming in minutes",
  currency: "US dollars via USDT pairs, displayed here converted to Indian rupees where relevant",
  holidays: "there are no market holidays — crypto never closes, so gaps appear inside the session rather than overnight",
};

export function exchangeProfile(kind: string, region?: string): ExchangeProfile {
  if (kind === "crypto") return CRYPTO;
  if (region === "india") return NSE;
  return US;
}

// ---------------------------------------------------------------- cap bands

export function capBand(marketCap?: number, region?: string): string | null {
  if (!marketCap || !Number.isFinite(marketCap)) return null;
  // Thresholds in the listing currency; INR values are far larger numerically.
  const usd = region === "india" ? marketCap / 88 : marketCap;
  if (usd >= 2e11) return "mega-cap";
  if (usd >= 1e10) return "large-cap";
  if (usd >= 2e9) return "mid-cap";
  if (usd >= 3e8) return "small-cap";
  return "micro-cap";
}

export function capBandSentence(band: string | null, name: string): string {
  if (!band) return `Market capitalisation for ${name} is not published by our data provider at the moment.`;
  const map: Record<string, string> = {
    "mega-cap":
      `${name} sits in the mega-cap tier, which usually means deep liquidity, tight bid-ask spreads, heavy index and ETF ownership, and index-driven flows that can move the price independently of company news.`,
    "large-cap":
      `${name} is a large-cap name: liquid enough for institutional position sizing, widely covered by analysts, and generally less volatile than the broader small-cap universe — though sector rotation still hits it hard.`,
    "mid-cap":
      `${name} is a mid-cap. Mid-caps typically show wider intraday ranges than index heavyweights, thinner order books outside peak hours, and sharper reactions to earnings surprises.`,
    "small-cap":
      `${name} is a small-cap. Expect wider spreads, lower average volume, and outsized percentage moves on news — position sizing and liquidity matter far more here than with index constituents.`,
    "micro-cap":
      `${name} is a micro-cap with limited float and low turnover. Prices can gap significantly, single orders can move the quote, and published data may lag.`,
  };
  return map[band];
}

// ------------------------------------------------------------- 52-week ctx

export function rangeContext(
  price?: number,
  low52?: number,
  high52?: number,
): string | null {
  if (!price || !low52 || !high52 || high52 <= low52) return null;
  const pos = ((price - low52) / (high52 - low52)) * 100;
  const pct = pos.toFixed(0);
  if (pos >= 90)
    return `The last price sits at roughly ${pct}% of the 52-week range — near the upper boundary. Traders watch whether the prior high acts as resistance or gives way on above-average volume; either outcome is only meaningful with confirmation.`;
  if (pos >= 60)
    return `The last price sits at roughly ${pct}% of the 52-week range, in the upper half. That places it above the annual midpoint without being extended to the yearly high.`;
  if (pos >= 40)
    return `The last price sits at roughly ${pct}% of the 52-week range — close to the annual midpoint, where trend signals are typically least decisive.`;
  if (pos >= 10)
    return `The last price sits at roughly ${pct}% of the 52-week range, in the lower half. Prices in this zone can be part of a base or a continuing downtrend; the distinction only becomes clear over time.`;
  return `The last price sits at roughly ${pct}% of the 52-week range — near the lower boundary. Observationally this is where selling pressure has been strongest over the past year.`;
}

export function volatilityNote(changePct?: number): string {
  if (changePct === undefined || !Number.isFinite(changePct))
    return "Intraday change data is unavailable for the current session, so no directional reading is shown.";
  const abs = Math.abs(changePct);
  if (abs >= 5)
    return `Today's move of ${changePct.toFixed(2)}% is large by normal standards and usually points to a specific catalyst — results, guidance, an index change, a regulatory headline or a broad market shock.`;
  if (abs >= 2)
    return `Today's move of ${changePct.toFixed(2)}% is above an average session, the kind of range that follows news flow or a sector-wide move rather than routine trading.`;
  if (abs >= 0.5)
    return `Today's move of ${changePct.toFixed(2)}% is within a typical session range, consistent with ordinary two-way trading.`;
  return `Today's move of ${changePct.toFixed(2)}% is very small — a quiet, range-bound session with no dominant side.`;
}

// ---------------------------------------------------------------- sectors

const SECTOR_DRIVERS: Record<string, string> = {
  technology:
    "product cycles, enterprise IT budgets, cloud and AI capital spending, semiconductor supply, and the level of long-term interest rates (which weighs on how the market values future earnings)",
  "information technology":
    "IT services deal wins, client discretionary spending in the US and Europe, wage inflation, attrition, rupee-dollar movement and visa policy",
  financials:
    "interest-rate policy, net interest margins, credit growth, asset-quality and provisioning trends, and regulatory capital requirements",
  banking:
    "policy rates, deposit and credit growth, net interest margin, slippages and provisioning, and central-bank regulation",
  healthcare:
    "drug approvals and pipeline news, patent cliffs, pricing regulation, USFDA inspection outcomes and reimbursement policy",
  pharmaceuticals:
    "USFDA approvals and observations, generic pricing in the US, raw-material costs from China, and domestic formulation growth",
  energy:
    "crude oil and natural gas prices, refining margins, OPEC+ supply decisions, subsidies and currency moves",
  consumer:
    "household income and confidence, input-cost inflation, rural and urban demand mix, distribution reach and festive-season demand",
  industrials:
    "order books and execution, capital-expenditure cycles, commodity input costs and government infrastructure spending",
  materials:
    "global commodity prices, Chinese demand, freight costs, energy input costs and trade duties",
  utilities:
    "regulated tariffs, fuel costs, capacity additions and interest rates, since the sector is capital-intensive and yield-sensitive",
  communication:
    "subscriber additions, average revenue per user, spectrum costs, competitive pricing and content spending",
  "real estate":
    "mortgage rates, launch and absorption volumes, inventory levels, input costs and approval timelines",
  auto:
    "monthly volume data, financing rates, commodity and battery costs, emission regulation and the electric-vehicle transition",
  automobile:
    "monthly wholesale volumes, discounting, raw-material costs, export demand and the pace of EV adoption",
  media:
    "advertising spending, subscription growth, content costs and audience-measurement trends",
  fintech:
    "payment volumes, regulation of lending and data, funding conditions and customer-acquisition costs",
};

export function sectorDrivers(sector?: string): string | null {
  if (!sector) return null;
  const key = sector.toLowerCase();
  const found =
    SECTOR_DRIVERS[key] ??
    Object.entries(SECTOR_DRIVERS).find(([k]) => key.includes(k) || k.includes(key))?.[1];
  return found ?? null;
}

// ---------------------------------------------------------- crypto drivers

export function cryptoDrivers(symbol: string, name: string): string {
  const base: Record<string, string> = {
    BTC: "the four-year halving schedule and resulting supply issuance, spot-ETF flows, real interest rates and dollar strength, and exchange reserve balances",
    ETH: "network fee revenue and burn, staking flows and validator queue, layer-2 activity, and ETF and institutional flows",
    SOL: "network activity and outage history, validator economics, DeFi and NFT throughput, and ecosystem funding",
    XRP: "litigation and regulatory outcomes, cross-border payment adoption, and escrow release schedules",
    DOGE: "social sentiment and celebrity attention, exchange listings, and its inflationary emission schedule",
    BNB: "exchange volumes, quarterly token burns and the regulatory position of the exchange behind it",
  };
  const specific = base[symbol.toUpperCase()];
  return specific
    ? `${name} pricing is driven mainly by ${specific}, on top of the market-wide moves that Bitcoin still leads.`
    : `${name} pricing is driven mainly by total crypto market liquidity (which Bitcoin still leads), its own token supply and unlock schedule, exchange listings and depth, developer and on-chain activity, and shifting regulation in the jurisdictions where it trades.`;
}

// ------------------------------------------------------------- chart study

const CHART_NOTES = [
  "Start with the highest timeframe you intend to hold for, mark the obvious swing highs and lows, and only then drop to lower timeframes — levels drawn on a 5-minute chart rarely survive contact with the daily structure.",
  "Compare price action against volume before drawing any conclusion: a move on well-above-average volume behaves differently from the same move on thin turnover, even when the percentage change looks identical.",
  "Use two non-overlapping indicator families rather than four that measure the same thing. A trend measure (moving averages, Supertrend) alongside a momentum measure (RSI, MACD) tells you more than three momentum oscillators together.",
  "Note where the price sits relative to its 20, 50 and 200-period moving averages, and whether those averages are rising, flat or falling — the slope matters more than the crossover itself.",
  "Mark the session's opening range and the previous session's high and low. Much of the intraday reaction happens around those reference points rather than around indicator values.",
];

export function chartNote(seed: string): string {
  return pick(seed, CHART_NOTES);
}

const INTRO_OPENERS = [
  "This page is a research surface",
  "This page is a live research snapshot",
  "This page collects the market data",
  "This is the AlgoInsight research page",
];

export function introOpener(seed: string): string {
  return pick(seed, INTRO_OPENERS);
}
