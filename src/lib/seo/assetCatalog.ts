// Canonical lists that power sitemap generation and prerendering.
// Keep entries small and stable — used at build time by scripts/generate-sitemap.ts.

import { US_STOCK_UNIVERSE } from "@/data/usStockUniverse";

export interface CryptoAsset {
  slug: string;      // URL slug e.g. "bitcoin"
  pair: string;      // Binance pair for data fetch e.g. "BTCUSDT"
  name: string;
  symbol: string;    // e.g. "BTC"
}

export interface IndexAsset {
  slug: string;
  name: string;
  symbol: string;    // Yahoo symbol e.g. "^GSPC"
  region: "us" | "india" | "global";
}

export interface EtfAsset {
  ticker: string;    // lowercase URL ticker
  name: string;
  symbol: string;    // Yahoo symbol
}

export interface IndicatorEntry {
  slug: string;
  name: string;
  category: "momentum" | "trend" | "volatility" | "volume" | "support-resistance";
  summary: string;
}

export interface StrategyEntry {
  slug: string;
  name: string;
  summary: string;
}

export interface SectorEntry {
  slug: string;
  name: string;
}

export interface ExchangeEntry {
  slug: string;
  name: string;
  region: "us" | "india";
}

// ---------- Top crypto (by market cap / volume) ----------
export const CRYPTO_ASSETS: CryptoAsset[] = [
  { slug: "bitcoin", pair: "BTCUSDT", name: "Bitcoin", symbol: "BTC" },
  { slug: "ethereum", pair: "ETHUSDT", name: "Ethereum", symbol: "ETH" },
  { slug: "solana", pair: "SOLUSDT", name: "Solana", symbol: "SOL" },
  { slug: "bnb", pair: "BNBUSDT", name: "BNB", symbol: "BNB" },
  { slug: "xrp", pair: "XRPUSDT", name: "XRP", symbol: "XRP" },
  { slug: "cardano", pair: "ADAUSDT", name: "Cardano", symbol: "ADA" },
  { slug: "dogecoin", pair: "DOGEUSDT", name: "Dogecoin", symbol: "DOGE" },
  { slug: "avalanche", pair: "AVAXUSDT", name: "Avalanche", symbol: "AVAX" },
  { slug: "polkadot", pair: "DOTUSDT", name: "Polkadot", symbol: "DOT" },
  { slug: "polygon", pair: "MATICUSDT", name: "Polygon", symbol: "MATIC" },
  { slug: "chainlink", pair: "LINKUSDT", name: "Chainlink", symbol: "LINK" },
  { slug: "tron", pair: "TRXUSDT", name: "TRON", symbol: "TRX" },
  { slug: "litecoin", pair: "LTCUSDT", name: "Litecoin", symbol: "LTC" },
  { slug: "shiba-inu", pair: "SHIBUSDT", name: "Shiba Inu", symbol: "SHIB" },
  { slug: "uniswap", pair: "UNIUSDT", name: "Uniswap", symbol: "UNI" },
  { slug: "cosmos", pair: "ATOMUSDT", name: "Cosmos", symbol: "ATOM" },
  { slug: "arbitrum", pair: "ARBUSDT", name: "Arbitrum", symbol: "ARB" },
  { slug: "optimism", pair: "OPUSDT", name: "Optimism", symbol: "OP" },
  { slug: "aptos", pair: "APTUSDT", name: "Aptos", symbol: "APT" },
  { slug: "near", pair: "NEARUSDT", name: "NEAR Protocol", symbol: "NEAR" },
  { slug: "sui", pair: "SUIUSDT", name: "Sui", symbol: "SUI" },
  { slug: "pepe", pair: "PEPEUSDT", name: "Pepe", symbol: "PEPE" },
  { slug: "toncoin", pair: "TONUSDT", name: "Toncoin", symbol: "TON" },
  { slug: "stellar", pair: "XLMUSDT", name: "Stellar", symbol: "XLM" },
  { slug: "hedera", pair: "HBARUSDT", name: "Hedera", symbol: "HBAR" },
  { slug: "filecoin", pair: "FILUSDT", name: "Filecoin", symbol: "FIL" },
  { slug: "ethereum-classic", pair: "ETCUSDT", name: "Ethereum Classic", symbol: "ETC" },
  { slug: "vechain", pair: "VETUSDT", name: "VeChain", symbol: "VET" },
  { slug: "algorand", pair: "ALGOUSDT", name: "Algorand", symbol: "ALGO" },
  { slug: "internet-computer", pair: "ICPUSDT", name: "Internet Computer", symbol: "ICP" },
];

// ---------- Major indices ----------
export const INDEX_ASSETS: IndexAsset[] = [
  { slug: "sp500", name: "S&P 500", symbol: "^GSPC", region: "us" },
  { slug: "nasdaq", name: "NASDAQ Composite", symbol: "^IXIC", region: "us" },
  { slug: "dow-jones", name: "Dow Jones Industrial Average", symbol: "^DJI", region: "us" },
  { slug: "russell-2000", name: "Russell 2000", symbol: "^RUT", region: "us" },
  { slug: "vix", name: "CBOE Volatility Index", symbol: "^VIX", region: "us" },
  { slug: "nifty-50", name: "NIFTY 50", symbol: "^NSEI", region: "india" },
  { slug: "sensex", name: "BSE SENSEX", symbol: "^BSESN", region: "india" },
  { slug: "nifty-bank", name: "NIFTY Bank", symbol: "^NSEBANK", region: "india" },
  { slug: "nifty-it", name: "NIFTY IT", symbol: "^CNXIT", region: "india" },
  { slug: "nifty-next-50", name: "NIFTY Next 50", symbol: "^NSMIDCP", region: "india" },
];

// ---------- Popular ETFs ----------
export const ETF_ASSETS: EtfAsset[] = [
  { ticker: "spy", name: "SPDR S&P 500 ETF", symbol: "SPY" },
  { ticker: "qqq", name: "Invesco QQQ Trust", symbol: "QQQ" },
  { ticker: "vti", name: "Vanguard Total Stock Market ETF", symbol: "VTI" },
  { ticker: "voo", name: "Vanguard S&P 500 ETF", symbol: "VOO" },
  { ticker: "iwm", name: "iShares Russell 2000 ETF", symbol: "IWM" },
  { ticker: "dia", name: "SPDR Dow Jones Industrial Avg ETF", symbol: "DIA" },
  { ticker: "gld", name: "SPDR Gold Shares", symbol: "GLD" },
  { ticker: "slv", name: "iShares Silver Trust", symbol: "SLV" },
  { ticker: "tlt", name: "iShares 20+ Year Treasury Bond ETF", symbol: "TLT" },
  { ticker: "xle", name: "Energy Select Sector SPDR", symbol: "XLE" },
  { ticker: "xlf", name: "Financial Select Sector SPDR", symbol: "XLF" },
  { ticker: "xlk", name: "Technology Select Sector SPDR", symbol: "XLK" },
  { ticker: "xlv", name: "Health Care Select Sector SPDR", symbol: "XLV" },
  { ticker: "arkk", name: "ARK Innovation ETF", symbol: "ARKK" },
  { ticker: "eem", name: "iShares MSCI Emerging Markets ETF", symbol: "EEM" },
  { ticker: "efa", name: "iShares MSCI EAFE ETF", symbol: "EFA" },
];

// ---------- Educational: technical indicators ----------
export const INDICATORS: IndicatorEntry[] = [
  { slug: "rsi", name: "Relative Strength Index (RSI)", category: "momentum", summary: "Bounded oscillator (0–100) measuring speed and magnitude of recent price changes. Used to identify overbought/oversold conditions and momentum divergences." },
  { slug: "macd", name: "MACD (Moving Average Convergence Divergence)", category: "trend", summary: "Momentum and trend indicator built from the difference between two EMAs, plotted with a signal line and histogram." },
  { slug: "moving-average", name: "Moving Average", category: "trend", summary: "Smoothed average price over a lookback window. SMA and EMA are the two most common forms; used for trend, support, and crossover signals." },
  { slug: "bollinger-bands", name: "Bollinger Bands", category: "volatility", summary: "Volatility envelope of two standard deviations around a moving average; expands and contracts with market volatility." },
  { slug: "fibonacci", name: "Fibonacci Retracement", category: "support-resistance", summary: "Horizontal levels at key Fibonacci ratios (23.6%, 38.2%, 50%, 61.8%, 78.6%) between a recent swing high and low." },
  { slug: "adx", name: "Average Directional Index (ADX)", category: "trend", summary: "Measures trend strength on a 0–100 scale without regard to direction. Readings above 25 typically indicate a trending market." },
  { slug: "atr", name: "Average True Range (ATR)", category: "volatility", summary: "Rolling average of true range values that quantifies volatility. Commonly used for position sizing and stop-distance calculations." },
  { slug: "supertrend", name: "SuperTrend", category: "trend", summary: "ATR-based trend-following indicator that flips direction when price closes on the opposite side of the band." },
  { slug: "stochastic", name: "Stochastic Oscillator", category: "momentum", summary: "Compares closing price to the recent price range to detect momentum shifts and overbought/oversold zones." },
  { slug: "cci", name: "Commodity Channel Index (CCI)", category: "momentum", summary: "Measures the current price level relative to an average price level over a given period, useful for spotting cyclical turns." },
  { slug: "obv", name: "On-Balance Volume (OBV)", category: "volume", summary: "Cumulative volume line that adds volume on up-days and subtracts on down-days to reveal buying/selling pressure." },
  { slug: "vwap", name: "Volume Weighted Average Price (VWAP)", category: "volume", summary: "Session-anchored average price weighted by volume, widely used by intraday traders as a fair-value reference." },
  { slug: "support-resistance", name: "Support & Resistance", category: "support-resistance", summary: "Horizontal price zones where historical buying or selling pressure has repeatedly reversed price movement." },
  { slug: "pivot-points", name: "Pivot Points", category: "support-resistance", summary: "Predefined intraday levels derived from the prior period's high, low, and close; widely used for day-trading targets." },
  { slug: "ichimoku", name: "Ichimoku Cloud", category: "trend", summary: "Multi-line trend system providing dynamic support/resistance, momentum, and trend direction in a single overlay." },
];

// ---------- Educational: strategies ----------
export const STRATEGIES: StrategyEntry[] = [
  { slug: "golden-cross", name: "Golden Cross Strategy", summary: "Classic trend-following setup where a shorter-term moving average (typically 50-period) crosses above a longer-term moving average (typically 200-period)." },
  { slug: "death-cross", name: "Death Cross Strategy", summary: "The bearish mirror of the golden cross: the 50-period moving average crossing below the 200-period." },
  { slug: "breakout", name: "Breakout Strategy", summary: "Entering when price closes decisively beyond a defined range, consolidation, or key resistance/support level." },
  { slug: "macd-crossover", name: "MACD Crossover Strategy", summary: "Signal generated when the MACD line crosses its signal line, often filtered by the histogram and zero-line context." },
  { slug: "rsi-divergence", name: "RSI Divergence Strategy", summary: "Momentum-turn setup where price makes a new extreme but the RSI fails to confirm — a warning of exhaustion." },
  { slug: "bollinger-squeeze", name: "Bollinger Band Squeeze", summary: "Volatility-contraction setup: bands narrow to a multi-period low, foreshadowing an expansion move in either direction." },
  { slug: "moving-average-crossover", name: "Moving Average Crossover", summary: "General framework where any two moving averages of different lengths cross to signal a trend shift." },
  { slug: "supertrend-flip", name: "SuperTrend Flip Strategy", summary: "Trend-follow setup triggered when SuperTrend flips direction after a close on the opposite side of the band." },
  { slug: "gap-and-go", name: "Gap and Go", summary: "Intraday continuation setup on strong pre-market gaps that hold above the prior day's high on the open." },
  { slug: "opening-range-breakout", name: "Opening Range Breakout (ORB)", summary: "Enters on a break of the first N-minute high/low of the trading session, popular for index and large-cap plays." },
];

// ---------- Sectors ----------
export const SECTORS: SectorEntry[] = [
  { slug: "technology", name: "Technology" },
  { slug: "financials", name: "Financials" },
  { slug: "healthcare", name: "Healthcare" },
  { slug: "energy", name: "Energy" },
  { slug: "consumer", name: "Consumer" },
  { slug: "industrials", name: "Industrials" },
  { slug: "materials", name: "Materials" },
  { slug: "utilities", name: "Utilities" },
  { slug: "communication", name: "Communication Services" },
  { slug: "real-estate", name: "Real Estate" },
  { slug: "auto", name: "Automotive" },
  { slug: "media", name: "Media" },
  { slug: "fintech", name: "FinTech" },
  { slug: "banking", name: "Banking" },
];

// ---------- Exchanges ----------
export const EXCHANGES: ExchangeEntry[] = [
  { slug: "nasdaq", name: "NASDAQ", region: "us" },
  { slug: "nyse", name: "New York Stock Exchange", region: "us" },
  { slug: "nse", name: "National Stock Exchange of India", region: "india" },
  { slug: "bse", name: "Bombay Stock Exchange", region: "india" },
];

// ---------- Sub-analysis kinds attached to any stock ticker ----------
export const STOCK_SUB_ANALYSIS = [
  "rsi",
  "macd",
  "moving-average",
  "bollinger-bands",
  "fibonacci",
  "support-resistance",
  "price-prediction",
  "paper-trading",
  "backtest",
] as const;

export type StockSubAnalysis = (typeof STOCK_SUB_ANALYSIS)[number];

/** Top-N (by convention: prerender candidates). US stock universe ordering is used. */
export function topUsStocks(n: number) {
  return US_STOCK_UNIVERSE.slice(0, n);
}

/** Indian NIFTY / SENSEX heavyweights for prerender + sitemap. */
export const INDIA_TOP_STOCKS: {
  ticker: string;   // URL ticker, lowercase, no suffix (e.g. "reliance")
  symbol: string;   // Yahoo symbol e.g. "RELIANCE.NS"
  name: string;
  sector: string;
}[] = [
  { ticker: "reliance", symbol: "RELIANCE.NS", name: "Reliance Industries", sector: "Energy" },
  { ticker: "tcs", symbol: "TCS.NS", name: "Tata Consultancy Services", sector: "Technology" },
  { ticker: "hdfcbank", symbol: "HDFCBANK.NS", name: "HDFC Bank", sector: "Financials" },
  { ticker: "infy", symbol: "INFY.NS", name: "Infosys", sector: "Technology" },
  { ticker: "icicibank", symbol: "ICICIBANK.NS", name: "ICICI Bank", sector: "Financials" },
  { ticker: "hindunilvr", symbol: "HINDUNILVR.NS", name: "Hindustan Unilever", sector: "Consumer" },
  { ticker: "itc", symbol: "ITC.NS", name: "ITC Limited", sector: "Consumer" },
  { ticker: "sbin", symbol: "SBIN.NS", name: "State Bank of India", sector: "Financials" },
  { ticker: "bhartiartl", symbol: "BHARTIARTL.NS", name: "Bharti Airtel", sector: "Communication" },
  { ticker: "kotakbank", symbol: "KOTAKBANK.NS", name: "Kotak Mahindra Bank", sector: "Financials" },
  { ticker: "lt", symbol: "LT.NS", name: "Larsen & Toubro", sector: "Industrials" },
  { ticker: "axisbank", symbol: "AXISBANK.NS", name: "Axis Bank", sector: "Financials" },
  { ticker: "asianpaint", symbol: "ASIANPAINT.NS", name: "Asian Paints", sector: "Materials" },
  { ticker: "maruti", symbol: "MARUTI.NS", name: "Maruti Suzuki", sector: "Auto" },
  { ticker: "sunpharma", symbol: "SUNPHARMA.NS", name: "Sun Pharmaceutical", sector: "Healthcare" },
  { ticker: "titan", symbol: "TITAN.NS", name: "Titan Company", sector: "Consumer" },
  { ticker: "wipro", symbol: "WIPRO.NS", name: "Wipro", sector: "Technology" },
  { ticker: "hcltech", symbol: "HCLTECH.NS", name: "HCL Technologies", sector: "Technology" },
  { ticker: "ultracemco", symbol: "ULTRACEMCO.NS", name: "UltraTech Cement", sector: "Materials" },
  { ticker: "nestleind", symbol: "NESTLEIND.NS", name: "Nestlé India", sector: "Consumer" },
  { ticker: "bajfinance", symbol: "BAJFINANCE.NS", name: "Bajaj Finance", sector: "Financials" },
  { ticker: "adaniports", symbol: "ADANIPORTS.NS", name: "Adani Ports & SEZ", sector: "Industrials" },
  { ticker: "powergrid", symbol: "POWERGRID.NS", name: "Power Grid Corporation", sector: "Utilities" },
  { ticker: "ntpc", symbol: "NTPC.NS", name: "NTPC", sector: "Utilities" },
  { ticker: "tatamotors", symbol: "TATAMOTORS.NS", name: "Tata Motors", sector: "Auto" },
  { ticker: "tatasteel", symbol: "TATASTEEL.NS", name: "Tata Steel", sector: "Materials" },
  { ticker: "coalindia", symbol: "COALINDIA.NS", name: "Coal India", sector: "Energy" },
  { ticker: "onerc", symbol: "ONGC.NS", name: "Oil & Natural Gas Corp", sector: "Energy" },
  { ticker: "grasim", symbol: "GRASIM.NS", name: "Grasim Industries", sector: "Materials" },
  { ticker: "jsw-steel", symbol: "JSWSTEEL.NS", name: "JSW Steel", sector: "Materials" },
];

/** Resolve a stock URL ticker (e.g. "aapl", "reliance") to metadata + Yahoo symbol. */
export function resolveStockTicker(t: string):
  | { symbol: string; name: string; sector: string; region: "us" | "india"; domain?: string }
  | null {
  const lower = t.toLowerCase();
  const ind = INDIA_TOP_STOCKS.find((s) => s.ticker === lower);
  if (ind) return { symbol: ind.symbol, name: ind.name, sector: ind.sector, region: "india" };
  const us = US_STOCK_UNIVERSE.find((s) => s.symbol.toLowerCase() === lower);
  if (us) return { symbol: us.symbol, name: us.name, sector: us.sector, region: "us", domain: us.domain };
  return null;
}

/** Resolve a crypto slug to its Binance pair + name. */
export function resolveCryptoSlug(s: string): CryptoAsset | null {
  const lower = s.toLowerCase();
  return CRYPTO_ASSETS.find((c) => c.slug === lower) ?? null;
}
