import { useTradingStore } from '@/stores/tradingStore';
import { useEffect, useMemo, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { isStockMarketOpen } from '@/lib/tradePriceSafety';
import { useLiveStockPrices } from '@/hooks/useLivePrice';
import { getUsdToInrRate, formatPrice as formatActivePrice } from '@/lib/exchangeRate';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';
import { Search, X, Star, BookmarkPlus, ArrowUpRight, ArrowDownRight, Plus, GripVertical } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { motion, AnimatePresence, Reorder, useDragControls, useMotionValue, useTransform } from 'framer-motion';
import StockLogo from '@/components/StockLogo';
import { displayStockSymbol } from '@/lib/displaySymbols';


interface MasterStock {
  symbol: string;
  name: string;
  yahoo_symbol: string;
  stock_type: string;
}

const INDIAN_INDICES = ['^NSEI', '^BSESN', '^NSEBANK'];
const isIndianSymbol = (yahooSymbol?: string) => {
  if (!yahooSymbol) return false;
  return yahooSymbol.endsWith('.NS') || yahooSymbol.endsWith('.BO') || INDIAN_INDICES.includes(yahooSymbol);
};

type RegionFilter = 'ALL' | 'IN' | 'US';

const REGION_TABS: { key: RegionFilter; label: string; flag?: string }[] = [
  { key: 'ALL', label: 'All' },
  { key: 'IN', label: 'India', flag: '🇮🇳' },
  { key: 'US', label: 'US', flag: '🇺🇸' },
];

export default function Watchlist() {
  const { watchlist, updatePrice, loadUserWatchlist, watchlistLoaded } = useTradingStore();
  const activeCurrency = useActiveCurrency();
  const navigate = useNavigate();
  const [showSearchModal, setShowSearchModal] = useState(false);
  const [masterStocks, setMasterStocks] = useState<MasterStock[]>([]);
  const [modalSearch, setModalSearch] = useState('');
  const [userSymbols, setUserSymbols] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState<string | null>(null);
  const [usdToInr, setUsdToInr] = useState<number>(85.5);
  const [region, setRegion] = useState<RegionFilter>('ALL');
  const [orderedSymbols, setOrderedSymbols] = useState<string[]>([]);
  const [reorderMode, setReorderMode] = useState(false);

  useEffect(() => {
    if (!watchlistLoaded) loadUserWatchlist();
  }, [watchlistLoaded]);

  useEffect(() => {
    setUserSymbols(new Set(watchlist.map(w => w.symbol)));
  }, [watchlist]);

  // Sync local order with watchlist (preserve manual order if available from DB).
  useEffect(() => {
    setOrderedSymbols(prev => {
      const present = new Set(watchlist.map(w => w.symbol));
      const kept = prev.filter(s => present.has(s));
      const added = watchlist.map(w => w.symbol).filter(s => !kept.includes(s));
      return [...kept, ...added];
    });
  }, [watchlist]);

  useEffect(() => {
    getUsdToInrRate().then(setUsdToInr);
    const id = setInterval(() => getUsdToInrRate().then(setUsdToInr), 60000);
    return () => clearInterval(id);
  }, []);

  // Hydrate from localStorage cache so values don't flash to ₹0/$0 while loading.
  // IMPORTANT: cache entries are stamped with the IST trading date. A stale
  // prevClose from yesterday (or from a previously signed-in account) produces
  // wildly wrong ±% (e.g. HDFCBANK showing -21%). We only rehydrate cache
  // entries from TODAY, and a session that loads a different account starts
  // fresh.
  const istDateStr = () => new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
  // Sanity guard: persisted watchlist state/localStorage can survive account
  // switches and keep split-unadjusted prevClose values (HDFCBANK: ₹994 vs
  // ₹777 → fake -21.06%). Clear those immediately, then refresh from 2-day
  // intraday quote data below.
  const MAX_STALE_PERSISTED_PCT = 20;
  const MAX_SANE_FETCH_PCT = 40;
  const pctChange = (price: number, prev: number) => ((price - prev) / prev) * 100;
  const isSanePair = (price: number, prev: number, maxPct = MAX_SANE_FETCH_PCT) =>
    prev > 0 && price > 0 && Math.abs(pctChange(price, prev)) <= maxPct;

  const selectReliablePrevClose = (price: number, reportedPrev: number, candles?: { close?: number | null }[]) => {
    const lastCandleClose = [...(candles || [])].reverse().find(c => Number(c?.close) > 0)?.close;
    if (price > 0 && reportedPrev > 0 && lastCandleClose && lastCandleClose > 0) {
      const reportedPct = Math.abs(pctChange(price, reportedPrev));
      const candlePct = Math.abs(pctChange(price, lastCandleClose));
      const prevVsCandlePct = Math.abs(pctChange(reportedPrev, lastCandleClose));
      if (reportedPct > 15 && candlePct < 15 && prevVsCandlePct > 5) return lastCandleClose;
    }
    return reportedPrev;
  };

  useEffect(() => {
    if (watchlist.length === 0) return;
    try {
      const today = istDateStr();
      const raw = localStorage.getItem('watchlist_price_cache');
      if (!raw) return;
      const cache = JSON.parse(raw) as Record<string, { price: number; prevClose: number; date?: string }>;
      // Drop stale entries (different IST trading day OR insane % swing) so they can't be used.
      let mutated = false;
      for (const k of Object.keys(cache)) {
        const entry = cache[k];
        if (!entry) continue;
        if (entry.date !== today || !isSanePair(entry.price, entry.prevClose, MAX_STALE_PERSISTED_PCT)) {
          delete cache[k];
          mutated = true;
        }
      }
      if (mutated) localStorage.setItem('watchlist_price_cache', JSON.stringify(cache));
      watchlist.forEach(item => {
        if (isIndianSymbol(item.yahooSymbol) && item.price > 0 && Math.abs(item.changePercent) > MAX_STALE_PERSISTED_PCT) {
          updatePrice(item.symbol, item.price, item.price);
          return;
        }
        if (item.price === 0 && cache[item.symbol]?.price && cache[item.symbol].prevClose > 0) {
          updatePrice(item.symbol, cache[item.symbol].price, cache[item.symbol].prevClose);
        }
      });
    } catch {}
    // intentionally only on mount + when watchlist symbols list changes
  }, [watchlist.length]);

  useEffect(() => {
    if (watchlist.length === 0) return;
    let cancelled = false;
    let inFlight = false;

    const fetchOne = async (item: typeof watchlist[number]) => {
      try {
        const fetchSym = item.yahooSymbol || item.symbol;
        const isYahoo = !!item.yahooSymbol && (item.yahooSymbol.includes('.') || item.yahooSymbol.startsWith('^'));
        const data = await fetchYahooFinanceData(fetchSym, 'SD_1D', false, undefined, true, isYahoo);
        if (cancelled) return;
        const price = Number(data.regularMarketPrice);
        const prev = selectReliablePrevClose(price, Number(data.previousClose), data.candles);
        if (price && prev && prev > 0) {
          if (!isSanePair(price, prev, MAX_SANE_FETCH_PCT)) {
            updatePrice(item.symbol, price, price);
            return;
          }
          updatePrice(item.symbol, price, prev);
          try {
            const raw = localStorage.getItem('watchlist_price_cache');
            const cache = raw ? JSON.parse(raw) : {};
            cache[item.symbol] = { price, prevClose: prev, date: istDateStr() };
            localStorage.setItem('watchlist_price_cache', JSON.stringify(cache));
          } catch {}
        }
      } catch {}
    };

    const fetchAll = async () => {
      if (inFlight) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      // Only poll symbols in their active market session (US always allowed via
      // pre/post-market regularMarketPrice; IN gated to NSE session hours).
      const targets = watchlist.filter(item => {
        const isIN = isIndianSymbol(item.yahooSymbol);
        if (isIN) return isStockMarketOpen(item.yahooSymbol, 'IN');
        return true; // US
      });
      if (targets.length === 0) return;
      inFlight = true;
      try {
        for (let i = 0; i < targets.length; i += 5) {
          if (cancelled) break;
          await Promise.allSettled(targets.slice(i, i + 5).map(fetchOne));
        }
      } finally {
        inFlight = false;
      }
    };

    fetchAll();
    let interval: number | null = window.setInterval(fetchAll, 10_000);
    const onVis = () => {
      if (document.hidden) {
        if (interval != null) { window.clearInterval(interval); interval = null; }
      } else if (interval == null) {
        fetchAll();
        interval = window.setInterval(fetchAll, 10_000);
      }
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      cancelled = true;
      if (interval != null) window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [watchlist.length]);

  useEffect(() => {
    if (!showSearchModal) return;
    (async () => {
      const { data } = await supabase
        .from('watchlist_stocks')
        .select('symbol, name, yahoo_symbol, stock_type')
        .eq('is_active', true)
        .order('symbol');
      if (data) setMasterStocks(data);
    })();
  }, [showSearchModal]);

  const handleAdd = async (stock: MasterStock) => {
    setAdding(stock.symbol);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    await supabase.from('user_watchlist').insert({
      user_id: user.id,
      symbol: stock.symbol,
      sort_order: watchlist.length,
    });
    await loadUserWatchlist();
    setAdding(null);
  };

  const handleRemove = useCallback(async (symbol: string) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    await supabase.from('user_watchlist').delete().eq('user_id', user.id).eq('symbol', symbol);
    await loadUserWatchlist();
  }, [loadUserWatchlist]);

  const persistOrder = useCallback(async (symbols: string[]) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    await Promise.all(
      symbols.map((symbol, idx) =>
        supabase.from('user_watchlist')
          .update({ sort_order: idx })
          .eq('user_id', user.id)
          .eq('symbol', symbol)
      )
    );
  }, []);

  const orderedItems = useMemo(() => {
    const map = new Map(watchlist.map(w => [w.symbol, w]));
    return orderedSymbols.map(s => map.get(s)).filter(Boolean) as typeof watchlist;
  }, [watchlist, orderedSymbols]);

  const visibleItems = useMemo(() => {
    if (region === 'ALL') return orderedItems;
    if (region === 'IN') return orderedItems.filter(i => isIndianSymbol(i.yahooSymbol));
    return orderedItems.filter(i => !isIndianSymbol(i.yahooSymbol));
  }, [orderedItems, region]);

  const filteredMaster = modalSearch
    ? masterStocks.filter(s => s.symbol.toLowerCase().includes(modalSearch.toLowerCase()) || s.name.toLowerCase().includes(modalSearch.toLowerCase()))
    : masterStocks;

  const formatPrice = (item: { price: number; yahooSymbol?: string }) => {
    const isUS = !isIndianSymbol(item.yahooSymbol);
    return formatActivePrice(item.price, isUS ? 'USD' : 'INR');
  };

  return (
    <div className="rounded-3xl glass-card-strong border border-border overflow-hidden">
      {/* Title row */}
      <div className="px-4 pt-4 pb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Star className="w-4 h-4 text-primary/80 flex-shrink-0" />
          <h2 className="text-[15px] font-bold text-foreground tracking-tight">Watchlist</h2>
          <span className="text-[10px] text-muted-foreground/40 font-mono ml-1">
            {visibleItems.length}/{orderedItems.length}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[9px] text-muted-foreground/45 font-mono hidden xs:inline">
            {activeCurrency === 'USD' ? `₹1 = $${(1 / usdToInr).toFixed(4)}` : `$1 = ₹${usdToInr.toFixed(2)}`}
          </span>
          {watchlist.length > 1 && (
            <button
              onClick={() => setReorderMode(v => !v)}
              className={`p-1.5 rounded-lg transition-colors ${
                reorderMode
                  ? 'bg-primary/15 text-primary'
                  : 'hover:bg-accent/50 text-muted-foreground'
              }`}
              title="Reorder"
            >
              <GripVertical className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            onClick={() => setShowSearchModal(true)}
            className="flex items-center gap-1 pl-2 pr-2.5 py-1.5 rounded-full bg-primary/12 hover:bg-primary/20 text-primary text-[11px] font-semibold transition-all active:scale-95"
          >
            <Plus className="w-3 h-3" />
            Add
          </button>
        </div>
      </div>

      {/* Region segmented control */}
      {orderedItems.length > 0 && (
        <div className="px-4 pb-3">
          <div className="relative inline-flex p-0.5 rounded-full bg-muted border border-border">
            {REGION_TABS.map(tab => {
              const active = region === tab.key;
              return (
                <button
                  key={tab.key}
                  onClick={() => setRegion(tab.key)}
                  className="relative px-3.5 py-1.5 text-[11px] font-semibold transition-colors z-10"
                  style={{ color: active ? 'hsl(var(--primary))' : 'hsl(var(--muted-foreground))' }}
                >
                  {active && (
                    <motion.div
                      layoutId="region-pill"
                      transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                      className="absolute inset-0 rounded-full -z-10"
                      style={{
                        background: 'linear-gradient(135deg, hsl(var(--primary) / 0.18), hsl(var(--primary) / 0.08))',
                        boxShadow: '0 0 16px hsl(var(--primary) / 0.18), inset 0 0 0 1px hsl(var(--primary) / 0.25)',
                      }}
                    />
                  )}
                  <span className="relative inline-flex items-center gap-1">
                    {tab.flag && <span className="text-[10px] leading-none">{tab.flag}</span>}
                    {tab.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Empty state */}
      {orderedItems.length === 0 && (
        <div className="px-6 pb-8 pt-4 text-center">
          <div className="mx-auto w-16 h-16 rounded-2xl flex items-center justify-center mb-4"
            style={{
              background: 'linear-gradient(135deg, hsl(var(--primary) / 0.18), hsl(var(--primary) / 0.04))',
              boxShadow: '0 0 32px hsl(var(--primary) / 0.18), inset 0 0 0 1px hsl(var(--primary) / 0.2)',
            }}
          >
            <Star className="w-7 h-7 text-primary/80" />
          </div>
          <p className="text-sm font-semibold text-foreground/85 mb-1">Your watchlist is empty</p>
          <p className="text-[11px] text-muted-foreground/50 mb-4">Track Indian and US stocks in one place</p>
          <button
            onClick={() => setShowSearchModal(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-primary text-primary-foreground text-xs font-semibold shadow-lg shadow-primary/25 active:scale-95 transition-transform"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Stocks
          </button>
        </div>
      )}

      {/* Filtered-empty state */}
      {orderedItems.length > 0 && visibleItems.length === 0 && (
        <div className="px-4 pb-6 pt-2 text-center text-xs text-muted-foreground/45">
          No {region === 'IN' ? 'Indian' : 'US'} stocks in your watchlist
        </div>
      )}

      {/* List */}
      {visibleItems.length > 0 && (
        <Reorder.Group
          axis="y"
          values={visibleItems.map(i => i.symbol)}
          onReorder={(newOrder) => {
            // Reconstruct orderedSymbols: items not in current region keep their relative position.
            const otherSymbols = orderedSymbols.filter(s => !visibleItems.find(v => v.symbol === s));
            const merged = [...newOrder, ...otherSymbols];
            // Simpler: replace the visible slice in-place inside orderedSymbols.
            const visibleSet = new Set(visibleItems.map(v => v.symbol));
            let cursor = 0;
            const next = orderedSymbols.map(s => {
              if (visibleSet.has(s)) {
                const replacement = newOrder[cursor];
                cursor += 1;
                return replacement;
              }
              return s;
            });
            setOrderedSymbols(next);
            persistOrder(next);
          }}
          className="px-3 pb-3 space-y-2"
        >
          <AnimatePresence initial={false}>
            {visibleItems.map(item => (
              <WatchlistRow
                key={item.symbol}
                item={item}
                reorderMode={reorderMode}
                onOpen={() => navigate(`/stock/${item.symbol}`)}
                onRemove={() => handleRemove(item.symbol)}
                formatPrice={formatPrice}
              />
            ))}
          </AnimatePresence>
        </Reorder.Group>
      )}

      {/* Search & Add Modal */}
      <Dialog open={showSearchModal} onOpenChange={setShowSearchModal}>
        <DialogContent className="max-w-md max-h-[70vh] flex flex-col rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base">Search Stocks</DialogTitle>
          </DialogHeader>
          <div className="flex items-center gap-2 bg-muted border border-border rounded-2xl px-3 py-2.5">
            <Search className="w-4 h-4 text-muted-foreground" />
            <input
              type="text"
              placeholder="Reliance, Tesla, INFY…"
              value={modalSearch}
              onChange={(e) => setModalSearch(e.target.value)}
              className="bg-transparent text-sm text-foreground placeholder:text-muted-foreground outline-none flex-1"
              autoFocus
            />
          </div>
          <p className="text-[11px] text-muted-foreground/45">{masterStocks.length} stocks available (NSE + US)</p>
          <div className="flex-1 overflow-y-auto -mx-6 px-6 space-y-1 min-h-0">
            {filteredMaster.map(stock => {
              const isAdded = userSymbols.has(stock.symbol);
              return (
                <div
                  key={stock.symbol}
                  className="flex items-center gap-3 py-2 px-2 rounded-xl hover:bg-accent/40 transition-colors"
                >
                  <StockLogo symbol={stock.symbol} name={stock.name} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="font-mono text-sm font-semibold text-foreground">{displayStockSymbol(stock.symbol)}</div>
                    <div className="text-xs text-muted-foreground/55 truncate">{stock.name}</div>
                  </div>
                  {isAdded ? (
                    <button
                      onClick={() => handleRemove(stock.symbol)}
                      className="text-[11px] text-loss/80 hover:text-loss font-semibold px-3 py-1.5 rounded-full bg-loss/8 transition-colors"
                    >
                      Remove
                    </button>
                  ) : (
                    <button
                      onClick={() => handleAdd(stock)}
                      disabled={adding === stock.symbol}
                      className="text-[11px] text-primary font-semibold px-3 py-1.5 rounded-full bg-primary/10 hover:bg-primary/20 transition-colors disabled:opacity-50 inline-flex items-center gap-1"
                    >
                      <BookmarkPlus className="w-3 h-3" />
                      {adding === stock.symbol ? 'Adding…' : 'Add'}
                    </button>
                  )}
                </div>
              );
            })}
            {filteredMaster.length === 0 && (
              <div className="py-8 text-center text-sm text-muted-foreground/40">No stocks found</div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ---------------- Row with swipe-to-remove + drag-to-reorder ----------------

interface RowProps {
  item: {
    symbol: string;
    name: string;
    price: number;
    change: number;
    changePercent: number;
    yahooSymbol?: string;
  };
  reorderMode: boolean;
  onOpen: () => void;
  onRemove: () => void;
  formatPrice: (item: any) => string;
}

function WatchlistRow({ item, reorderMode, onOpen, onRemove, formatPrice }: RowProps) {
  const dragControls = useDragControls();
  const isUS = !isIndianSymbol(item.yahooSymbol);
  const flag = isUS ? '🇺🇸' : '🇮🇳';
  const positive = item.change >= 0;

  // Swipe state — animate background reveal opacity from drag offset.
  const x = useMotionValue(0);
  const bgOpacity = useTransform(x, [-160, -40, 0], [1, 0.35, 0]);
  const removeIconScale = useTransform(x, [-160, -60, 0], [1, 0.6, 0.4]);

  const [removing, setRemoving] = useState(false);

  const handleDragEnd = (_: any, info: { offset: { x: number }; velocity: { x: number } }) => {
    const shouldRemove = info.offset.x < -110 || info.velocity.x < -500;
    if (shouldRemove) {
      setRemoving(true);
      setTimeout(() => onRemove(), 220);
    }
  };

  return (
    <Reorder.Item
      value={item.symbol}
      dragListener={false}
      dragControls={dragControls}
      whileDrag={{ scale: 1.02, zIndex: 20, boxShadow: '0 12px 40px rgba(0,0,0,0.5)' }}
      layout
      className="relative list-none"
    >
      <div className="relative rounded-2xl overflow-hidden">
        {/* Swipe-reveal red background — only visible as user drags left */}
        <motion.div
          style={{ opacity: bgOpacity }}
          className="absolute inset-0 flex items-center justify-end pr-5 pointer-events-none"
        >
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(90deg, transparent 0%, hsl(var(--loss) / 0.15) 50%, hsl(var(--loss) / 0.28) 100%)',
            }}
          />
          <motion.div
            style={{ scale: removeIconScale }}
            className="relative flex items-center gap-1.5 text-loss text-[11px] font-semibold"
          >
            <X className="w-3.5 h-3.5" />
            Remove
          </motion.div>
        </motion.div>

        {/* Foreground row — drags horizontally for swipe-to-remove */}
        <motion.div
          drag={reorderMode ? false : 'x'}
          dragDirectionLock
          dragConstraints={{ left: -180, right: 0 }}
          dragElastic={{ left: 0.4, right: 0 }}
          dragMomentum={false}
          style={{
            x,
            background: 'hsl(var(--card-bg))',
            border: '1px solid hsl(var(--border-color))',
            backdropFilter: 'blur(20px)',
            WebkitBackdropFilter: 'blur(20px)',
          }}
          animate={removing ? { x: -400, opacity: 0 } : undefined}
          transition={removing ? { duration: 0.22, ease: 'easeOut' } : { type: 'spring', stiffness: 500, damping: 40 }}
          onDragEnd={handleDragEnd}
          onClick={(e) => {
            if (Math.abs(x.get()) > 6) {
              e.preventDefault();
              e.stopPropagation();
              return;
            }
            if (!reorderMode) onOpen();
          }}
          whileTap={{ scale: reorderMode ? 1 : 0.985 }}
          className="relative flex items-center gap-3 px-3 py-3 rounded-2xl cursor-pointer select-none hover:border-primary/30 transition-colors"
        >
          {reorderMode && (
            <div
              onPointerDown={(e) => {
                e.stopPropagation();
                dragControls.start(e);
              }}
              className="text-muted-foreground/50 hover:text-foreground/80 cursor-grab active:cursor-grabbing -ml-1 pr-1 touch-none"
            >
              <GripVertical className="w-4 h-4" />
            </div>
          )}

          <StockLogo symbol={item.symbol} name={item.name} size="md" />

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-[13px] font-bold text-foreground/95 truncate">
                {displayStockSymbol(item.symbol.replace('.NS', '').replace('.BO', ''))}
              </span>
              <span className="text-[10px] leading-none">{flag}</span>
            </div>
            <span className="text-[10.5px] text-muted-foreground/55 truncate block leading-tight mt-0.5">
              {item.name}
            </span>
          </div>

          <div className="text-right flex-shrink-0">
            {item.price === 0 ? (
              <div className="text-[10px] text-muted-foreground/35 animate-pulse">…</div>
            ) : (
              <>
                <div className="font-mono text-[13px] font-bold text-foreground tracking-tight">
                  {formatPrice(item)}
                </div>
                <div className="mt-0.5 flex items-center justify-end gap-1">
                  <span
                    className={`inline-flex items-center justify-end gap-0.5 font-mono text-[10.5px] font-semibold px-1.5 py-0.5 rounded-md ${
                      positive ? 'text-gain bg-gain/10' : 'text-loss bg-loss/10'
                    }`}
                  >
                    {positive ? <ArrowUpRight className="w-2.5 h-2.5" /> : <ArrowDownRight className="w-2.5 h-2.5" />}
                    {positive ? '+' : ''}{item.changePercent.toFixed(2)}%
                  </span>
                </div>
                <div className={`font-mono text-[10px] mt-0.5 ${positive ? 'text-gain/80' : 'text-loss/80'}`}>
                  {positive ? '+' : '−'}{formatActivePrice(Math.abs(item.change), isUS ? 'USD' : 'INR')}
                  <span className="text-muted-foreground/40 ml-1">1D</span>
                </div>
              </>
            )}
          </div>
        </motion.div>
      </div>
    </Reorder.Item>
  );
}
