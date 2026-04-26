export interface RecentlyViewedStock {
  symbol: string;
  name: string;
  changePercent: number;
  viewedAt: number;
}

const RECENTLY_VIEWED_KEY = 'algoinsight-recently-viewed-stocks';
const MAX_RECENTLY_VIEWED = 20;

export function getRecentlyViewedStocks(): RecentlyViewedStock[] {
  try {
    const stored = localStorage.getItem(RECENTLY_VIEWED_KEY);
    const parsed = stored ? JSON.parse(stored) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function addRecentlyViewedStock(stock: Omit<RecentlyViewedStock, 'viewedAt'>) {
  try {
    const current = getRecentlyViewedStocks().filter((item) => item.symbol !== stock.symbol);
    const next = [{ ...stock, viewedAt: Date.now() }, ...current].slice(0, MAX_RECENTLY_VIEWED);
    localStorage.setItem(RECENTLY_VIEWED_KEY, JSON.stringify(next));
    window.dispatchEvent(new Event('recently-viewed-stocks-updated'));
  } catch {
  }
}
