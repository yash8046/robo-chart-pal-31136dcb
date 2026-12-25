import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import MarketViewTabs from '@/components/home/MarketViewTabs';
import { Button } from '@/components/ui/button';
import { Compass, Search, Star, Wallet, X, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { MarketIndicesBar } from '@/components/MarketIndices';
import { Skeleton } from '@/components/ui/skeleton';
import FnoPositions from '@/components/fno/FnoPositions';
import type { FnoTicket } from '@/components/fno/FnoTradeSheet';
import { fmtExpiry, inr, type FnoQuote } from '@/lib/fno/api';
import type { LiveChainResult, LiveFuturesResult } from '@/lib/fno/liveChain';
import { useContractPrices, type InstrumentContract } from '@/lib/fno/contractPrices';
import { requestLiveFno } from '@/lib/fno/liveRequest';
import {
  contractKey, contractName, daysToExpiry, futureContract, isWatched, liveContract, popularContracts,
  readRecent, readWatch, recordRecent, toggleWatch, topMovers, withLive, type FnoContractItem, type SavedContract,
} from '@/lib/fno/explore';
import { isMonthlyExpiry, type FnoInstrument } from '../../../../supabase/functions/_shared/options/instruments';
import type { FnoSection } from '../shell/sections';
import { nseLogoPath, symbolLogoUrl } from '@/lib/tools/symbolLogo';

const PANES = [
  { key: 'explore', label: 'Explore', icon: Compass },
  { key: 'watchlist', label: 'Watchlist', icon: Star },
  { key: 'positions', label: 'Positions', icon: Wallet },
] as const;
type Pane = typeof PANES[number]['key'];

const MCX_MARKETS = [
  { symbol: 'GOLD', label: 'Gold' },
  { symbol: 'SILVER', label: 'Silver' },
  { symbol: 'CRUDEOIL', label: 'Crude Oil' },
  { symbol: 'NATURALGAS', label: 'Natural Gas' },
] as const;

interface McxFuturePrice { symbol: string; ltp: number | null; changePct: number | null }
interface McxFuturesResponse {
  snapshot?: {
    underlying?: { lastPrice?: number | null };
    contracts?: Array<{ expiry: string; ltp: number | null; changePercent: number | null }>;
  };
}

/** One restrained refresh per minute for the four discovery cards; absent prices stay absent. */
function useMcxFuturePrices(markets: readonly { symbol: string; label: string }[]) {
  return useQuery({
    queryKey: ['fno-explore-mcx-prices', markets.map(m => m.symbol)],
    queryFn: async (): Promise<McxFuturePrice[]> => Promise.all(markets.map(async market => {
      try {
        const data = await requestLiveFno<McxFuturesResponse>({ operation: 'futures', underlying: market.symbol, offset: 0, limit: 50 });
        const snapshot = data && 'snapshot' in data ? data.snapshot : undefined;
        const contracts = snapshot?.contracts ?? [];
        const front = [...contracts].sort((a, b) => a.expiry.localeCompare(b.expiry)).find(c => c.ltp != null && c.ltp > 0);
        const underlying = snapshot?.underlying?.lastPrice;
        return {
          symbol: market.symbol,
          ltp: front?.ltp ?? (underlying != null && underlying > 0 ? underlying : null),
          changePct: typeof front?.changePercent === 'number' && Number.isFinite(front.changePercent) ? front.changePercent : null,
        };
      } catch {
        return { symbol: market.symbol, ltp: null, changePct: null };
      }
    })),
    enabled: markets.length > 0,
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    retry: false,
  });
}

function useSaved(read: () => SavedContract[]) {
  const [v, setV] = useState(read);
  useEffect(() => { const f = () => setV(read()); window.addEventListener('fno-lists', f); window.addEventListener('storage', f); return () => { window.removeEventListener('fno-lists', f); window.removeEventListener('storage', f); }; }, [read]);
  return v;
}

const savedRef = (c: SavedContract): InstrumentContract | null => !c.expiry || c.type === 'IDX' ? null
  : c.type === 'FUT' ? { instrument: c.symbol, kind: 'future', expiry: c.expiry }
  : c.strike ? { instrument: c.symbol, kind: 'option', strike: c.strike, optionType: c.type, expiry: c.expiry } : null;

const pctText = (p: number | null) => p == null ? '—' : `${p > 0 ? '+' : ''}${p.toFixed(2)}%`;
const tone = (p: number | null) => p == null || p === 0 ? 'text-muted-foreground' : p > 0 ? 'text-gain' : 'text-loss';

// Indices never have an underlying logo — show the colored TypeBadge
// directly. Stock & commodity futures/options use the TradingView
// SVG proxy same as ZS does on its contract cards.
const INDEX_UNDERLYINGS = new Set(['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY', 'SENSEX', 'BANKEX']);

function TypeBadge({ type }: { type: FnoContractItem['type'] }) {
  return <span className={cn('grid h-8 w-8 shrink-0 place-items-center rounded-full text-[10px] font-bold',
    type === 'CE' ? 'bg-gain/10 text-gain' : type === 'PE' ? 'bg-loss/10 text-loss' : 'bg-primary/10 text-primary')}>{type === 'IDX' ? 'IDX' : type}</span>;
}

/** Combined logo + side badge for an F&O contract card (ZS parity).
 *  Shows the underlying's TradingView-CDN logo with a tiny CE/PE/FUT
 *  pip in the bottom-right; falls back to the colored TypeBadge when
 *  no logo exists or the image fails to load. */
function ContractLogo({ symbol, type }: { symbol: string; type: FnoContractItem['type'] }) {
  const [failed, setFailed] = useState(false);
  const isIndex = INDEX_UNDERLYINGS.has(symbol.toUpperCase());
  const logo = isIndex ? null : symbolLogoUrl(nseLogoPath(symbol));
  if (!logo || failed) return <TypeBadge type={type} />;
  return (
    <span className="relative inline-block h-8 w-8 shrink-0">
      <img
        src={logo}
        alt=""
        width={32}
        height={32}
        loading="lazy"
        className="h-8 w-8 rounded-full bg-muted/40 object-contain p-0.5"
        onError={() => setFailed(true)}
      />
      {type !== 'IDX' && (
        <span className={cn(
          'absolute -bottom-0.5 -right-0.5 grid h-3.5 min-w-[18px] place-items-center rounded-full border border-background px-0.5 text-[10px] font-bold leading-none',
          type === 'CE' ? 'bg-gain text-background' : type === 'PE' ? 'bg-loss text-background' : 'bg-primary text-background',
        )}>
          {type}
        </span>
      )}
    </span>
  );
}

function Heading({ title, action }: { title: string; action?: ReactNode }) {
  return <div className="flex items-center justify-between px-1"><h2 className="text-[13px] font-medium text-foreground">{title}</h2>{action}</div>;
}

function ContractCard({ c, onOpen }: { c: FnoContractItem; onOpen: (c: FnoContractItem) => void }) {
  const [watched, setWatched] = useState(() => isWatched(c.key));
  return (
    <div className="relative">
      <button type="button" onClick={() => onOpen(c)} aria-label={`Open ${contractName(c)} quick actions`} className="flex min-h-[92px] w-full flex-col justify-between rounded-xl border border-border/30 bg-card/80 p-3 text-left shadow-sm transition-transform duration-100 active:scale-[0.98]">
        <div className="flex items-center gap-2 pr-6">
          <ContractLogo symbol={c.symbol} type={c.type} />
          <div className="min-w-0">
            <p className="truncate text-[12px] font-semibold text-foreground">{c.type === 'CE' || c.type === 'PE' ? `${c.strike} ${c.type}` : contractName(c)}</p>
            <p className="truncate text-[10px] text-muted-foreground">{c.type === 'IDX' ? 'Index' : [c.type === 'FUT' ? '' : c.symbol, c.expiry ? fmtExpiry(c.expiry) : ''].filter(Boolean).join(' · ')}</p>
          </div>
        </div>
        <div className="mt-2 flex items-baseline justify-between gap-2">
          <span className="font-mono text-[13px] font-semibold tabular-nums text-foreground">{inr(c.ltp)}</span>
          <span className={cn('shrink-0 font-mono text-[11px] tabular-nums', tone(c.changePct))}>{pctText(c.changePct)}</span>
        </div>
      </button>
      {c.type !== 'IDX' && <button type="button" aria-label={watched ? `Remove ${contractName(c)} from watchlist` : `Add ${contractName(c)} to watchlist`} aria-pressed={watched}
        onClick={() => { toggleWatch(c); setWatched(w => !w); }} className="absolute right-1 top-1 grid h-9 w-9 place-items-center rounded-full text-muted-foreground active:scale-95">
        <Star className={cn('h-3.5 w-3.5', watched && 'fill-primary text-primary')} />
      </button>}
    </div>
  );
}

function MoversCard({ title, items, loading, onOpen, desktop }: { title: string; items: FnoContractItem[]; loading: boolean; onOpen: (c: FnoContractItem) => void; desktop: boolean }) {
  if (!loading && items.length === 0) return null;
  return (
    <section className="space-y-2">
      <Heading title={title} />
      {loading && items.length === 0
        ? <ContractGridSkeleton count={4} desktop={desktop} />
        : <div className="grid grid-cols-2 gap-2">{items.map(c => <ContractCard key={c.key} c={c} onOpen={onOpen} />)}</div>}
    </section>
  );
}

/** Four-tile skeleton placeholder used while F&O discovery loads. */
function ContractGridSkeleton({ count, desktop }: { count: number; desktop: boolean }) {
  return (
    <div className={cn('grid gap-2', desktop ? 'grid-cols-2 xl:grid-cols-3' : 'grid-cols-2')}>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="min-h-[92px] rounded-xl bg-card/60 p-2.5">
          <Skeleton className="h-3 w-12" />
          <Skeleton className="mt-2 h-4 w-20" />
          <Skeleton className="mt-3 h-3 w-16" />
        </div>
      ))}
    </div>
  );
}

function SmallItem({ c, onClick }: { c: SavedContract & { live?: boolean }; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="w-[96px] flex-shrink-0 rounded-xl border border-border/40 bg-card px-2 py-2.5 text-center transition-transform duration-100 active:scale-95">
      <div className="mx-auto mb-1 flex justify-center"><ContractLogo symbol={c.symbol} type={c.type} /></div>
      <p className="truncate text-[11px] font-semibold text-foreground">{c.type === 'IDX' || c.type === 'FUT' ? contractName(c) : `${c.strike} ${c.type}`}</p>
      <p className="truncate text-[10px] font-semibold text-foreground">{c.ltp > 0 ? inr(c.ltp) : '—'}</p>
      <p className={cn('truncate text-[10px] font-medium', tone(c.changePct))}>{pctText(c.changePct)}</p>
    </button>
  );
}

interface Props {
  layout: 'desktop' | 'mobile';
  inst: FnoInstrument;
  instruments: FnoInstrument[];
  onSymbolChange: (s: string) => void;
  quote: FnoQuote | undefined;
  isLoading: boolean;
  unavailableMessage?: string;
  change: number | null;
  expiry: string;
  onExpiryChange: (e: string) => void;
  liveChain: LiveChainResult;
  liveFutures: LiveFuturesResult;
  onOpen: (s: FnoSection) => void;
  onInspect: (c: FnoContractItem) => void;
  onTrade: (t: FnoTicket) => void;
  /** Rendered above the ticker on mobile (shared app header). */
  header?: ReactNode;
}

/** F&O Explore: market discovery only (ticker, search, recents, contracts, snapshot, expiries, movers). Tools live in the Tools tab. */
export default function FnoExplore({ layout, inst, instruments, onSymbolChange, quote, isLoading, unavailableMessage, change, expiry, onExpiryChange, liveChain, liveFutures, onOpen, onInspect, header }: Props) {
  const desktop = layout === 'desktop';
  const [params, setParams] = useSearchParams();
  const pane: Pane = (PANES.find(p => p.key === params.get('pane'))?.key) ?? 'explore';
  const setPane = (p: Pane) => setParams(n => { const x = new URLSearchParams(n); if (p === 'explore') x.delete('pane'); else x.set('pane', p); return x; }, { replace: true });
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const symbol = inst.symbol;
  const mcxMarkets = useMemo(() => MCX_MARKETS.filter(m => instruments.some(i => i.symbol === m.symbol && i.kind === 'commodity')), [instruments]);
  const mcxPricesQuery = useMcxFuturePrices(mcxMarkets);
  const mcxPrices = useMemo(() => new Map((mcxPricesQuery.data ?? []).map(p => [p.symbol, p])), [mcxPricesQuery.data]);
  const rows = liveChain.rows;
  const board = liveFutures.board ?? [];
  const a = liveChain.analytics;
  const popular = useMemo(() => popularContracts(symbol, expiry, rows, board, a.atm), [symbol, expiry, rows, board, a.atm]);
  const gainers = useMemo(() => topMovers(symbol, expiry, rows, board, 'gainers', 4), [symbol, expiry, rows, board]);
  const losers = useMemo(() => topMovers(symbol, expiry, rows, board, 'losers', 4), [symbol, expiry, rows, board]);
  const liveMap = useMemo(() => {
    const m = new Map<string, FnoContractItem>();
    for (const c of [...topMovers(symbol, expiry, rows, board, 'gainers', 999), ...topMovers(symbol, expiry, rows, board, 'losers', 999), ...popular]) m.set(c.key, c);
    if (quote) m.set(contractKey(symbol, 'IDX'), { key: contractKey(symbol, 'IDX'), symbol, type: 'IDX', ltp: quote.spot, changePct: change });
    return m;
  }, [symbol, expiry, rows, board, popular, quote, change]);
  // Saved contracts of other instruments or expiries are not in this chain: their prices are asked for one
  // by one, because the saved number is the one from the last visit.
  const savedRecent = useSaved(readRecent), savedWatch = useSaved(readWatch);
  const priceOf = useContractPrices((pane === 'watchlist' ? savedWatch : pane === 'explore' ? savedRecent : []).flatMap(c => liveMap.has(c.key) ? [] : savedRef(c) ?? []));
  const priced = (saved: SavedContract[]) => withLive(saved, liveMap).map(c => {
    const ref = c.live ? null : savedRef(c), now = ref && priceOf(ref);
    return now ? { ...c, ltp: now.ltp, changePct: now.changePercent, live: true } : c;
  });
  const recent = priced(savedRecent);
  const watch = priced(savedWatch);

  const pickSymbol = (s: string) => {
    if (!instruments.some(i => i.symbol === s)) return;
    onSymbolChange(s);
  };
  const openContract = (c: FnoContractItem) => {
    recordRecent(c);
    if (c.type === 'IDX') { pickSymbol(c.symbol); return; }
    onInspect(c);
  };
  const openUnderlying = (s: string) => {
    pickSymbol(s);
    const i = instruments.find(x => x.symbol === s);
    if (i) recordRecent({ key: contractKey(s, 'IDX'), symbol: s, type: 'IDX', ltp: s === symbol && quote ? quote.spot : 0, changePct: s === symbol ? change : null });
  };

  // F&O Explore search.
  //
  // One card per matched instrument:
  //   • Bare query ("ni", "nifty", "gold")       → underlying card; opens
  //     the contract sheet for its nearest-expiry FUT (View Chart / Buy /
  //     Sell / Depth etc.).
  //   • With a strike ("nifty 25500")            → BOTH a CE and PE card at
  //     that strike; tap opens the sheet for the specific leg.
  //   • With strike + side ("nifty 25500 ce")    → that one leg only.
  //
  // Picking a cross-symbol result switches to that symbol and queues a
  // pending inspect; the sheet opens once the new symbol's live rows and
  // futures board load.
  type PendingInspect =
    | { symbol: string; kind: 'FUT' }
    | { symbol: string; kind: 'CE' | 'PE'; strike: number };
  const [pendingInspect, setPendingInspect] = useState<PendingInspect | null>(null);

  const inspectFromSeed = (p: PendingInspect): boolean => {
    if (p.symbol !== symbol) return false;
    if (p.kind === 'FUT') {
      const front = board[0];
      if (!front) return false;
      const fut = futureContract(symbol, front);
      if (!fut) return false;
      openContract(fut);
      return true;
    }
    if (!rows.length || !expiry) return false;
    const seed: FnoContractItem = {
      key: contractKey(symbol, p.kind, expiry, p.strike),
      symbol,
      type: p.kind,
      strike: p.strike,
      expiry,
      ltp: 0,
      changePct: null,
    };
    const hydrated = liveContract(seed, expiry, rows, board) ?? seed;
    openContract(hydrated);
    return true;
  };

  // Resolve queued pending inspect when the new symbol's data arrives.
  useEffect(() => {
    if (!pendingInspect) return;
    if (inspectFromSeed(pendingInspect)) setPendingInspect(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingInspect, symbol, rows, board, expiry]);

  type SearchResult = {
    id: string;
    label: string;
    sub: string;
    sideBadge?: 'CE' | 'PE';
    logoUrl?: string | null;
    onPick: () => void;
  };

  // ZS-parity upstream fallback. When the user's query matches thin local
  // instrument results (fewer than 3) we hit `tools-fno-search`, which
  // searches `fno_instrument_specs` and falls back to Groww's search for
  // broader coverage (and ships logos for stock F&O underlyings).
  type UpstreamHit = { underlying: string; name: string; segment: string; exchange: string; lotSize: number | null; yahoo: string | null; logoUrl: string | null; source: 'local' | 'groww'; score: number };
  const [upstreamHits, setUpstreamHits] = useState<UpstreamHit[]>([]);
  const upstreamSeq = useRef(0);
  useEffect(() => {
    const trimmed = query.trim();
    // Bail early when strikes are embedded ("nifty 25500") — those cards
    // come from local instruments; the upstream layer is for discovering
    // new underlyings only.
    const hasStrike = /\b\d{2,6}\b/.test(trimmed);
    if (!trimmed || trimmed.length < 2 || hasStrike) {
      setUpstreamHits([]);
      return;
    }
    const localCount = instruments.filter(i => {
      const t = trimmed.toLowerCase();
      return i.symbol.toLowerCase().includes(t) || i.name.toLowerCase().includes(t);
    }).length;
    if (localCount >= 3) { setUpstreamHits([]); return; }
    const seq = ++upstreamSeq.current;
    const t = window.setTimeout(async () => {
      try {
        const { supabase } = await import('@/integrations/supabase/client');
        const r = await supabase.functions.invoke('tools-fno-search', { body: { query: trimmed, limit: 10 } });
        if (seq !== upstreamSeq.current || r.error) return;
        const hits = ((r.data as { hits?: UpstreamHit[] })?.hits ?? []).filter(h => h.underlying);
        setUpstreamHits(hits);
      } catch { if (seq === upstreamSeq.current) setUpstreamHits([]); }
    }, 220);
    return () => window.clearTimeout(t);
  }, [query, instruments]);

  const results = useMemo<SearchResult[]>(() => {
    const raw = query.trim().toLowerCase();
    if (!raw) return [];

    const tokens = raw.split(/\s+/).filter(Boolean);
    let strike: number | null = null;
    let side: 'CE' | 'PE' | null = null;
    const textToks: string[] = [];

    for (const tok of tokens) {
      // "25500ce" / "76000pe" composite.
      const composite = /^(\d{2,6})(ce|pe|c|p|call|put)$/.exec(tok);
      if (composite) {
        strike = Number(composite[1]);
        const s = composite[2];
        side = (s === 'ce' || s === 'c' || s === 'call') ? 'CE' : 'PE';
        continue;
      }
      if (/^\d{2,6}$/.test(tok)) { strike = Number(tok); continue; }
      if (tok === 'ce' || tok === 'call' || tok === 'c') { side = 'CE'; continue; }
      if (tok === 'pe' || tok === 'put' || tok === 'p') { side = 'PE'; continue; }
      // Noise words we accept without side-effects — the user typed them
      // to describe intent but they don't change the result shape.
      if (tok === 'fut' || tok === 'future' || tok === 'futures') continue;
      if (tok === 'opt' || tok === 'option' || tok === 'options' || tok === 'chain') continue;
      textToks.push(tok);
    }

    if (!textToks.length) return [];
    const joined = textToks.join('');

    const matched = instruments.filter(i => {
      const sym = i.symbol.toLowerCase();
      const name = i.name.toLowerCase();
      return (
        sym.includes(joined) ||
        textToks.every(t => sym.includes(t) || name.includes(t))
      );
    }).slice(0, 6);

    const dispatch = (p: PendingInspect) => {
      setQuery('');
      setFocused(false);
      if (!inspectFromSeed(p)) {
        pickSymbol(p.symbol);
        setPendingInspect(p);
      }
    };

    const out: SearchResult[] = [];
    for (const i of matched) {
      if (strike != null) {
        const step = i.strikeStep || 50;
        const snapped = Math.round(strike / step) * step;
        const sidesToShow: Array<'CE' | 'PE'> = side ? [side] : ['CE', 'PE'];
        for (const s of sidesToShow) {
          out.push({
            id: `${i.symbol}-${snapped}-${s}`,
            label: `${i.symbol} ${snapped.toLocaleString('en-IN')} ${s}`,
            sub: `${s === 'CE' ? 'Call' : 'Put'} · ${i.name}`,
            sideBadge: s,
            onPick: () => dispatch({ symbol: i.symbol, kind: s, strike: snapped }),
          });
        }
        continue;
      }
      // Bare symbol match — one card. Local instruments already have
      // trading-engine support so we can open a FUT inspect immediately.
      out.push({
        id: `${i.symbol}-u`,
        label: i.symbol,
        sub: i.name,
        onPick: () => dispatch({ symbol: i.symbol, kind: 'FUT' }),
      });
    }

    // ZS-parity: append upstream-discovered underlyings not already in
    // the local matches. Clicking one switches to that symbol and tries
    // to open a FUT inspect; if the instrument isn't in the live specs
    // list, that falls back to showing the symbol in explore.
    if (strike == null) {
      const seen = new Set(out.map(r => r.label.toUpperCase()));
      for (const g of upstreamHits) {
        if (seen.has(g.underlying.toUpperCase())) continue;
        out.push({
          id: `${g.underlying}-g`,
          label: g.underlying,
          sub: g.source === 'groww' ? `${g.name} · ${g.exchange} · ${g.segment}` : `${g.name}${g.lotSize ? ` · Lot ${g.lotSize}` : ''} · ${g.exchange}`,
          logoUrl: g.logoUrl,
          onPick: () => dispatch({ symbol: g.underlying, kind: 'FUT' }),
        });
      }
    }

    return out.slice(0, 20);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, instruments, symbol, rows, board, expiry, upstreamHits]);

  const searchBar = (
    <div className="relative">
      <div className={cn('flex items-center gap-2.5 glass-surface rounded-2xl px-4 py-3 transition-all', focused && 'border-primary/30 bg-card/60')}>
        <Search className="h-4 w-4 flex-shrink-0 text-muted-foreground/40" />
        <input
          type="text"
          aria-label="Search F&O"
          placeholder="Search NIFTY, GOLD or NIFTY 25500 CE"
          value={query}
          onChange={e => setQuery(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setTimeout(() => setFocused(false), 200)}
          className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/30"
        />
        {query && (
          <button type="button" aria-label="Clear search" onClick={() => setQuery('')} className="p-0.5">
            <X className="h-3.5 w-3.5 text-muted-foreground/40" />
          </button>
        )}
      </div>
      {focused && query && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-[360px] overflow-y-auto rounded-2xl glass-card-strong shadow-2xl">
          {results.length ? results.map(r => (
            <button
              key={r.id}
              type="button"
              onMouseDown={() => r.onPick()}
              className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/20"
            >
              {/* Logo (upstream-supplied) or 2-letter fallback — same
                  grammar as the stock search row. */}
              {r.logoUrl ? (
                <img
                  src={r.logoUrl}
                  alt=""
                  width={28}
                  height={28}
                  loading="lazy"
                  className="h-7 w-7 shrink-0 rounded-md bg-muted/40 object-contain"
                  onError={e => { (e.currentTarget as HTMLImageElement).style.visibility = 'hidden'; }}
                />
              ) : (
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-muted/40 text-[10px] font-semibold text-muted-foreground">
                  {r.label.slice(0, 2)}
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-semibold text-foreground">{r.label}</span>
                <span className="block truncate text-[10px] text-muted-foreground/60">{r.sub}</span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                {r.sideBadge && (
                  <span className={cn(
                    'rounded-full px-2 py-0.5 font-mono text-[10px] font-bold',
                    r.sideBadge === 'CE' ? 'bg-gain/15 text-gain' : 'bg-loss/15 text-loss',
                  )}>{r.sideBadge}</span>
                )}
                <ChevronRight className="h-4 w-4 text-muted-foreground/50" />
              </span>
            </button>
          )) : <div className="px-4 py-6 text-center text-sm text-muted-foreground/40">No F&amp;O instruments found.</div>}
        </div>
      )}
    </div>
  );

  const segments = <MarketViewTabs tabs={PANES} value={pane} onChange={setPane} label="F&O views" />;

  const ivMetric = quote ? (quote.ivSource === 'india_vix' ? { label: 'India VIX', value: (quote.iv * 100).toFixed(2) } : { label: 'ATM IV', value: `${(quote.iv * 100).toFixed(1)}%` }) : null;
  const totalOi = a.hasOi ? rows.reduce((s, r) => s + (r.ce.oi ?? 0) + (r.pe.oi ?? 0), 0) : null;
  const metrics = [
    totalOi ? { label: 'Total OI', value: totalOi.toLocaleString('en-IN', { notation: 'compact', maximumFractionDigits: 2 }) } : null,
    a.pcr != null ? { label: 'PCR', value: a.pcr.toFixed(2) } : null,
    a.maxPain != null ? { label: 'Max Pain', value: a.maxPain.toLocaleString('en-IN') } : null,
    ivMetric,
  ].filter((m): m is { label: string; value: string } => !!m);

  const explore = (
    <div className={cn(desktop ? 'grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]' : 'space-y-6')}>
      <div className="min-w-0 space-y-6">
        {recent.length > 0 && <section className="space-y-2">
          <Heading title="Recently Viewed" />
          <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-thin">{recent.map(c => <SmallItem key={c.key} c={c} onClick={() => openContract(c)} />)}</div>
        </section>}

        <section className="space-y-2">
          <Heading title={`Popular Contracts · ${symbol}`} action={quote && <span className="font-mono text-[11px] tabular-nums text-muted-foreground">{inr(quote.spot)}{change != null && <span className={tone(change)}> {pctText(change)}</span>}</span>} />
          {isLoading && popular.length === 0 ? <ContractGridSkeleton count={desktop ? 6 : 4} desktop={desktop} />
            : unavailableMessage ? <p className="px-1 text-xs text-warning">{unavailableMessage}</p>
            : popular.length === 0 ? null
            : <div className={cn('grid gap-2', desktop ? 'grid-cols-2 xl:grid-cols-3' : 'grid-cols-2')}>
              {popular.map(c => <ContractCard key={c.key} c={c} onOpen={openContract} />)}
              <button type="button" onClick={() => onOpen('chain')} className="flex min-h-[92px] items-center justify-center gap-1 rounded-xl border border-dashed border-border/60 bg-card/40 text-[12px] font-semibold text-primary active:scale-[0.98]">View more <ChevronRight className="h-4 w-4" /></button>
            </div>}
        </section>

        <MoversCard title="Top Gainers" items={gainers} loading={isLoading} onOpen={openContract} desktop={desktop} />
        <MoversCard title="Top Losers" items={losers} loading={isLoading} onOpen={openContract} desktop={desktop} />
      </div>

      <div className="min-w-0 space-y-6">
        <section className="overflow-hidden rounded-2xl border border-border/40 bg-card/60 shadow-sm">
          <div className="flex items-center justify-between border-b border-border/30 px-3 py-3">
            <h2 className="text-[13px] font-semibold text-foreground">MCX Commodities</h2>
            <Link to="/mcx" className="flex min-h-9 items-center gap-1 rounded-full px-2 text-[11px] font-semibold text-primary">Open MCX<ChevronRight className="h-3.5 w-3.5" /></Link>
          </div>
          <div className="grid grid-cols-2 gap-1.5 p-2">
            {mcxMarkets.map(m => {
              const price = mcxPrices.get(m.symbol);
              return (
                <button key={m.symbol} type="button" aria-label={`Open ${m.label} MCX`} onClick={() => openUnderlying(m.symbol)} className="flex min-h-[64px] items-center justify-between gap-2 rounded-xl bg-background/40 px-3 py-2 text-left active:scale-[0.98]">
                  <span className="min-w-0">
                    <span className="flex items-center gap-0.5 text-xs font-semibold text-foreground"><span className="truncate">{m.label}</span><ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" /></span>
                    <span className="block truncate text-[10px] text-muted-foreground">{m.symbol}</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block font-mono text-[12px] font-semibold tabular-nums text-foreground">{price?.ltp ? inr(price.ltp) : mcxPricesQuery.isLoading ? '…' : '—'}</span>
                    <span className={cn('block font-mono text-[10px] tabular-nums', tone(price?.changePct ?? null))}>{pctText(price?.changePct ?? null)}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {metrics.length > 0 && <section className="space-y-2">
          <Heading title="Market Snapshot" />
          <div className="grid grid-cols-2 gap-2">
            {metrics.map(m => <div key={m.label} className="rounded-xl bg-card px-3 py-2.5"><p className="text-[10px] font-medium text-muted-foreground">{m.label}</p><p className="mt-0.5 font-mono text-[13px] font-semibold tabular-nums text-foreground">{m.value}</p></div>)}
          </div>
        </section>}

        {quote && quote.expiries.length > 0 && <section className="space-y-2">
          <Heading title="Upcoming Expiries" />
          <div className={cn('flex gap-2 pb-1', desktop ? 'flex-wrap' : 'overflow-x-auto scrollbar-thin')}>
            {quote.expiries.slice(0, 8).map(e => {
              const d = daysToExpiry(e);
              return <button key={e} type="button" onClick={() => { onExpiryChange(e); onOpen('chain'); }} className={cn('w-[104px] flex-shrink-0 rounded-xl bg-card p-2.5 text-left active:scale-95', e === expiry && 'ring-1 ring-primary/40')}>
                <p className="truncate text-[10px] font-medium text-muted-foreground">{symbol}</p>
                <p className="text-[13px] font-semibold text-foreground">{fmtExpiry(e)}</p>
                <p className="text-[10px] text-muted-foreground">{isMonthlyExpiry(inst, e) ? 'Monthly' : 'Weekly'} · <span className="text-primary">{d <= 0 ? 'Today' : `${d}d`}</span></p>
              </button>;
            })}
          </div>
        </section>}
        <p className="px-1 text-[11px] leading-snug text-muted-foreground">Practice with virtual money only. Not SEBI/SEC registered; nothing here is investment advice.</p>
      </div>
    </div>
  );

  const watchPane = (
    <section aria-label="Watched contracts" className="mx-auto w-full max-w-4xl space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2"><h2 className="text-base font-semibold text-foreground">Watchlist</h2><span className="text-xs tabular-nums text-muted-foreground">{watch.length}</span></div>
      </div>
      {watch.length ? <div className="divide-y divide-border/50">
        {watch.map(c => <div key={c.key} className="flex min-w-0 items-center gap-1 py-1">
          <Button variant="ghost" onClick={() => openContract(c)} aria-label={`Open ${contractName(c)} quick actions`} className="h-auto min-h-[76px] min-w-0 flex-1 justify-start gap-3 whitespace-normal rounded-lg px-2 text-left">
            <TypeBadge type={c.type} />
            <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-semibold text-foreground">{c.symbol}{c.strike != null ? ` ${c.strike}` : ''} {c.type === 'FUT' ? 'Future' : c.type === 'CE' ? 'Call' : 'Put'}</span><span className="block text-[11px] text-muted-foreground">{c.expiry ? fmtExpiry(c.expiry) : 'Index'}{!c.live ? ' · Last saved' : ''}</span></span>
            <span className="shrink-0 text-right"><span className="block font-mono text-[13px] font-semibold tabular-nums text-foreground">{c.ltp > 0 ? inr(c.ltp) : '—'}</span><span className={cn('block font-mono text-[11px] tabular-nums', tone(c.changePct))}>{pctText(c.changePct)}</span></span>
          </Button>
          <Button variant="ghost" size="icon" aria-label={`Remove ${contractName(c)} from watchlist`} title="Remove from watchlist" aria-pressed className="h-11 w-11 shrink-0 rounded-lg text-primary" onClick={() => toggleWatch(c)}><Star className="fill-primary/20" /></Button>
        </div>)}
      </div> : <div className="flex flex-col items-center py-12 text-center"><span className="mb-4 grid h-14 w-14 place-items-center rounded-full bg-muted/60"><Star className="h-6 w-6 text-muted-foreground" /></span><h3 className="text-sm font-semibold text-foreground">No saved contracts yet</h3><Button variant="outline" className="mt-5 min-h-11 rounded-lg" onClick={() => setPane('explore')}>Explore contracts<ChevronRight /></Button></div>}
    </section>
  );

  const body = pane === 'explore' ? explore : pane === 'watchlist' ? watchPane : <div className="mx-auto w-full max-w-4xl"><FnoPositions /></div>;

  if (desktop) return (
    <div className="mx-auto w-full max-w-6xl space-y-4 px-5 py-4">
      <h1 className="sr-only">F&amp;O</h1>
      <MarketIndicesBar forceRegion="IN" />
      <div className="flex flex-wrap items-center gap-3"><div className="min-w-[280px] flex-1">{searchBar}</div><div className="w-full max-w-md">{segments}</div></div>
      {body}
    </div>
  );
  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-background">
      <h1 className="sr-only">F&amp;O</h1>
      <div className="sticky top-0 z-30 flex-shrink-0 border-0 border-b border-border/10 glass-card-strong pt-[max(0.5rem,env(safe-area-inset-top))]">
        <div className="px-4 pb-2 pt-1">
          {header}
          <MarketIndicesBar forceRegion="IN" />
          {searchBar}
          <div className="mt-3 pb-0.5">{segments}</div>
        </div>
      </div>
      <div data-scroll-container className="min-h-0 flex-1 overflow-y-auto">
        <div className="space-y-5 px-4 pb-36 pt-4">{body}</div>
      </div>
    </div>
  );
}
