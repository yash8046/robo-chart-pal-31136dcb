import { CRYPTO_PAIRS } from '@/stores/cryptoStore';

export interface RecentlyViewedCrypto {
  symbol: string;
  name: string;
  baseAsset: string;
  price: number;
  changePercent: number;
  sector: string;
  lastViewed: number;
  viewCount: number;
}

export interface RecommendationCrypto {
  symbol: string;
  name: string;
  baseAsset: string;
  price: number;
  changePercent: number;
  sector: string;
  reason: string;
  tag: 'Based on your activity' | 'High movement today' | `Popular in ${string}` | 'Trending';
  score: number;
}

export type TrackableCryptoView = {
  symbol: string;
  name?: string;
  baseAsset?: string;
  price?: number;
  changePercent?: number;
  sector?: string;
};

const RECENTLY_VIEWED_KEY = 'algoinsight-recently-viewed-crypto';
const RECOMMENDATIONS_CACHE_KEY = 'algoinsight-crypto-recommendations-cache';
const ACTIVITY_EVENT = 'recently-viewed-crypto-updated';
const MAX_RECENTLY_VIEWED = 6;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const ALL_TIME_FAVORITE_SYMBOLS = new Set(['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'LINKUSDT']);

const CRYPTO_SECTORS: Record<string, string> = {
  BTC: 'Store of Value', ETH: 'Smart Contracts', BNB: 'Exchange', SOL: 'Smart Contracts', XRP: 'Payments', DOGE: 'Meme',
  ADA: 'Smart Contracts', AVAX: 'Smart Contracts', DOT: 'Interoperability', LINK: 'Oracle', LTC: 'Payments', UNI: 'DeFi',
  AAVE: 'DeFi', MKR: 'DeFi', RENDER: 'AI', FET: 'AI', INJ: 'DeFi', ARB: 'Layer 2', OP: 'Layer 2', SUI: 'Layer 1',
};

const CRYPTO_CANDIDATES: Omit<RecommendationCrypto, 'reason' | 'tag' | 'score'>[] = CRYPTO_PAIRS.slice(0, 40).map((pair, index) => ({
  symbol: pair.symbol,
  name: pair.label,
  baseAsset: pair.baseAsset,
  sector: CRYPTO_SECTORS[pair.baseAsset] || (index % 3 === 0 ? 'Layer 1' : index % 3 === 1 ? 'DeFi' : 'Market'),
  price: 0,
  changePercent: 0,
}));

function inferPair(symbol: string) {
  return CRYPTO_PAIRS.find((pair) => pair.symbol === symbol);
}

function inferSector(symbol: string, baseAsset?: string) {
  const asset = baseAsset || inferPair(symbol)?.baseAsset || symbol.replace(/USDT$/, '');
  return CRYPTO_SECTORS[asset] || 'Market';
}

function normalizeCrypto(item: any): RecentlyViewedCrypto | null {
  if (!item?.symbol) return null;
  const pair = inferPair(String(item.symbol));
  const baseAsset = item.baseAsset || pair?.baseAsset || String(item.symbol).replace(/USDT$/, '');
  return {
    symbol: String(item.symbol),
    name: item.name || pair?.label || item.symbol,
    baseAsset,
    price: Number(item.price || 0),
    changePercent: Number(item.changePercent ?? 0),
    sector: item.sector || inferSector(String(item.symbol), baseAsset),
    lastViewed: Number(item.lastViewed || Date.now()),
    viewCount: Number(item.viewCount || 1),
  };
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
  if (absChange >= 6) return 5;
  if (absChange >= 4) return 4;
  if (absChange >= 2) return 3;
  return 0;
}

function getRecentScore(item: RecentlyViewedCrypto) {
  return (item.viewCount * 2) + recencyWeight(item.lastViewed) + momentumWeight(item.changePercent);
}

function saveRecentlyViewedCrypto(items: RecentlyViewedCrypto[]) {
  localStorage.setItem(RECENTLY_VIEWED_KEY, JSON.stringify(items));
}

export function getRecentlyViewedCrypto(): RecentlyViewedCrypto[] {
  try {
    const stored = localStorage.getItem(RECENTLY_VIEWED_KEY);
    const parsed = stored ? JSON.parse(stored) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeCrypto)
      .filter(Boolean)
      .sort((a, b) => getRecentScore(b as RecentlyViewedCrypto) - getRecentScore(a as RecentlyViewedCrypto))
      .slice(0, MAX_RECENTLY_VIEWED) as RecentlyViewedCrypto[];
  } catch {
    return [];
  }
}

export function trackCryptoView(crypto: TrackableCryptoView) {
  try {
    const current = getRecentlyViewedCrypto();
    const existing = current.find((item) => item.symbol === crypto.symbol);
    const pair = inferPair(crypto.symbol);
    const baseAsset = crypto.baseAsset || pair?.baseAsset || existing?.baseAsset || crypto.symbol.replace(/USDT$/, '');
    const nextCrypto: RecentlyViewedCrypto = {
      symbol: crypto.symbol,
      name: crypto.name || pair?.label || existing?.name || crypto.symbol,
      baseAsset,
      price: Number(crypto.price ?? existing?.price ?? 0),
      changePercent: Number(crypto.changePercent ?? existing?.changePercent ?? 0),
      sector: crypto.sector || existing?.sector || inferSector(crypto.symbol, baseAsset),
      lastViewed: Date.now(),
      viewCount: (existing?.viewCount || 0) + 1,
    };
    const next = [nextCrypto, ...current.filter((item) => item.symbol !== crypto.symbol)]
      .sort((a, b) => b.lastViewed - a.lastViewed)
      .slice(0, MAX_RECENTLY_VIEWED);
    saveRecentlyViewedCrypto(next);
    sessionStorage.removeItem(RECOMMENDATIONS_CACHE_KEY);
    window.dispatchEvent(new Event(ACTIVITY_EVENT));
  } catch {
  }
}

export function updateRecentlyViewedCrypto(crypto: TrackableCryptoView) {
  try {
    const current = getRecentlyViewedCrypto();
    const next = current.map((item) => item.symbol === crypto.symbol
      ? {
          ...item,
          name: crypto.name || item.name,
          baseAsset: crypto.baseAsset || item.baseAsset,
          price: Number(crypto.price ?? item.price),
          changePercent: Number(crypto.changePercent ?? item.changePercent),
          sector: crypto.sector || item.sector,
        }
      : item);
    saveRecentlyViewedCrypto(next);
    sessionStorage.removeItem(RECOMMENDATIONS_CACHE_KEY);
    window.dispatchEvent(new Event(ACTIVITY_EVENT));
  } catch {
  }
}

function getTopSectors(recent: RecentlyViewedCrypto[]) {
  const counts = recent.reduce<Record<string, number>>((acc, item) => {
    acc[item.sector] = (acc[item.sector] || 0) + item.viewCount;
    return acc;
  }, {});
  return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([sector]) => sector);
}

export function getCryptoRecommendations(): RecommendationCrypto[] {
  try {
    const cached = sessionStorage.getItem(RECOMMENDATIONS_CACHE_KEY);
    if (cached) return JSON.parse(cached);
  } catch {
  }

  const recent = getRecentlyViewedCrypto();
  const viewedSymbols = new Set(recent.map((item) => item.symbol));
  const topSectors = getTopSectors(recent);

  const ranked = CRYPTO_CANDIDATES
    .filter((candidate) => !viewedSymbols.has(candidate.symbol) && !ALL_TIME_FAVORITE_SYMBOLS.has(candidate.symbol))
    .map((candidate, index) => {
      const sectorMatch = topSectors.includes(candidate.sector);
      const explorationBoost = index % 4 === 0 ? 3 : 0;
      const score = (sectorMatch ? 8 : 0) + momentumWeight(candidate.changePercent) + explorationBoost;
      const tag: RecommendationCrypto['tag'] = sectorMatch ? `Popular in ${candidate.sector}` : explorationBoost ? 'Trending' : 'Based on your activity';
      const reason = sectorMatch ? `Because you viewed ${candidate.sector}` : 'Trending in crypto markets';
      return { ...candidate, score, reason, tag };
    })
    .sort((a, b) => b.score - a.score);

  const recommendations = ranked.slice(0, 6);
  try {
    sessionStorage.setItem(RECOMMENDATIONS_CACHE_KEY, JSON.stringify(recommendations));
  } catch {
  }
  return recommendations;
}

export function getCryptoPersonalizationEventName() {
  return ACTIVITY_EVENT;
}