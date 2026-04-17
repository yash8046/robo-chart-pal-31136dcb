import { useEffect, useState, useRef } from 'react';
import { Star, StarOff } from 'lucide-react';
import { CRYPTO_PAIRS, useCryptoStore } from '@/stores/cryptoStore';
import { fetchAllTickers } from '@/lib/binanceApi';
import { formatINR } from '@/lib/exchangeRate';

interface PairTicker {
  symbol: string;
  label: string;
  baseAsset: string;
  price: number;
  changePercent: number;
}

const STORAGE_KEY = 'crypto-watchlist-favorites';

function loadFavorites(): string[] {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) return JSON.parse(stored);
  } catch {}
  // Default: top 6 majors
  return ['BTCUSDT', 'ETHUSDT', 'BNBUSDT', 'SOLUSDT', 'XRPUSDT', 'DOGEUSDT'];
}

function saveFavorites(list: string[]) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(list)); } catch {}
}

export default function CryptoWatchlist({ onSelect }: { onSelect?: (symbol: string) => void }) {
  const { setSelectedPair, usdToInr } = useCryptoStore();
  const [favorites, setFavorites] = useState<string[]>(loadFavorites);
  const [tickers, setTickers] = useState<Map<string, PairTicker>>(new Map());
  const [showAdd, setShowAdd] = useState(false);
  const [search, setSearch] = useState('');
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    const symbols = CRYPTO_PAIRS.map(p => p.symbol);
    const load = async () => {
      try {
        const map = await fetchAllTickers(symbols);
        if (!mountedRef.current) return;
        const next = new Map<string, PairTicker>();
        for (const p of CRYPTO_PAIRS) {
          const data = map.get(p.symbol.toUpperCase());
          if (data) {
            next.set(p.symbol, {
              symbol: p.symbol,
              label: p.label,
              baseAsset: p.baseAsset,
              price: parseFloat(data.lastPrice) * usdToInr,
              changePercent: parseFloat(data.priceChangePercent),
            });
          }
        }
        setTickers(next);
      } catch (e) {
        console.warn('CryptoWatchlist fetch error:', e);
      }
    };
    load();
    const interval = setInterval(load, 30_000);
    return () => { mountedRef.current = false; clearInterval(interval); };
  }, [usdToInr]);

  const toggle = (symbol: string) => {
    const next = favorites.includes(symbol)
      ? favorites.filter(s => s !== symbol)
      : [...favorites, symbol];
    setFavorites(next);
    saveFavorites(next);
  };

  const handleClick = (symbol: string) => {
    setSelectedPair(symbol);
    onSelect?.(symbol);
  };

  const favList = favorites
    .map(sym => tickers.get(sym))
    .filter((t): t is PairTicker => Boolean(t));

  const addable = CRYPTO_PAIRS
    .filter(p => !favorites.includes(p.symbol))
    .filter(p => !search || p.label.toLowerCase().includes(search.toLowerCase()) || p.baseAsset.toLowerCase().includes(search.toLowerCase()));

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between px-1">
        <div>
          <p className="text-[13px] font-semibold text-foreground/85">Crypto Watchlist</p>
          <p className="text-[10px] font-mono text-muted-foreground/40">{favList.length} pairs · live</p>
        </div>
        <button
          onClick={() => setShowAdd(s => !s)}
          className="text-[11px] px-2.5 py-1 rounded-full bg-primary/10 text-primary font-semibold active:scale-95 transition-transform"
        >
          {showAdd ? 'Done' : '+ Add'}
        </button>
      </div>

      {showAdd && (
        <div className="space-y-2 rounded-2xl bg-card/40 p-3">
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search pair (e.g. BTC, SOL)"
            className="w-full bg-background/40 text-[12px] text-foreground placeholder:text-muted-foreground/40 outline-none rounded-xl px-3 py-2"
          />
          <div className="max-h-[200px] overflow-y-auto scrollbar-thin space-y-1">
            {addable.slice(0, 30).map(p => (
              <button
                key={p.symbol}
                onClick={() => toggle(p.symbol)}
                className="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-card/60 active:bg-card/70 transition-colors"
              >
                <span className="font-mono text-[12px] text-foreground/85">{p.label}</span>
                <Star className="w-3.5 h-3.5 text-muted-foreground/40" />
              </button>
            ))}
          </div>
        </div>
      )}

      {favList.length === 0 ? (
        <div className="rounded-2xl bg-card/30 p-6 text-center">
          <p className="text-[12px] text-muted-foreground/40">No favorites yet. Tap "+ Add" to start.</p>
        </div>
      ) : (
        <div className="rounded-2xl bg-card/40 overflow-hidden divide-y divide-border/15">
          {favList.map(t => (
            <div key={t.symbol} className="flex items-center justify-between px-4 py-3 active:bg-card/60 transition-colors">
              <button
                onClick={() => handleClick(t.symbol)}
                className="flex-1 flex items-center justify-between text-left"
              >
                <div>
                  <p className="font-mono text-[13px] font-semibold text-foreground/90">{t.label}</p>
                  <p className="text-[10px] text-muted-foreground/40 mt-0.5">{t.baseAsset}</p>
                </div>
                <div className="text-right mr-3">
                  <p className="font-mono text-[13px] font-semibold text-foreground">{formatINR(t.price)}</p>
                  <p className={`font-mono text-[11px] ${t.changePercent >= 0 ? 'text-gain' : 'text-loss'}`}>
                    {t.changePercent >= 0 ? '+' : ''}{t.changePercent.toFixed(2)}%
                  </p>
                </div>
              </button>
              <button
                onClick={() => toggle(t.symbol)}
                className="p-1.5 rounded-lg hover:bg-card/60 active:scale-90 transition-all"
                aria-label="Remove from watchlist"
              >
                <StarOff className="w-3.5 h-3.5 text-muted-foreground/50" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
