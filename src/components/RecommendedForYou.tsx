import { useNavigate } from 'react-router-dom';
import StockGridSection from '@/components/StockGridSection';
import { usePersonalization } from '@/hooks/usePersonalization';

export default function RecommendedForYou() {
  const navigate = useNavigate();
  const { recommendations } = usePersonalization();

  if (recommendations.length === 0) return null;

  return (
    <StockGridSection
      title="Recommended for You"
      subtitle="Based on your activity"
      stocks={recommendations.map((stock) => ({
        symbol: stock.symbol,
        name: stock.name,
        price: stock.price,
        change: stock.changePercent,
        currency: '₹' as const,
      }))}
      onStockClick={(symbol) => navigate(`/stock/${symbol}`)}
      onViewMore={() => navigate('/recommendations')}
    />
  );
}
