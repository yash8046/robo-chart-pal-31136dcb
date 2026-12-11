import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import StockGridSection from '@/components/StockGridSection';
import { usePersonalization } from '@/hooks/usePersonalization';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { useFeatureEnabled } from '@/lib/featureFlags';
import { useAuth } from '@/contexts/AuthContext';
import { useTradingStore } from '@/stores/tradingStore';
import { useUserRegion } from '@/hooks/useUserRegion';
import { useLiveStockPrices } from '@/hooks/useLivePrice';


type RecommendationGridStock = {
  symbol: string;
  name: string;
  price: number;
  change: number;
  currency: '₹' | '$';
  spark?: number[];
};

import { US_STOCK_SET } from '@/data/usStockUniverse';

const US_RECOMMENDATION_SYMBOLS = US_STOCK_SET;

function downsample(values: number[], maxPoints = 32): number[] {
  if (values.length <= maxPoints) return values;
  const step = Math.ceil(values.length / maxPoints);
  return values.filter((_, i) => i % step === 0);
}

export default function RecommendedForYou() {
  const navigate = useNavigate();
  const { recommendations } = usePersonalization();
  const { user, isGuest } = useAuth();
  const { user_region } = useUserRegion();
  const marketRegion = useTradingStore((s) => s.marketRegion);
  const usMarketEnabled = useFeatureEnabled('us_market_enabled');
  const inMarketEnabled = useFeatureEnabled('india_market_enabled', true);
  const [liveStocks, setLiveStocks] = useState<RecommendationGridStock[]>([]);

  // Global accounts (guest or logged-in) should see US picks first, then Indian.
  const isGlobalAccount = (!user || isGuest)
    ? marketRegion === 'US'
    : user_region === 'GLOBAL';
  const preferUsFirst = isGlobalAccount;

  const visibleRecommendations = useMemo(
    () => {
      const filtered = recommendations.filter((stock) => {
        const isUs = US_RECOMMENDATION_SYMBOLS.has(stock.symbol.toUpperCase());
        if (isUs) return usMarketEnabled || preferUsFirst;
        return inMarketEnabled;
      });
      if (!preferUsFirst) return filtered;
      // Stable sort: US first, then IN — preserves original order within each group.
      return [...filtered].sort((a, b) => {
        const aUs = US_RECOMMENDATION_SYMBOLS.has(a.symbol.toUpperCase()) ? 0 : 1;
        const bUs = US_RECOMMENDATION_SYMBOLS.has(b.symbol.toUpperCase()) ? 0 : 1;
        return aUs - bUs;
      });
    },
    [recommendations, usMarketEnabled, inMarketEnabled, preferUsFirst],
  );


  const fallbackStocks = useMemo<RecommendationGridStock[]>(() => visibleRecommendations.map((stock) => ({
    symbol: stock.symbol,
    name: stock.name,
    price: stock.price,
    change: stock.changePercent,
    currency: (US_RECOMMENDATION_SYMBOLS.has(stock.symbol.toUpperCase()) ? '$' : '₹') as '₹' | '$',
  })), [visibleRecommendations]);

  useEffect(() => {
    let active = true;
    setLiveStocks([]);

    Promise.allSettled(visibleRecommendations.map(async (stock) => {
      const isUsStock = US_RECOMMENDATION_SYMBOLS.has(stock.symbol.toUpperCase());
      const data = await fetchYahooFinanceData(stock.symbol, 'SD_1D', false, isUsStock ? 'US' : 'IN');
      // Keep prices in their SOURCE currency — the grid converts them into the
      // account's display currency (region setting) so a US stock shows in INR
      // for an India account and in USD for a Global account.
      const isUsdQuote = isUsStock || data.currency === 'USD';
      const price = Number(data.regularMarketPrice || stock.price || 0);
      const previousClose = Number(data.previousClose || 0);
      const change = previousClose > 0 ? ((price - previousClose) / previousClose) * 100 : stock.changePercent;

      // Sparkline shape only depends on relative movement, so source-currency
      // closes work as-is.
      const closes = (data.candles || [])
        .map((c) => Number(c.close))
        .filter((n) => Number.isFinite(n) && n > 0);
      const spark = closes.length > 1 ? downsample(closes, 32) : undefined;

      return {
        symbol: stock.symbol,
        name: stock.name,
        price,
        change,
        currency: (isUsdQuote ? '$' : '₹') as '₹' | '$',
        spark,
      };
    })).then((results) => {
      if (!active) return;
      const hydrated = results
        .map((result, index) => result.status === 'fulfilled' ? result.value : fallbackStocks[index])
        .filter(Boolean);
      setLiveStocks(hydrated);
    });

    return () => { active = false; };
  }, [fallbackStocks, visibleRecommendations]);

  // Subscribe each visible symbol to the live-market bootstrap so the cards
  // tick via the upstream (Indian) / Yahoo (US) instead of staying frozen on the
  // first fetch. The bootstrap loop already prefers the upstream for IN symbols.
  const liveEntries = useMemo(() => visibleRecommendations.map(stock => {
    const isUs = US_RECOMMENDATION_SYMBOLS.has(stock.symbol.toUpperCase());
    return {
      key: stock.symbol.toUpperCase(),
      meta: {
        yahooSymbol: isUs ? stock.symbol : `${stock.symbol}.NS`,
        region: (isUs ? 'US' : 'IN') as 'US' | 'IN',
        refreshMs: 2_000,
      },
    };
  }), [visibleRecommendations]);
  const livePrices = useLiveStockPrices(liveEntries);

  // Merge live-price overlay onto the base liveStocks array so we keep the
  // sparkline from the initial Yahoo fetch while the card value ticks fresh.
  const merged = useMemo(() => {
    const base = liveStocks.length > 0 ? liveStocks : fallbackStocks;
    return base.map(s => {
      const live = livePrices[s.symbol.toUpperCase()];
      if (!live || !(live.price > 0)) return s;
      return { ...s, price: live.price, change: live.changePct ?? s.change };
    });
  }, [liveStocks, fallbackStocks, livePrices]);

  if (visibleRecommendations.length === 0) return null;

  return (
    <StockGridSection
      title="Stocks You May Like"
      subtitle="Based on your activity"
      stocks={merged}
      onStockClick={(symbol) => navigate(`/stock/${symbol}`)}
      onViewMore={() => navigate('/recommendations')}
    />
  );
}
