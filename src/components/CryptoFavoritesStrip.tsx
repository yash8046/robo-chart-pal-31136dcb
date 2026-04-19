import { useEffect, useState, useRef } from 'react';
import { Sparkles } from 'lucide-react';
import { fetchAllTickers } from '@/lib/binanceApi';
import { formatINR } from '@/lib/exchangeRate';
import { useCryptoStore } from '@/stores/cryptoStore';
import CryptoLogo from './CryptoLogo';

const FAVORITES = [
  { symbol: 'BTCUSDT', label: 'BTC', baseAsset: 'BTC' },
  { symbol: 'ETHUSDT', label: 'ETH', baseAsset: 'ETH' },
  { symbol: 'SOLUSDT', label: 'SOL', baseAsset: 'SOL' },
  { symbol: 'LINKUSDT', label: 'LINK', baseAsset: 'LINK' },
];

interface FavTicker {
  symbol: string;
  label: string;
  baseAsset: string;
  price: number;
  changePercent: number;
}

export default function CryptoFavoritesStrip({ onSelect }: { onSelect: (symbol: string) => void }) {
  const { usdToInr } = useCryptoStore();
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
              ...f,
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

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5 px-1">
        <Sparkles className="w-3 h-3 text-warning" />
        <div className="flex items-baseline gap-1.5">
          <span className="text-[12px] font-bold text-foreground tracking-tight">All-Time Favorites</span>
          <span className="text-[9px] text-muted-foreground/50">Most trusted & widely used</span>
        </div>
      </div>

      <div className="grid grid-cols-4 gap-1.5">
        {FAVORITES.map(f => {
          const t = tickers.get(f.symbol);
          const positive = (t?.changePercent ?? 0) >= 0;
          return (
            <button
              key={f.symbol}
              onClick={() => onSelect(f.symbol)}
              className="relative flex flex-col items-center gap-1 p-2 rounded-2xl active:scale-95 transition-transform"
              style={{
                background: 'linear-gradient(135deg, hsl(0 0% 100% / 0.04) 0%, hsl(0 0% 100% / 0.02) 100%)',
                border: '1px solid hsl(0 0% 100% / 0.06)',
                backdropFilter: 'blur(20px)',
                WebkitBackdropFilter: 'blur(20px)',
              }}
            >
              <CryptoLogo baseAsset={f.baseAsset} />
              <span className="font-mono text-[11px] font-bold text-foreground tracking-tight">{f.label}</span>
              {t ? (
                <>
                  <span className="font-mono text-[9px] font-semibold text-foreground/70 truncate w-full text-center">
                    {formatINR(t.price)}
                  </span>
                  <span
                    className="font-mono text-[9px] font-bold leading-none px-1 py-0.5 rounded"
                    style={{
                      color: positive ? 'hsl(var(--gain))' : 'hsl(var(--loss))',
                      background: positive ? 'hsl(var(--gain) / 0.1)' : 'hsl(var(--loss) / 0.1)',
                    }}
                  >
                    {positive ? '+' : ''}{t.changePercent.toFixed(2)}%
                  </span>
                </>
              ) : (
                <span className="font-mono text-[9px] text-muted-foreground/40">…</span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
