import { useEffect, useState, useRef } from 'react';
import { Star, Search, X, Plus, Trash2 } from 'lucide-react';
import { motion, useMotionValue, useTransform, AnimatePresence } from 'framer-motion';
import { CRYPTO_PAIRS, useCryptoStore } from '@/stores/cryptoStore';
import { fetchAllTickers, connectAllMiniTickerWebSocket } from '@/lib/binanceApi';
import { formatINR } from '@/lib/exchangeRate';
import CryptoLogo from './CryptoLogo';

interface PairTicker {
  symbol: string;
  label: string;
  baseAsset: string;
  price: number;
  change: number;
  changePercent: number;
}

const STORAGE_KEY = 'crypto-watchlist-favorites';

function loadFavorites(): string[] {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) return JSON.parse(stored);
  } catch {}
  return ['BTCUSDT', 'ETHUSDT', 'BNBUSDT', 'SOLUSDT', 'XRPUSDT', 'DOGEUSDT'];
}

function saveFavorites(list: string[]) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(list)); } catch {}
}

// CryptoLogo is imported from './CryptoLogo' (real CDN images + initials fallback)

function CryptoCard({ ticker, onSelect, onRemove }: { ticker: PairTicker; onSelect: () => void; onRemove: () => void }) {
  const x = useMotionValue(0);
  const bgOpacity = useTransform(x, [-160, -40, 0], [1, 0.35, 0]);
  const iconScale = useTransform(x, [-160, -60, 0], [1.15, 0.9, 0.7]);
  const [removing, setRemoving] = useState(false);
  const positive = ticker.changePercent >= 0;

  const handleDragEnd = (_: any, info: { offset: { x: number }; velocity: { x: number } }) => {
    const shouldRemove = info.offset.x < -110 || info.velocity.x < -500;
    if (shouldRemove) {
      setRemoving(true);
      setTimeout(() => onRemove(), 220);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={removing ? { opacity: 0, x: -400, transition: { duration: 0.22 } } : { opacity: 1, y: 0 }}
      className="relative rounded-2xl overflow-hidden"
    >
      {/* Red remove background reveal */}
      <motion.div
        className="absolute inset-0 flex items-center justify-end pr-6 rounded-2xl"
        style={{
          opacity: bgOpacity,
          background: 'linear-gradient(90deg, hsl(var(--loss) / 0.15) 0%, hsl(var(--loss) / 0.65) 100%)',
        }}
      >
        <motion.div style={{ scale: iconScale }}>
          <Trash2 className="w-5 h-5 text-loss-foreground" />
        </motion.div>
      </motion.div>

      {/* Foreground card — opaque to hide red */}
      <motion.div
        drag="x"
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={{ left: 0.6, right: 0 }}
        style={{
          x,
          background: 'hsl(var(--card-bg))',
          border: '1px solid hsl(var(--border-color))',
          backdropFilter: 'blur(20px)',
          WebkitBackdropFilter: 'blur(20px)',
        }}
        whileTap={{ scale: 0.985 }}
        onDragEnd={handleDragEnd}
        onClick={onSelect}
        className="relative rounded-2xl px-3.5 py-3 flex items-center gap-3 cursor-pointer active:bg-card/60 transition-colors"
      >
        <CryptoLogo baseAsset={ticker.baseAsset} />

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5">
            <p className="font-mono text-[13px] font-bold text-foreground/95 tracking-tight truncate">
              {ticker.label}
            </p>
            <span className="text-[8px] px-1.5 py-0.5 rounded-md font-bold bg-warning/10 text-warning/90 flex-shrink-0">
              ₿
            </span>
          </div>
          <p className="text-[10px] text-muted-foreground/45 truncate mt-0.5">
            {ticker.baseAsset}
          </p>
        </div>

        <div className="text-right flex-shrink-0">
          <p className="font-mono text-[13px] font-bold text-foreground tracking-tight">
            {formatINR(ticker.price)}
          </p>
          <div
            className="inline-flex items-center gap-0.5 mt-0.5 px-1.5 py-0.5 rounded-md font-mono text-[10px] font-bold"
            style={{
              background: positive ? 'hsl(var(--gain) / 0.12)' : 'hsl(var(--loss) / 0.12)',
              color: positive ? 'hsl(var(--gain))' : 'hsl(var(--loss))',
            }}
          >
            {positive ? '+' : ''}{ticker.changePercent.toFixed(2)}%
          </div>
          <p
            className="font-mono text-[10px] mt-0.5"
            style={{ color: positive ? 'hsl(var(--gain) / 0.8)' : 'hsl(var(--loss) / 0.8)' }}
          >
            {positive ? '+' : '−'}{formatINR(Math.abs(ticker.change))}
            <span className="text-muted-foreground/40 ml-1">1D</span>
          </p>
        </div>
      </motion.div>
    </motion.div>
  );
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
    const pairMeta = new Map(CRYPTO_PAIRS.map(p => [p.symbol.toUpperCase(), p]));

    // Initial paint via REST so we have prices instantly.
    (async () => {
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
              change: parseFloat(data.priceChange) * usdToInr,
              changePercent: parseFloat(data.priceChangePercent),
            });
          }
        }
        setTickers(next);
      } catch (e) {
        console.warn('CryptoWatchlist fetch error:', e);
      }
    })();

    // Live updates: single combined WS pushes every symbol ~1s.
    const cleanup = connectAllMiniTickerWebSocket((batch) => {
      if (!mountedRef.current) return;
      setTickers(prev => {
        const next = new Map(prev);
        for (const t of batch) {
          const meta = pairMeta.get(t.symbol);
          if (!meta) continue;
          const priceInr = t.lastPrice * usdToInr;
          const changePct = t.open > 0 ? ((t.lastPrice - t.open) / t.open) * 100 : 0;
          const change = (t.lastPrice - t.open) * usdToInr;
          next.set(meta.symbol, {
            symbol: meta.symbol,
            label: meta.label,
            baseAsset: meta.baseAsset,
            price: priceInr,
            change,
            changePercent: changePct,
          });
        }
        return next;
      });
    });

    return () => { mountedRef.current = false; cleanup(); };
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
      {/* Header card */}
      <div
        className="rounded-2xl px-4 py-3 flex items-center justify-between"
        style={{
          background: 'hsl(var(--card-bg))',
          border: '1px solid hsl(var(--border-color))',
          backdropFilter: 'blur(20px)',
          WebkitBackdropFilter: 'blur(20px)',
        }}
      >
        <div>
          <p className="text-[14px] font-bold text-foreground tracking-tight">Watchlist</p>
          <p className="text-[10px] font-mono text-muted-foreground/45 mt-0.5">
            {favList.length} pairs · live
          </p>
        </div>
        <button
          onClick={() => setShowAdd(s => !s)}
          className="flex items-center gap-1 text-[11px] px-3 py-1.5 rounded-full font-bold active:scale-95 transition-transform"
          style={{
            background: showAdd ? 'hsl(var(--primary) / 0.18)' : 'hsl(var(--primary) / 0.1)',
            color: 'hsl(var(--primary))',
            border: '1px solid hsl(var(--primary) / 0.25)',
          }}
        >
          {showAdd ? (
            <>
              <X className="w-3 h-3" /> Done
            </>
          ) : (
            <>
              <Plus className="w-3 h-3" /> Add
            </>
          )}
        </button>
      </div>

      {/* Add panel */}
      <AnimatePresence>
        {showAdd && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div
              className="rounded-2xl p-3 space-y-2"
              style={{
                background: 'hsl(var(--card-bg))',
                border: '1px solid hsl(var(--border-color))',
                backdropFilter: 'blur(20px)',
              }}
            >
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-muted border border-border/70">
                <Search className="w-3.5 h-3.5 text-muted-foreground" />
                <input
                  autoFocus
                  type="text"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Search pair (e.g. BTC, SOL)"
                  className="bg-transparent text-[12px] text-foreground placeholder:text-muted-foreground outline-none flex-1"
                />
              </div>
              <div className="max-h-[240px] overflow-y-auto scrollbar-thin space-y-1">
                {addable.slice(0, 30).map(p => (
                  <button
                    key={p.symbol}
                    onClick={() => toggle(p.symbol)}
                    className="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-card/60 active:bg-card/70 active:scale-[0.99] transition-all"
                  >
                    <div className="flex items-center gap-2.5">
                      <CryptoLogo baseAsset={p.baseAsset} />
                      <span className="font-mono text-[12px] font-semibold text-foreground/85">{p.label}</span>
                    </div>
                    <Plus className="w-3.5 h-3.5 text-primary/70" />
                  </button>
                ))}
                {addable.length === 0 && (
                  <p className="text-[11px] text-muted-foreground/40 text-center py-4">
                    {search ? 'No pairs found' : 'All pairs added'}
                  </p>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* List */}
      {favList.length === 0 ? (
        <div
          className="rounded-2xl p-8 text-center space-y-3"
          style={{
            background: 'hsl(var(--card-bg))',
            border: '1px dashed hsl(var(--border-color))',
          }}
        >
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-primary/10 mx-auto">
            <Star className="w-5 h-5 text-primary/70" />
          </div>
          <div>
            <p className="text-[13px] font-semibold text-foreground/80">Your watchlist is empty</p>
            <p className="text-[11px] text-muted-foreground/50 mt-1">Tap "+ Add" to start tracking pairs</p>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <AnimatePresence>
            {favList.map(t => (
              <CryptoCard
                key={t.symbol}
                ticker={t}
                onSelect={() => handleClick(t.symbol)}
                onRemove={() => toggle(t.symbol)}
              />
            ))}
          </AnimatePresence>
          <p className="text-[9px] text-muted-foreground/35 text-center pt-1 font-mono">
            ← Swipe left to remove
          </p>
        </div>
      )}
    </div>
  );
}
