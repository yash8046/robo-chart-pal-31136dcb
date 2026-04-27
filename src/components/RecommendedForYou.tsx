import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import StockGridSection from '@/components/StockGridSection';
import { usePersonalization } from '@/hooks/usePersonalization';
import { getUsdToInrRate } from '@/lib/exchangeRate';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';

type RecommendationGridStock = {
  symbol: string;
  name: string;
  price: number;
  change: number;
  currency: '₹';
};

const US_RECOMMENDATION_SYMBOLS = new Set(['AAPL', 'TSLA', 'NVDA']);

export default function RecommendedForYou() {
  const navigate = useNavigate();
  const { recommendations } = usePersonalization();
  const [liveStocks, setLiveStocks] = useState<RecommendationGridStock[]>([]);

  const fallbackStocks = useMemo<RecommendationGridStock[]>(() => recommendations.map((stock) => ({
    symbol: stock.symbol,
    name: stock.name,
    price: stock.price,
    change: stock.changePercent,
    currency: '₹' as const,
  })), [recommendations]);

  useEffect(() => {
    let active = true;
    setLiveStocks([]);

    Promise.allSettled(recommendations.map(async (stock) => {
      const isUsStock = US_RECOMMENDATION_SYMBOLS.has(stock.symbol.toUpperCase());
      const data = await fetchYahooFinanceData(stock.symbol, 'SD_1D', false, isUsStock ? 'US' : 'IN');
      const usdToInr = isUsStock || data.currency === 'USD' ? await getUsdToInrRate() : 1;
      const price = Number(data.regularMarketPrice || stock.price || 0) * usdToInr;
      const previousClose = Number(data.previousClose || 0) * usdToInr;
      const change = previousClose > 0 ? ((price - previousClose) / previousClose) * 100 : stock.changePercent;

      return {
        symbol: stock.symbol,
        name: stock.name,
        price,
        change,
        currency: '₹' as const,
      };
    })).then((results) => {
      if (!active) return;
      const hydrated = results
        .map((result, index) => result.status === 'fulfilled' ? result.value : fallbackStocks[index])
        .filter(Boolean);
      setLiveStocks(hydrated);
    });

    return () => { active = false; };
  }, [fallbackStocks, recommendations]);

  if (recommendations.length === 0) return null;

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
