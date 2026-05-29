import { formatINR, formatMoneyINR, formatCompactINR as formatCompact } from '@/lib/exchangeRate';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';
import { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import CryptoLogo from '@/components/CryptoLogo';
import { useCryptoPersonalization } from '@/hooks/useCryptoPersonalization';
import { fetchAllTickers } from '@/lib/binanceApi';
import { useCryptoStore } from '@/stores/cryptoStore';

type CryptoListItem = {
  symbol: string;
  name: string;
  baseAsset: string;
  price: number;
  changePercent: number;
};

const formatPrice = (price: number) =>
  price > 0 ? formatMoneyINR(price, { decimals: 2 }) : '—';

function CryptoListRow({ crypto, onClick }: { crypto: CryptoListItem; onClick: () => void }) {
  const isGain = crypto.changePercent >= 0;

  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center justify-between gap-3 rounded-2xl glass-surface px-4 py-3 text-left transition-all duration-200 active:scale-[0.98]"
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <CryptoLogo baseAsset={crypto.baseAsset} size={32} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-bold text-foreground">{crypto.baseAsset}</p>
          <p className="truncate text-[11px] font-medium text-muted-foreground">{crypto.name}</p>
        </div>
      </div>

      <div className="text-right">
        <p className="text-[14px] font-bold text-foreground">{formatPrice(crypto.price)}</p>
        <p className={`text-[12px] font-semibold ${isGain ? 'text-gain' : 'text-loss'}`}>
          {isGain ? '+' : ''}{crypto.changePercent.toFixed(2)}%
        </p>
      </div>
    </button>
  );
}

export default function CryptoListPage() {
  const navigate = useNavigate();
  const { recommendations } = useCryptoPersonalization();
  const { usdToInr } = useCryptoStore();
  const [items, setItems] = useState<CryptoListItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      const symbols = recommendations.map((c) => c.symbol);
      if (symbols.length === 0) {
        setItems([]);
        setLoading(false);
        return;
      }
      try {
        const tickerMap = await fetchAllTickers(symbols);
        if (!mounted) return;
        setItems(recommendations.map((crypto) => {
          const ticker = tickerMap.get(crypto.symbol.toUpperCase());
          return {
            symbol: crypto.symbol,
            name: crypto.name,
            baseAsset: crypto.baseAsset,
            price: ticker ? parseFloat(ticker.lastPrice) * usdToInr : crypto.price,
            changePercent: ticker ? parseFloat(ticker.priceChangePercent) : crypto.changePercent,
          };
        }));
      } catch {
        if (mounted) {
          setItems(recommendations.map((crypto) => ({
            symbol: crypto.symbol,
            name: crypto.name,
            baseAsset: crypto.baseAsset,
            price: crypto.price,
            changePercent: crypto.changePercent,
          })));
        }
      } finally {
        if (mounted) setLoading(false);
      }
    };
    load();
    return () => { mounted = false; };
  }, [recommendations, usdToInr]);

  return (
    <main className="min-h-[100dvh] bg-background pb-28">
      <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-border/30 bg-background/95 px-4 pb-3 pt-[max(0.75rem,calc(env(safe-area-inset-top,0px)+0.75rem))] backdrop-blur-xl">
        <button type="button" onClick={() => navigate(-1)} className="rounded-full p-2 active:scale-95">
          <ArrowLeft className="h-5 w-5 text-foreground" />
        </button>
        <div>
          <h1 className="text-base font-semibold text-foreground">Crypto You May Like</h1>
          <p className="text-[11px] font-medium text-muted-foreground">{items.length || ''} {items.length ? 'coins' : 'Full list'}</p>
        </div>
      </div>

      <div className="space-y-2 px-4 py-4">
        {loading ? (
          Array.from({ length: 8 }).map((_, index) => (
            <div key={index} className="h-[68px] animate-pulse rounded-2xl glass-surface" />
          ))
        ) : (
          items.map((crypto) => (
            <CryptoListRow key={crypto.symbol} crypto={crypto} onClick={() => navigate(`/crypto/${crypto.symbol}`)} />
          ))
        )}
      </div>
    </main>
  );
}
