import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import StockGridSection from '@/components/StockGridSection';
import { usePersonalization } from '@/hooks/usePersonalization';
import { getUsdToInrRate } from '@/lib/exchangeRate';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { useFeatureEnabled } from '@/lib/featureFlags';
import { useAuth } from '@/contexts/AuthContext';
import { useTradingStore } from '@/stores/tradingStore';


type RecommendationGridStock = {
  symbol: string;
  name: string;
  price: number;
  change: number;
  currency: '₹';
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
  const usMarketEnabled = useFeatureEnabled('us_market_enabled');
  const inMarketEnabled = useFeatureEnabled('india_market_enabled', true);
  const [liveStocks, setLiveStocks] = useState<RecommendationGridStock[]>([]);

  const visibleRecommendations = useMemo(
    () => recommendations.filter((stock) => {
      const isUs = US_RECOMMENDATION_SYMBOLS.has(stock.symbol.toUpperCase());
      if (isUs) return usMarketEnabled;
      return inMarketEnabled;
    }),
    [recommendations, usMarketEnabled, inMarketEnabled],
  );

  const fallbackStocks = useMemo<RecommendationGridStock[]>(() => visibleRecommendations.map((stock) => ({
    symbol: stock.symbol,
    name: stock.name,
    price: stock.price,
    change: stock.changePercent,
    currency: '₹' as const,
  })), [visibleRecommendations]);

  useEffect(() => {
    let active = true;
    setLiveStocks([]);

    Promise.allSettled(visibleRecommendations.map(async (stock) => {
      const isUsStock = US_RECOMMENDATION_SYMBOLS.has(stock.symbol.toUpperCase());
      const data = await fetchYahooFinanceData(stock.symbol, 'SD_1D', false, isUsStock ? 'US' : 'IN');
      const usdToInr = isUsStock || data.currency === 'USD' ? await getUsdToInrRate() : 1;
      const price = Number(data.regularMarketPrice || stock.price || 0) * usdToInr;
      const previousClose = Number(data.previousClose || 0) * usdToInr;
      const change = previousClose > 0 ? ((price - previousClose) / previousClose) * 100 : stock.changePercent;

      // Sparkline shape only depends on relative movement, so the source-currency
      // closes work as-is even though `price` is converted to INR.
      const closes = (data.candles || [])
        .map((c) => Number(c.close))
        .filter((n) => Number.isFinite(n) && n > 0);
      const spark = closes.length > 1 ? downsample(closes, 32) : undefined;

      return {
        symbol: stock.symbol,
        name: stock.name,
        price,
        change,
        currency: '₹' as const,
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

  if (visibleRecommendations.length === 0) return null;

  return (
    <StockGridSection
      title="Stocks You May Like"
      subtitle="Based on your activity"
      stocks={liveStocks.length > 0 ? liveStocks : fallbackStocks}
      onStockClick={(symbol) => navigate(`/stock/${symbol}`)}
      onViewMore={() => navigate('/recommendations')}
    />
  );
}
