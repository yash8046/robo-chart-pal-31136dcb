import { useEffect, useState } from 'react';
import { TrendingUp, TrendingDown } from 'lucide-react';
import { CRYPTO_PAIRS, useCryptoStore } from '@/stores/cryptoStore';
import { fetchAllTickers } from '@/lib/binanceApi';
import { StockCard, type StockGridItem } from '@/components/StockGridSection';

const STORAGE_KEY = 'crypto-watchlist-favorites';

function loadFavorites(): string[] {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) return JSON.parse(stored);
  } catch {}
  return ['BTCUSDT', 'ETHUSDT', 'BNBUSDT', 'SOLUSDT', 'XRPUSDT', 'DOGEUSDT'];
}

interface Ticker {
  symbol: string;
  name: string;
  baseAsset: string;
  price: number;
  changePercent: number;
}

export default function CryptoTopPerformers({ onSelect }: { onSelect?: (symbol: string) => void }) {
  const { usdToInr } = useCryptoStore();
  const [tickers, setTickers] = useState<Ticker[]>([]);

  useEffect(() => {
    let mounted = true;
    const favorites = loadFavorites();
    if (favorites.length === 0) return;
    const load = async () => {
      try {
        const map = await fetchAllTickers(favorites);
        if (!mounted) return;
        const next: Ticker[] = [];
        for (const p of CRYPTO_PAIRS) {
          if (!favorites.includes(p.symbol)) continue;
          const data = map.get(p.symbol.toUpperCase());
          if (!data) continue;
          next.push({
            symbol: p.symbol,
            name: p.label,
            baseAsset: p.baseAsset,
            price: parseFloat(data.lastPrice) * usdToInr,
            changePercent: parseFloat(data.priceChangePercent),
          });
        }
        setTickers(next);
      } catch {}
    };
    load();
    const id = setInterval(load, 30_000);
    return () => { mounted = false; clearInterval(id); };
  }, [usdToInr]);

  if (tickers.length === 0) return null;
  const sorted = [...tickers].sort((a, b) => b.changePercent - a.changePercent);
  const gainers = sorted.filter(t => t.changePercent > 0).slice(0, 4);
  const losers = [...sorted].reverse().filter(t => t.changePercent < 0).slice(0, 4);
  if (gainers.length === 0 && losers.length === 0) return null;

  // Show USD price (converted to INR via usdToInr); use $ symbol so StockCard
  // treats it as USD and formatPrice does the INR conversion consistently.
  const toItem = (t: Ticker): StockGridItem => ({
    symbol: t.symbol,
    name: t.name,
    price: t.price / (usdToInr || 1),
    change: t.changePercent,
    currency: '$',
    assetType: 'crypto',
    baseAsset: t.baseAsset,
  });

  const Grid = ({ items }: { items: Ticker[] }) => (
    <div className="grid grid-cols-2 gap-3">
      {items.map(t => (
        <StockCard key={t.symbol} stock={toItem(t)} onClick={() => onSelect?.(t.symbol)} />
      ))}
    </div>
  );

  return (
    <div className="space-y-4">
      {gainers.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <div className="flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5 text-gain/70" />
              <span className="text-[13px] font-semibold text-foreground">Watchlist Gainers</span>
            </div>
            <span className="text-[9px] text-muted-foreground/40 font-mono">Your Picks</span>
          </div>
          <Grid items={gainers} />
        </div>
      )}
      {losers.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <div className="flex items-center gap-1.5">
              <TrendingDown className="w-3.5 h-3.5 text-loss/70" />
              <span className="text-[13px] font-semibold text-foreground">Watchlist Losers</span>
            </div>
            <span className="text-[9px] text-muted-foreground/40 font-mono">Your Picks</span>
          </div>
          <Grid items={losers} />
        </div>
      )}
    </div>
  );
}
