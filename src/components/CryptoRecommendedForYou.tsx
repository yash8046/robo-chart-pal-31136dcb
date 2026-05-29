import { formatMoneyINR as __fmtMoney } from '@/lib/exchangeRate';
import { useActiveCurrency as __useActiveCurrency } from '@/hooks/useActiveCurrency';
import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import CryptoLogo from '@/components/CryptoLogo';
import Sparkline from '@/components/Sparkline';
import { useCryptoPersonalization } from '@/hooks/useCryptoPersonalization';
import { fetchAllTickers, fetchKlines } from '@/lib/binanceApi';
import { useCryptoStore } from '@/stores/cryptoStore';

type CryptoCardItem = {
  symbol: string;
  name: string;
  baseAsset: string;
  price: number;
  changePercent: number;
};

const formatPrice = (price: number) => price > 0 ? `₹${price.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : '—';

const getChangeAmount = (price: number, changePercent: number) => {
  const previousPrice = changePercent <= -100 ? 0 : price / (1 + changePercent / 100);
  return price - previousPrice;
};

// Shared sparkline cache (5-minute TTL) — same key namespace as CryptoTopMovers
// so both components benefit from each other's fetches.
const SPARK_TTL = 5 * 60_000;
const sparkCache: Record<string, { data: number[]; ts: number }> = (() => {
  try { return JSON.parse(localStorage.getItem('crypto-spark-cache') || '{}'); } catch { return {}; }
})();
function persistSparkCache() {
  try { localStorage.setItem('crypto-spark-cache', JSON.stringify(sparkCache)); } catch {}
}

function CryptoCard({ crypto, spark, onClick }: { crypto: CryptoCardItem; spark?: number[]; onClick: () => void }) {
  const changeAmount = getChangeAmount(crypto.price, crypto.changePercent);

  return (
    <button
      type="button"
      onClick={onClick}
      className="min-h-[110px] rounded-3xl glass-surface p-4 text-left shadow-sm transition-all duration-200 hover:scale-[1.02] hover:shadow-md active:scale-[0.98]"
    >
      <div className="mb-2 flex items-start gap-2.5">
        <CryptoLogo baseAsset={crypto.baseAsset} size={28} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[12px] font-bold text-foreground">{crypto.baseAsset}</p>
          <p className="truncate text-[10px] font-medium text-muted-foreground">{crypto.name}</p>
        </div>
      </div>
      <div className="flex items-end justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[16px] font-bold text-foreground">{formatPrice(crypto.price)}</p>
          <p className={`mt-1 truncate text-[12px] font-semibold ${crypto.changePercent >= 0 ? 'text-gain' : 'text-loss'}`}>
            {crypto.changePercent >= 0 ? '+' : ''}{crypto.changePercent.toFixed(2)}%
            {Number.isFinite(changeAmount) && Math.abs(changeAmount) > 0 && (
              <span className="ml-1 text-[10px] font-bold opacity-80">
                ({changeAmount >= 0 ? '+' : ''}₹{Math.abs(changeAmount).toLocaleString('en-IN', { maximumFractionDigits: 2 })})
              </span>
            )}
          </p>
        </div>
        {spark && spark.length > 1 && (
          <Sparkline data={spark} positive={crypto.changePercent >= 0} width={56} height={24} className="hidden md:block shrink-0 opacity-90" />
        )}
      </div>
    </button>
  );
}

function ViewMoreCard({ items, visibleCount, onClick }: { items: CryptoCardItem[]; visibleCount: number; onClick: () => void }) {
  const preview = items.slice(visibleCount, visibleCount + 5);

  return (
    <button
      type="button"
      onClick={onClick}
      className="min-h-[110px] rounded-3xl glass-surface p-4 text-left shadow-sm transition-all duration-200 hover:scale-[1.02] hover:shadow-md active:scale-[0.98]"
    >
      <div className="mb-4 flex h-9 items-center">
        {preview.map((crypto, index) => (
          <div key={crypto.symbol} className={index === 0 ? '' : '-ml-2'}>
            <CryptoLogo baseAsset={crypto.baseAsset} size={28} />
          </div>
        ))}
      </div>
      <div className="flex items-center gap-1 text-[13px] font-semibold text-foreground">
        <span>View More</span>
        <ArrowRight className="h-3.5 w-3.5" />
      </div>
      <p className="mt-1 text-[10px] font-medium text-muted-foreground">Full list</p>
    </button>
  );
}

export default function CryptoRecommendedForYou({ onSelect }: { onSelect: (symbol: string) => void }) {
  const navigate = useNavigate();
  const { recommendations } = useCryptoPersonalization();
  const { usdToInr } = useCryptoStore();
  const [pricedItems, setPricedItems] = useState<CryptoCardItem[]>([]);
  const [sparks, setSparks] = useState<Record<string, number[]>>(() => {
    const out: Record<string, number[]> = {};
    for (const [k, v] of Object.entries(sparkCache)) out[k] = v.data;
    return out;
  });

  useEffect(() => {
    let mounted = true;
    const loadPrices = async () => {
      const symbols = recommendations.map((crypto) => crypto.symbol);
      if (symbols.length === 0) {
        setPricedItems([]);
        return;
      }
      try {
        const tickerMap = await fetchAllTickers(symbols);
        if (!mounted) return;
        setPricedItems(recommendations.map((crypto) => {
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
          setPricedItems(recommendations.map((crypto) => ({
            symbol: crypto.symbol,
            name: crypto.name,
            baseAsset: crypto.baseAsset,
            price: crypto.price,
            changePercent: crypto.changePercent,
          })));
        }
      }
    };
    loadPrices();
    return () => { mounted = false; };
  }, [recommendations, usdToInr]);

  // Lazy-load 24h sparkline klines for the recommendation symbols.
  const symbolsKey = recommendations.map((c) => c.symbol).join('|');
  useEffect(() => {
    const symbols = recommendations.map((c) => c.symbol);
    if (symbols.length === 0) return;
    let cancelled = false;
    (async () => {
      const updates: Record<string, number[]> = {};
      await Promise.allSettled(symbols.map(async (sym) => {
        const cached = sparkCache[sym];
        if (cached && Date.now() - cached.ts < SPARK_TTL) return;
        try {
          const klines = await fetchKlines(sym, '1h', 24);
          const closes = (klines || []).map((k) => k.close).filter((n) => Number.isFinite(n) && n > 0);
          if (closes.length > 1) {
            updates[sym] = closes;
            sparkCache[sym] = { data: closes, ts: Date.now() };
          }
        } catch {}
      }));
      if (!cancelled && Object.keys(updates).length) {
        persistSparkCache();
        setSparks((prev) => ({ ...prev, ...updates }));
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbolsKey]);

  if (recommendations.length === 0) return null;

  const items = pricedItems.length > 0 ? pricedItems : recommendations;
  const visibleItems = items.slice(0, 3);

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between px-1">
        <div>
          <h2 className="text-[13px] font-semibold text-foreground">Crypto You May Like</h2>
          <p className="text-[10px] font-medium text-muted-foreground">Based on your activity</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {visibleItems.map((crypto) => (
          <CryptoCard
            key={crypto.symbol}
            crypto={crypto}
            spark={sparks[crypto.symbol]}
            onClick={() => onSelect(crypto.symbol)}
          />
        ))}
        {items.length > 3 && <ViewMoreCard items={items} visibleCount={3} onClick={() => navigate('/crypto-recommendations')} />}
      </div>
    </section>
  );
}
