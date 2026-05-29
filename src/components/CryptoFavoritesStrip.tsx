import { formatMoneyINR as __fmtMoney } from '@/lib/exchangeRate';
import { useActiveCurrency as __useActiveCurrency } from '@/hooks/useActiveCurrency';
import { useEffect, useState, useRef } from 'react';
import { Sparkles } from 'lucide-react';
import { fetchAllTickers } from '@/lib/binanceApi';
import { useCryptoStore } from '@/stores/cryptoStore';
import CryptoLogo from './CryptoLogo';

const FAVORITES = [
  { symbol: 'BTCUSDT', baseAsset: 'BTC' },
  { symbol: 'ETHUSDT', baseAsset: 'ETH' },
  { symbol: 'SOLUSDT', baseAsset: 'SOL' },
  { symbol: 'LINKUSDT', baseAsset: 'LINK' },
];

interface FavTicker {
  symbol: string;
  baseAsset: string;
  price: number;
  changePercent: number;
}

const getChangeAmount = (price: number, changePercent: number) => {
  const previousPrice = changePercent <= -100 ? 0 : price / (1 + changePercent / 100);
  return price - previousPrice;
};

export default function CryptoFavoritesStrip({ onSelect }: { onSelect: (symbol: string) => void }) {
  const { setSelectedPair, usdToInr } = useCryptoStore();
  const [tickers, setTickers] = useState<Map<string, FavTicker>>(new Map());
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    const symbols = FAVORITES.map(f => f.symbol);
    const load = async () => {
      try {
        const map = await fetchAllTickers(symbols);
        if (!mountedRef.current) return;
        const next = new Map<string, FavTicker>();
        for (const f of FAVORITES) {
          const data = map.get(f.symbol.toUpperCase());
          if (data) {
            next.set(f.symbol, {
              symbol: f.symbol,
              baseAsset: f.baseAsset,
              price: parseFloat(data.lastPrice) * usdToInr,
              changePercent: parseFloat(data.priceChangePercent),
            });
          }
        }
        setTickers(next);
      } catch (e) {
        console.warn('Favorites strip fetch error:', e);
      }
    };
    load();
    const interval = setInterval(load, 30_000);
    return () => { mountedRef.current = false; clearInterval(interval); };
  }, [usdToInr]);

  const handleClick = (sym: string) => {
    setSelectedPair(sym);
    onSelect(sym);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between px-1">
        <div>
          <div className="flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-warning" />
            <p className="text-[13px] font-semibold text-foreground/85">All-Time Favorites</p>
          </div>
          <p className="text-[10px] font-mono text-muted-foreground/40 mt-0.5">Most trusted & widely used</p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {FAVORITES.map(f => {
          const t = tickers.get(f.symbol);
          const positive = (t?.changePercent ?? 0) >= 0;
          const changeAmount = t ? getChangeAmount(t.price, t.changePercent) : 0;
          return (
            <button
              key={f.symbol}
              onClick={() => handleClick(f.symbol)}
              className={`rounded-3xl p-4 min-h-[110px] text-left active:scale-95 transition-all duration-150 glass-surface ${
                positive
                  ? 'hover:shadow-[0_0_12px_hsl(142_71%_45%/0.08)]'
                  : 'hover:shadow-[0_0_12px_hsl(0_72%_51%/0.08)]'
              }`}
            >
              <div className="flex items-center gap-2">
                <CryptoLogo baseAsset={f.baseAsset} size={26} />
                <div className="min-w-0">
                  <div className="font-mono text-[12px] font-bold text-foreground/90 truncate">{f.baseAsset}</div>
                  <div className="text-[10px] text-muted-foreground/50 truncate">USDT</div>
                </div>
              </div>
              {t ? (
                <>
                  <div className="font-mono text-[16px] font-bold text-foreground mt-2">
                    ₹{t.price.toLocaleString('en-IN', { maximumFractionDigits: 1 })}
                  </div>
                  <div className={`font-mono text-[12px] font-semibold mt-1 ${positive ? 'text-gain' : 'text-loss'}`}>
                    {positive ? '+' : ''}{t.changePercent.toFixed(2)}%
                    {Number.isFinite(changeAmount) && Math.abs(changeAmount) > 0 && (
                      <span className="ml-1 text-[10px] font-bold opacity-80">
                        ({changeAmount >= 0 ? '+' : ''}₹{Math.abs(changeAmount).toLocaleString('en-IN', { maximumFractionDigits: 2 })})
                      </span>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="font-mono text-[16px] font-bold text-muted-foreground/30 mt-2">…</div>
                  <div className="font-mono text-[12px] text-muted-foreground/30 mt-1">—</div>
                </>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
