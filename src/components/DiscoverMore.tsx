/**
 * DiscoverMore — horizontally scrolling "related assets" rail shown on
 * Stock and Crypto detail pages. Goal: increase session time by making
 * exploration of similar assets one tap away.
 *
 * Ranking priority
 *   Stocks: same sector → same region universe → popular Indian large-caps.
 *   Crypto: curated top market-cap list, current asset excluded.
 *
 * Data
 *   Uses the centralized liveMarketStore (useLiveStockPrices / useLiveCryptoPrices)
 *   so no extra network calls beyond the shared batch subscriptions.
 *
 * Perf
 *   - Lazy-mounts via IntersectionObserver (no live subscription until scrolled in).
 *   - Reuses existing StockLogo / CryptoLogo (module-level bitmap cache).
 *   - Skeleton rows before first tick; graceful "—" fallback per row.
 */
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useOpenStock } from '@/hooks/useOpenStock';
import StockLogo from '@/components/StockLogo';
import CryptoLogo from '@/components/CryptoLogo';
import {
  INDIA_TOP_STOCKS,
  CRYPTO_ASSETS,
} from '@/lib/seo/assetCatalog';
import { US_STOCK_UNIVERSE } from '@/data/usStockUniverse';
import { useLiveStockPrices, useLiveCryptoPrices } from '@/hooks/useLivePrice';
import { formatPrice } from '@/lib/exchangeRate';
import { mergeWithCache, writeCachedQuotes } from '@/lib/discoverCache';

const isIndianSymbol = (yahooSymbol?: string): boolean => {
  if (!yahooSymbol) return false;
  const s = yahooSymbol.toUpperCase();
  return s.endsWith('.NS') || s.endsWith('.BO') || s.startsWith('^NSE') || s.startsWith('^BSE');
};

function useInView<T extends HTMLElement>(): [React.RefObject<T>, boolean] {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    if (inView) return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setInView(true); return; }
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { setInView(true); io.disconnect(); break; }
    }, { rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
  }, [inView]);
  return [ref, inView];
}

// Horizontal rail styles.
//   • `overflow-x-auto overflow-y-hidden` + inline touch-action:pan-x — the
//     GlobalPullToRefresh listener elsewhere calls preventDefault() on
//     touchmove, which was silently killing horizontal swipes here.
//     `data-no-pull-refresh` tells it to skip this container.
//   • `overscroll-x-contain` keeps the swipe from bubbling into page nav.
//   • `snap-x snap-proximity` so cards align without trapping the user.
const RAIL_CLS =
  'flex flex-nowrap gap-3 overflow-x-auto overflow-y-hidden scrollbar-none pl-4 pr-6 pb-1 snap-x snap-proximity scroll-px-4 overscroll-x-contain';
const CARD_CLS =
  'group relative snap-start shrink-0 basis-[170px] w-[170px] h-[150px] rounded-[18px] p-3.5 flex flex-col justify-between text-left ' +
  'bg-[hsl(var(--card))]/70 backdrop-blur-xl ' +
  'border border-[hsl(var(--foreground)/0.08)] ' +
  'shadow-[inset_0_1px_0_hsl(var(--foreground)/0.05)] ' +
  'transition-transform duration-150 ease-out active:scale-[0.98]';

// ────────────────────────────────────────────────────────────────
// STOCKS
// ────────────────────────────────────────────────────────────────

interface StockCandidate {
  symbol: string;       // Yahoo symbol (RELIANCE.NS / AAPL)
  displaySymbol: string;
  name: string;
  region: 'IN' | 'US';
}

function pickStockCandidates(currentYahooSymbol: string, currentSector?: string): StockCandidate[] {
  const cur = currentYahooSymbol.toUpperCase();
  const isIn = isIndianSymbol(cur);
  const pool: StockCandidate[] = isIn
    ? INDIA_TOP_STOCKS.map((s) => ({
        symbol: s.symbol,
        displaySymbol: s.symbol.replace('.NS', ''),
        name: s.name,
        region: 'IN' as const,
      }))
    : US_STOCK_UNIVERSE.map((s) => ({
        symbol: s.symbol,
        displaySymbol: s.symbol,
        name: s.name,
        region: 'US' as const,
      }));

  const withoutCurrent = pool.filter((s) => s.symbol.toUpperCase() !== cur);

  // Rank: same sector first, then remaining, up to 18.
  const sec = (currentSector || '').toLowerCase();
  const sameSector: StockCandidate[] = [];
  const others: StockCandidate[] = [];
  if (isIn) {
    for (const s of INDIA_TOP_STOCKS) {
      if (s.symbol.toUpperCase() === cur) continue;
      const c: StockCandidate = { symbol: s.symbol, displaySymbol: s.symbol.replace('.NS', ''), name: s.name, region: 'IN' };
      if (sec && s.sector.toLowerCase() === sec) sameSector.push(c);
      else others.push(c);
    }
  } else {
    for (const s of US_STOCK_UNIVERSE) {
      if (s.symbol.toUpperCase() === cur) continue;
      const c: StockCandidate = { symbol: s.symbol, displaySymbol: s.symbol, name: s.name, region: 'US' };
      if (sec && s.sector.toLowerCase() === sec) sameSector.push(c);
      else others.push(c);
    }
  }

  return [...sameSector, ...others].slice(0, 18).length > 0
    ? [...sameSector, ...others].slice(0, 18)
    : withoutCurrent.slice(0, 18);
}

export const DiscoverMoreStocks = memo(function DiscoverMoreStocks({
  currentSymbol,
  currentSector,
}: {
  currentSymbol: string;
  currentSector?: string;
}) {
  const [wrapRef, inView] = useInView<HTMLDivElement>();
  const candidates = useMemo(
    () => pickStockCandidates(currentSymbol, currentSector),
    [currentSymbol, currentSector],
  );

  return (
    <section ref={wrapRef} className="pb-5">
      <div className="flex items-baseline justify-between px-4 mb-3">
        <h3 className="text-[11px] font-semibold text-foreground/70 uppercase tracking-[0.14em]">Discover More</h3>
        <span className="text-[11px] text-muted-foreground/70">Similar stocks</span>
      </div>
      {inView ? <StockRail candidates={candidates} /> : <RailSkeleton count={6} />}
    </section>
  );
});

function StockRail({ candidates }: { candidates: StockCandidate[] }) {
  const openStockFlow = useOpenStock();
  const entries = useMemo(
    () =>
      candidates.map((c) => ({
        key: c.symbol,
        meta: {
          yahooSymbol: c.symbol,
          region: c.region,
          symbolIsYahoo: true,
          // Discover rails are peripheral — refresh slowly.
          refreshMs: 60_000,
        },
      })),
    [candidates],
  );
  const live = useLiveStockPrices(entries);

  // Stale-while-revalidate: paint the last known snapshot instantly, then let
  // the live tick silently overwrite it (and refresh the cache).
  const keys = useMemo(() => candidates.map((c) => c.symbol), [candidates]);
  const quotes = useMemo(() => mergeWithCache(keys, live as any), [keys, live]);
  useEffect(() => { writeCachedQuotes(live as any); }, [live]);

  return (
    <div className={RAIL_CLS} data-no-pull-refresh style={{ touchAction: 'pan-x', WebkitOverflowScrolling: 'touch' }}>
      {candidates.map((c) => {
        const q = quotes[c.symbol];
        const src: 'USD' | 'INR' = c.region === 'IN' ? 'INR' : 'USD';
        const priceStr = q?.price != null && Number.isFinite(q.price) ? formatPrice(q.price, src) : '—';
        const changePct = q?.changePct;
        const gain = (changePct ?? 0) >= 0;
        const hasPrice = q?.price != null && Number.isFinite(q.price);
        const showPct = changePct != null && Number.isFinite(changePct);
        return (
          <button
            key={c.symbol}
            onClick={() =>
              openStockFlow({
                symbol: c.displaySymbol,
                name: c.name,
                price: q?.price,
                changePercent: changePct,
              })
            }
            className={CARD_CLS}
          >
            {/* TOP: logo + ticker/name */}
            <div className="flex items-start gap-2.5">
              <div className="shrink-0 h-[38px] w-[38px] rounded-[11px] bg-background/70 border border-[hsl(var(--foreground)/0.08)] flex items-center justify-center overflow-hidden">
                <StockLogo symbol={c.symbol} name={c.name} size="sm" />
              </div>
              <div className="min-w-0 flex-1 pt-0.5">
                <p className="text-[14px] font-bold text-foreground leading-tight tracking-tight truncate">
                  {c.displaySymbol}
                </p>
                <p className="text-[11px] text-muted-foreground/75 leading-tight mt-[3px] truncate">
                  {c.name}
                </p>
              </div>
            </div>

            {/* BOTTOM: price + change */}
            <div>
              <div className="text-[19px] font-bold text-foreground tabular-nums tracking-tight leading-none truncate">
                {hasPrice ? priceStr : <span className="text-muted-foreground/60 text-[13px] font-medium">Updating…</span>}
              </div>
              <div className="mt-1.5 flex items-center gap-1.5">
                <span
                  className={`text-[12px] font-semibold tabular-nums ${
                    !showPct ? 'text-muted-foreground/70' : gain ? 'text-gain' : 'text-loss'
                  }`}
                >
                  {!showPct ? '—' : `${gain ? '+' : ''}${changePct.toFixed(2)}%`}
                </span>
                {showPct && (
                  <span className="text-[11px] text-muted-foreground/60 leading-none">
                    {gain ? '↗' : '↘'} Today
                  </span>
                )}
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}

// ────────────────────────────────────────────────────────────────
// CRYPTO
// ────────────────────────────────────────────────────────────────

export const DiscoverMoreCrypto = memo(function DiscoverMoreCrypto({
  currentPair,
}: {
  currentPair: string;
}) {
  const [wrapRef, inView] = useInView<HTMLDivElement>();
  const candidates = useMemo(() => {
    const cur = currentPair.toUpperCase();
    return CRYPTO_ASSETS.filter((c) => c.pair.toUpperCase() !== cur).slice(0, 18);
  }, [currentPair]);

  return (
    <section ref={wrapRef} className="pb-5">
      <div className="flex items-baseline justify-between px-4 mb-3">
        <h3 className="text-[11px] font-semibold text-foreground/70 uppercase tracking-[0.14em]">Discover More</h3>
        <span className="text-[11px] text-muted-foreground/70">Trending crypto</span>
      </div>
      {inView ? <CryptoRail candidates={candidates} /> : <RailSkeleton count={6} />}
    </section>
  );
});

function CryptoRail({ candidates }: { candidates: typeof CRYPTO_ASSETS }) {
  const navigate = useNavigate();
  const pairs = useMemo(() => candidates.map((c) => c.pair), [candidates]);
  const live = useLiveCryptoPrices(pairs);

  const keys = useMemo(() => candidates.map((c) => c.pair.toUpperCase()), [candidates]);
  const quotes = useMemo(() => mergeWithCache(keys, live as any), [keys, live]);
  useEffect(() => { writeCachedQuotes(live as any); }, [live]);

  return (
    <div className={RAIL_CLS} data-no-pull-refresh style={{ touchAction: 'pan-x', WebkitOverflowScrolling: 'touch' }}>
      {candidates.map((c) => {
        const q = quotes[c.pair.toUpperCase()];
        const priceStr = q?.price != null && Number.isFinite(q.price) ? formatPrice(q.price, 'USD') : '—';
        const changePct = q?.changePct;
        const gain = (changePct ?? 0) >= 0;
        const hasPrice = q?.price != null && Number.isFinite(q.price);
        const showPct = changePct != null && Number.isFinite(changePct);
        return (
          <button
            key={c.pair}
            onClick={() => navigate(`/crypto/${c.pair}`)}
            className={CARD_CLS}
          >
            <div className="flex items-start gap-2.5">
              <div className="shrink-0 h-[38px] w-[38px] rounded-[11px] bg-background/70 border border-[hsl(var(--foreground)/0.08)] flex items-center justify-center overflow-hidden">
                <CryptoLogo baseAsset={c.symbol} size={30} />
              </div>
              <div className="min-w-0 flex-1 pt-0.5">
                <p className="text-[14px] font-bold text-foreground leading-tight tracking-tight truncate">
                  {c.symbol}
                </p>
                <p className="text-[11px] text-muted-foreground/75 leading-tight mt-[3px] truncate">
                  {c.name}
                </p>
              </div>
            </div>
            <div>
              <div className="text-[19px] font-bold text-foreground tabular-nums tracking-tight leading-none truncate">
                {hasPrice ? priceStr : <span className="text-muted-foreground/60 text-[13px] font-medium">Updating…</span>}
              </div>
              <div className="mt-1.5 flex items-center gap-1.5">
                <span
                  className={`text-[12px] font-semibold tabular-nums ${
                    !showPct ? 'text-muted-foreground/70' : gain ? 'text-gain' : 'text-loss'
                  }`}
                >
                  {!showPct ? '—' : `${gain ? '+' : ''}${changePct.toFixed(2)}%`}
                </span>
                {showPct && (
                  <span className="text-[11px] text-muted-foreground/60 leading-none">
                    {gain ? '↗' : '↘'} Today
                  </span>
                )}
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}

// ────────────────────────────────────────────────────────────────

function RailSkeleton({ count }: { count: number }) {
  return (
    <div className={RAIL_CLS}>
      {Array.from({ length: count }).map((_, i) => (
        // Still: shown only until the rail is scrolled into view, so nobody sees it pulse.
        <div key={i} className={CARD_CLS}>
          <div className="flex items-start gap-2.5">
            <div className="h-[38px] w-[38px] rounded-[11px] bg-muted/40" />
            <div className="flex-1 space-y-1.5 pt-1">
              <div className="h-3 w-16 bg-muted/40 rounded" />
              <div className="h-2 w-20 bg-muted/30 rounded" />
            </div>
          </div>
          <div className="space-y-1.5">
            <div className="h-4 w-20 bg-muted/40 rounded" />
            <div className="h-3 w-12 bg-muted/30 rounded" />
          </div>
        </div>
      ))}
    </div>
  );
}
