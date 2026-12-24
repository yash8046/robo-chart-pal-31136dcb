export interface RecentlyViewedStock {
  symbol: string;
  name: string;
  price: number;
  changePercent: number;
  sector: string;
  lastViewed: number;
  viewCount: number;
  volume?: number;
}

export interface RecommendationStock {
  symbol: string;
  name: string;
  price: number;
  changePercent: number;
  sector: string;
  volume?: number;
  reason: string;
  tag: 'Based on your activity' | 'Trending in your interest' | 'High movement today' | `Popular in ${string}` | 'Trending';
  score: number;
}

export type TrackableStockView = {
  symbol: string;
  name: string;
  price?: number;
  changePercent?: number;
  sector?: string;
  volume?: number;
};

const RECENTLY_VIEWED_KEY = 'algoinsight-recently-viewed-stocks';
const ACTIVITY_EVENT = 'recently-viewed-stocks-updated';
const MAX_RECENTLY_VIEWED = 6;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const RECOMMENDATIONS_CACHE_KEY = 'algoinsight-recommendations-cache';

import { US_STOCK_UNIVERSE, US_STOCK_SET } from '@/data/usStockUniverse';

// No bundled quotes: price/change stay 0 until a live quote arrives, so an old
// number can never be shown as the current price.
const INDIAN_CANDIDATES: Omit<RecommendationStock, 'reason' | 'tag' | 'score'>[] = [
  { symbol: 'SBIN', name: 'State Bank of India', sector: 'Banking', price: 0, changePercent: 0, volume: 7200000 },
  { symbol: 'HDFCBANK', name: 'HDFC Bank', sector: 'Banking', price: 0, changePercent: 0, volume: 9100000 },
  { symbol: 'ICICIBANK', name: 'ICICI Bank', sector: 'Banking', price: 0, changePercent: 0, volume: 6800000 },
  { symbol: 'AXISBANK', name: 'Axis Bank', sector: 'Banking', price: 0, changePercent: 0, volume: 4300000 },
  { symbol: 'RELIANCE', name: 'Reliance Industries', sector: 'Energy', price: 0, changePercent: 0, volume: 5200000 },
  { symbol: 'ONGC', name: 'Oil and Natural Gas Corp', sector: 'Energy', price: 0, changePercent: 0, volume: 8500000 },
  { symbol: 'TCS', name: 'Tata Consultancy Services', sector: 'Technology', price: 0, changePercent: 0, volume: 1900000 },
  { symbol: 'INFY', name: 'Infosys', sector: 'Technology', price: 0, changePercent: 0, volume: 3900000 },
  { symbol: 'WIPRO', name: 'Wipro', sector: 'Technology', price: 0, changePercent: 0, volume: 4700000 },
  { symbol: 'TATAMOTORS', name: 'Tata Motors', sector: 'Auto', price: 0, changePercent: 0, volume: 6100000 },
  { symbol: 'M&M', name: 'Mahindra & Mahindra', sector: 'Auto', price: 0, changePercent: 0, volume: 2500000 },
  { symbol: 'MARUTI', name: 'Maruti Suzuki', sector: 'Auto', price: 0, changePercent: 0, volume: 780000 },
  { symbol: 'SUNPHARMA', name: 'Sun Pharma', sector: 'Healthcare', price: 0, changePercent: 0, volume: 2100000 },
  { symbol: 'CIPLA', name: 'Cipla', sector: 'Healthcare', price: 0, changePercent: 0, volume: 1800000 },
  { symbol: 'HINDUNILVR', name: 'Hindustan Unilever', sector: 'Consumer', price: 0, changePercent: 0, volume: 1300000 },
  { symbol: 'ITC', name: 'ITC', sector: 'Consumer', price: 0, changePercent: 0, volume: 9800000 },
];

// US candidates derived from the 250-stock universe (placeholder price/volume — live values fetched on render).
const US_CANDIDATES: Omit<RecommendationStock, 'reason' | 'tag' | 'score'>[] = US_STOCK_UNIVERSE.map((s) => ({
  symbol: s.symbol,
  name: s.name,
  sector: s.sector,
  price: 0,
  changePercent: 0,
  volume: 0,
}));

export const STOCK_CANDIDATES: Omit<RecommendationStock, 'reason' | 'tag' | 'score'>[] = [
  ...INDIAN_CANDIDATES,
  ...US_CANDIDATES,
];

const isUsCandidate = (symbol: string) => US_STOCK_SET.has(symbol);

function normalizeStock(stock: any): RecentlyViewedStock | null {
  if (!stock?.symbol) return null;
  return {
    symbol: String(stock.symbol),
    name: stock.name || stock.symbol,
    price: Number(stock.price || 0),
    changePercent: Number(stock.changePercent ?? stock.change ?? 0),
    sector: stock.sector || inferSector(stock.symbol),
    lastViewed: Number(stock.lastViewed || stock.viewedAt || Date.now()),
    viewCount: Number(stock.viewCount || 1),
    volume: stock.volume,
  };
}

function inferSector(symbol: string) {
  const match = STOCK_CANDIDATES.find((stock) => stock.symbol === symbol);
  return match?.sector || 'Market';
}

function recencyWeight(lastViewed: number) {
  const age = Date.now() - lastViewed;
  if (age < 60 * 60 * 1000) return 6;
  if (age < ONE_DAY_MS) return 4;
  if (age < 7 * ONE_DAY_MS) return 2;
  return 0;
}

function momentumWeight(changePercent: number) {
  const absChange = Math.abs(changePercent);
  if (absChange >= 4) return 5;
  if (absChange >= 3) return 4;
  if (absChange >= 2) return 3;
  return 0;
}

function getRecentScore(stock: RecentlyViewedStock) {
  return (stock.viewCount * 2) + recencyWeight(stock.lastViewed) + momentumWeight(stock.changePercent);
}

function saveRecentlyViewedStocks(items: RecentlyViewedStock[]) {
  localStorage.setItem(RECENTLY_VIEWED_KEY, JSON.stringify(items));
}

export function getRecentlyViewedStocks(): RecentlyViewedStock[] {
  try {
    const stored = localStorage.getItem(RECENTLY_VIEWED_KEY);
    const parsed = stored ? JSON.parse(stored) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeStock)
      .filter(Boolean)
      // Older versions stored stocks opened from an alert a second time, as "TCS.NS".
      .map((item) => ({ ...item!, symbol: item!.symbol.replace(/\.NS$/i, '') }))
      .filter((item, i, all) => all.findIndex((other) => other.symbol === item.symbol) === i)
      .sort((a, b) => getRecentScore(b as RecentlyViewedStock) - getRecentScore(a as RecentlyViewedStock))
      .slice(0, MAX_RECENTLY_VIEWED) as RecentlyViewedStock[];
  } catch {
    return [];
  }
}

export function trackStockView(stock: TrackableStockView) {
  try {
    const current = getRecentlyViewedStocks();
    const existing = current.find((item) => item.symbol === stock.symbol);
    const nextStock: RecentlyViewedStock = {
      symbol: stock.symbol,
      name: stock.name || existing?.name || stock.symbol,
      price: Number(stock.price ?? existing?.price ?? 0),
      changePercent: Number(stock.changePercent ?? existing?.changePercent ?? 0),
      sector: stock.sector || existing?.sector || inferSector(stock.symbol),
      lastViewed: Date.now(),
      viewCount: (existing?.viewCount || 0) + 1,
      volume: stock.volume ?? existing?.volume,
    };

    const next = [nextStock, ...current.filter((item) => item.symbol !== stock.symbol)]
      .sort((a, b) => b.lastViewed - a.lastViewed)
      .slice(0, MAX_RECENTLY_VIEWED);

    saveRecentlyViewedStocks(next);
    sessionStorage.removeItem('algoinsight-recommendations-cache');
    window.dispatchEvent(new Event(ACTIVITY_EVENT));
  } catch {
  }
}

export const addRecentlyViewedStock = trackStockView;

export function updateRecentlyViewedStock(stock: TrackableStockView) {
  try {
    const current = getRecentlyViewedStocks();
    const next = current.map((item) => item.symbol === stock.symbol
      ? {
          ...item,
          name: stock.name || item.name,
          price: Number(stock.price ?? item.price),
          changePercent: Number(stock.changePercent ?? item.changePercent),
          sector: stock.sector || item.sector,
          volume: stock.volume ?? item.volume,
        }
      : item);
    saveRecentlyViewedStocks(next);
    sessionStorage.removeItem('algoinsight-recommendations-cache');
    window.dispatchEvent(new Event(ACTIVITY_EVENT));
  } catch {
  }
}

function getTopSectors(recent: RecentlyViewedStock[]) {
  const counts = recent.reduce<Record<string, number>>((acc, stock) => {
    acc[stock.sector] = (acc[stock.sector] || 0) + stock.viewCount;
    return acc;
  }, {});
  return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([sector]) => sector);
}

function isSimilarPrice(candidatePrice: number, recent: RecentlyViewedStock[]) {
  if (!candidatePrice || recent.length === 0) return false;
  return recent.some((stock) => stock.price > 0 && candidatePrice >= stock.price * 0.8 && candidatePrice <= stock.price * 1.2);
}

export type RegionPreference = 'IN' | 'US';

export interface RecommendationOptions {
  /** Symbols the user has saved to their watchlist. Surfaced as a secondary tier. */
  watchlistSymbols?: string[];
  /** Symbols the user currently holds open positions in. Surfaced as a tertiary tier. */
  holdingsSymbols?: string[];
}

function buildRecommendation(
  candidate: Omit<RecommendationStock, 'reason' | 'tag' | 'score'>,
  index: number,
  recent: RecentlyViewedStock[],
  topSectors: string[],
  preferUs: boolean,
): RecommendationStock {
  const candidateIsUs = isUsCandidate(candidate.symbol);
  const regionMatch = candidateIsUs === preferUs;
  const sectorMatch = topSectors.includes(candidate.sector);
  const highMomentum = Math.abs(candidate.changePercent) >= 2;
  const similarPrice = isSimilarPrice(candidate.price, recent);
  const explorationBoost = index % 3 === 0 ? 2 : 0;
  const score =
    (regionMatch ? 12 : 0) +
    (sectorMatch ? 8 : 0) +
    (similarPrice ? 4 : 0) +
    momentumWeight(candidate.changePercent) +
    explorationBoost +
    ((candidate.volume || 0) > 5_000_000 ? 2 : 0);
  const tag: RecommendationStock['tag'] = sectorMatch
    ? `Popular in ${candidate.sector}`
    : highMomentum
      ? 'High movement today'
      : explorationBoost
        ? 'Trending'
        : 'Based on your activity';
  const reason = sectorMatch
    ? `Because you viewed ${candidate.sector}`
    : highMomentum
      ? 'High movement today'
      : similarPrice
        ? 'Similar price range'
        : 'Trending in your interest';
  return { ...candidate, score, reason, tag };
}

export function getRecommendations(
  regionPref: RegionPreference = 'IN',
  options: RecommendationOptions = {},
): RecommendationStock[] {
  const watchlistSymbols = options.watchlistSymbols ?? [];
  const holdingsSymbols = options.holdingsSymbols ?? [];
  const cacheKey = `${RECOMMENDATIONS_CACHE_KEY}:${regionPref}:${watchlistSymbols.join(',')}|${holdingsSymbols.join(',')}`;
  try {
    const cached = sessionStorage.getItem(cacheKey);
    if (cached) return JSON.parse(cached);
  } catch {
  }

  const recent = getRecentlyViewedStocks();
  const viewedSymbols = new Set(recent.map((stock) => stock.symbol));
  const topSectors = getTopSectors(recent);
  // Infer region from views when the user has activity; otherwise honour the prop.
  const recentUs = recent.filter((s) => isUsCandidate(s.symbol)).length;
  const recentIn = recent.length - recentUs;
  const preferUs = recent.length > 0 ? recentUs >= recentIn : regionPref === 'US';

  const watchSet = new Set(watchlistSymbols);
  const holdSet = new Set(holdingsSymbols);

  // Tier 1: NEW stocks — never viewed, not in watchlist, not in holdings.
  // These let the user explore the market beyond what they already track.
  const newCandidates = STOCK_CANDIDATES
    .filter((c) => !viewedSymbols.has(c.symbol) && !watchSet.has(c.symbol) && !holdSet.has(c.symbol))
    .map((c, i) => buildRecommendation(c, i, recent, topSectors, preferUs))
    .sort((a, b) => b.score - a.score);

  const preferredNew = newCandidates.filter((s) => isUsCandidate(s.symbol) === preferUs);
  const otherNew = newCandidates.filter((s) => isUsCandidate(s.symbol) !== preferUs);

  // Tier 2: watchlist symbols the user has saved but isn't actively viewing.
  const watchlistRecs = watchlistSymbols
    .map((sym) => STOCK_CANDIDATES.find((c) => c.symbol === sym))
    .filter((c): c is Omit<RecommendationStock, 'reason' | 'tag' | 'score'> => Boolean(c))
    .map((c, i) => ({
      ...buildRecommendation(c, i, recent, topSectors, preferUs),
      tag: 'Based on your activity' as const,
      reason: 'From your watchlist',
    }));

  // Tier 3: holdings.
  const holdingsRecs = holdingsSymbols
    .filter((sym) => !watchSet.has(sym))
    .map((sym) => STOCK_CANDIDATES.find((c) => c.symbol === sym))
    .filter((c): c is Omit<RecommendationStock, 'reason' | 'tag' | 'score'> => Boolean(c))
    .map((c, i) => ({
      ...buildRecommendation(c, i, recent, topSectors, preferUs),
      tag: 'Based on your activity' as const,
      reason: 'From your holdings',
    }));

  // Mix: NEW stocks first (4 from preferred region, 1 from other for discovery),
  // then 1 watchlist pick, then 1 holding — capped at 6 total. Falls back to
  // pure new-stock list when the user has no watchlist/holdings yet.
  const seen = new Set<string>();
  const dedupe = (arr: RecommendationStock[]) => arr.filter((s) => {
    if (seen.has(s.symbol)) return false;
    seen.add(s.symbol);
    return true;
  });

  const newSlice = dedupe([...preferredNew.slice(0, 4), ...otherNew.slice(0, 1)]);
  const watchSlice = dedupe(watchlistRecs).slice(0, 1);
  const holdSlice = dedupe(holdingsRecs).slice(0, 1);

  let recommendations = [...newSlice, ...watchSlice, ...holdSlice];
  // Backfill to 6 if watchlist/holdings were empty.
  if (recommendations.length < 6) {
    const fill = dedupe([...preferredNew, ...otherNew]).slice(0, 6 - recommendations.length);
    recommendations = [...recommendations, ...fill];
  }
  recommendations = recommendations.slice(0, 6);

  try {
    sessionStorage.setItem(cacheKey, JSON.stringify(recommendations));
  } catch {
  }

  return recommendations;
}

export function clearStockPersonalizationCache() {
  try {
    sessionStorage.removeItem(RECOMMENDATIONS_CACHE_KEY);
    sessionStorage.removeItem(`${RECOMMENDATIONS_CACHE_KEY}:IN`);
    sessionStorage.removeItem(`${RECOMMENDATIONS_CACHE_KEY}:US`);
    localStorage.removeItem('explore-movers-cache');
  } catch {
  }
}

export function getPersonalizationEventName() {
  return ACTIVITY_EVENT;
}
