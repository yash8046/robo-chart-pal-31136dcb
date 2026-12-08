import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import MarketViewTabs from '@/components/home/MarketViewTabs';
import { Button } from '@/components/ui/button';
import { Compass, Gem, Loader2, Search, Star, TrendingDown, TrendingUp, Wallet, X, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { MarketTicker, fetchGrowwIndexSpot, type MarketTickerItem } from '@/components/MarketIndices';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { useFnoBatchTicks } from '@/lib/fno/batchStream';
import FnoPositions from '@/components/fno/FnoPositions';
import type { FnoTicket } from '@/components/fno/FnoTradeSheet';
import { fmtExpiry, inr, type FnoQuote } from '@/lib/fno/api';
import { chainAnalytics } from '@/lib/fno/chainAnalytics';
import type { LiveChainResult, LiveFuturesResult } from '@/lib/fno/liveChain';
import { requestLiveFno } from '@/lib/fno/liveRequest';
import {
  absChange, contractKey, contractName, daysToExpiry, isWatched, popularContracts, readRecent, readWatch,
  recordRecent, toggleWatch, topMovers, withLive, type FnoContractItem, type SavedContract,
} from '@/lib/fno/explore';
import { findInstrument, isMonthlyExpiry, type FnoInstrument } from '../../../../supabase/functions/_shared/options/instruments';
import type { FnoSection } from '../shell/sections';

// Each ticker row needs the Groww spot symbol (NIFTY) AND the front-month
// futures contract id so the WebSocket batch stream can push live ticks.
// The futures map is updated every expiry rollover; see fno-stream.
const TICKER = [
  { name: 'NIFTY 50',  symbol: 'NIFTY',     fut: 'NIFTY26DECFUT' },
  { name: 'BANK NIFTY', symbol: 'BANKNIFTY', fut: 'BANKNIFTY26DECFUT' },
  { name: 'SENSEX',    symbol: 'SENSEX',    fut: 'SENSEX26DECFUT' },
  { name: 'FINNIFTY',  symbol: 'FINNIFTY',  fut: 'FINNIFTY26DECFUT' },
];
const PANES = [
  { key: 'explore', label: 'Explore', icon: Compass },
  { key: 'watchlist', label: 'Watchlist', icon: Star },
  { key: 'positions', label: 'Positions', icon: Wallet },
] as const;
type Pane = typeof PANES[number]['key'];

const isNseOpen = () => {
  const d = new Date(Date.now() + 330 * 60_000);
  const m = d.getUTCHours() * 60 + d.getUTCMinutes();
  return d.getUTCDay() > 0 && d.getUTCDay() < 6 && m >= 555 && m <= 930;
};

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

async function yahooSpot(symbol: string): Promise<{ price: number; changePercent: number | null } | null> {
  const yahoo = findInstrument(symbol)?.underlyingYahoo;
  if (!yahoo) return null;
  try {
    const snap = await fetchYahooFinanceData(yahoo, 'SD_1D', false, 'IN', false, true);
    const price = Number(snap.regularMarketPrice || snap.candles?.[snap.candles.length - 1]?.close || 0);
    const prev = Number(snap.previousClose || 0);
    return price > 0 ? { price, changePercent: prev > 0 ? ((price - prev) / prev) * 100 : null } : null;
  } catch { return null; }
}

/** Index ticker for F&O Explore: same MarketTicker as Stocks, live spot from
 *  the F&O quote feed. The HTTP query is kept as a slow safety-net / seed
 *  while the fno-stream WebSocket pushes 400 ms ticks for the same contracts.
 *  WS tick values override the HTTP snapshot whenever both are present. */
export function FnoIndexTicker({ onSelect }: { onSelect: (symbol: string) => void }) {
  // Slow HTTP seed so the ticker shows SOMETHING before the WS connects (and
  // during the ~0.5 s handshake). Dropped from 15 s to 60 s because the WS
  // is now the primary feed; the old 15 s fire was what you saw as the pulse.
  const q = useQuery({
    queryKey: ['fno-explore-ticker'],
    queryFn: async () => Promise.all(TICKER.map(async t => ({ ...t, spot: await fetchGrowwIndexSpot(t.symbol) ?? await yahooSpot(t.symbol) }))),
    staleTime: 10_000,
    refetchInterval: () => (isNseOpen() ? 60_000 : 300_000),
  });

  // WebSocket live push (ZeroStake's SubscribeRealtime pattern). Only active
  // during market hours; off-hours the HTTP seed holds the last close.
  const wsEnabled = isNseOpen();
  const wsTicks = useFnoBatchTicks({
    contractIds: TICKER.map(t => t.fut),
    exchange: 'NSE',
    cadenceMs: 400,
    enabled: wsEnabled,
  });

  const items: MarketTickerItem[] = TICKER.map(t => {
    const ws = wsTicks?.[t.fut];
    const seed = q.data?.find(s => s.symbol === t.symbol)?.spot;
    const price = ws?.ltp ?? seed?.price ?? 0;
    // WS carries dayChangePerc directly; fall back to deriving from the WS
    // prev close, then the HTTP seed's change.
    const changePercent = ws?.dayChangePerc
      ?? (ws?.close && ws?.ltp ? ((ws.ltp - ws.close) / ws.close) * 100 : seed?.changePercent ?? 0);
    return { name: t.name, symbol: t.symbol, price, changePercent, displaySymbol: '' as const };
  }).filter(i => i.price > 0);

  return <MarketTicker items={items} loading={q.isLoading && items.length === 0} onSelect={i => onSelect(i.symbol)} />;
}

function useSaved(read: () => SavedContract[]) {
  const [v, setV] = useState(read);
  useEffect(() => { const f = () => setV(read()); window.addEventListener('fno-lists', f); window.addEventListener('storage', f); return () => { window.removeEventListener('fno-lists', f); window.removeEventListener('storage', f); }; }, [read]);
  return v;
}

const pctText = (p: number | null) => p == null ? '—' : `${p > 0 ? '+' : ''}${p.toFixed(2)}%`;
const tone = (p: number | null) => p == null || p === 0 ? 'text-muted-foreground' : p > 0 ? 'text-gain' : 'text-loss';

function TypeBadge({ type }: { type: FnoContractItem['type'] }) {
  return <span className={cn('grid h-8 w-8 shrink-0 place-items-center rounded-full text-[9px] font-bold',
    type === 'CE' ? 'bg-gain/10 text-gain' : type === 'PE' ? 'bg-loss/10 text-loss' : 'bg-primary/10 text-primary')}>{type === 'IDX' ? 'IDX' : type}</span>;
}

function Heading({ title, action }: { title: string; action?: ReactNode }) {
  return <div className="flex items-center justify-between px-1"><h2 className="text-[13px] font-medium text-foreground">{title}</h2>{action}</div>;
}

function ContractCard({ c, onOpen }: { c: FnoContractItem; onOpen: (c: FnoContractItem) => void }) {
  const abs = absChange(c.ltp, c.changePct);
  const [watched, setWatched] = useState(() => isWatched(c.key));
  return (
    <div className="relative">
      <button type="button" onClick={() => onOpen(c)} aria-label={`Open ${contractName(c)} quick actions`} className="flex min-h-[92px] w-full flex-col justify-between rounded-xl border border-border/30 bg-card/80 p-3 text-left shadow-sm transition-transform duration-100 active:scale-[0.98]">
        <div className="flex items-center gap-2 pr-7">
          <TypeBadge type={c.type} />
          <div className="min-w-0">
            <p className="truncate text-[12px] font-semibold text-foreground">{c.type === 'CE' || c.type === 'PE' ? `${c.strike} ${c.type}` : contractName(c)}</p>
            <p className="truncate text-[10px] text-muted-foreground">{c.type === 'IDX' ? 'Index' : `${c.type === 'FUT' ? 'Futures' : c.symbol}${c.expiry ? ` · ${fmtExpiry(c.expiry)}` : ''}`}</p>
          </div>
        </div>
        <div className="mt-2 flex items-baseline justify-between gap-2">
          <span className="font-mono text-[13px] font-semibold tabular-nums text-foreground">{inr(c.ltp)}</span>
          <span className={cn('truncate font-mono text-[10px] tabular-nums', tone(c.changePct))}>{abs != null ? `${abs > 0 ? '+' : ''}${abs.toFixed(2)} ` : ''}{pctText(c.changePct)}</span>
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
  const gaining = title === 'Top Gainers';
  return (
    <section className="rounded-2xl border border-border/40 bg-card/45 p-2.5 shadow-sm">
      <div className="mb-2 flex items-center gap-2 px-0.5 pt-0.5">
        <span className={cn('grid h-7 w-7 place-items-center rounded-lg', gaining ? 'bg-gain/10 text-gain' : 'bg-loss/10 text-loss')}>{gaining ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}</span>
        <h2 className="text-[13px] font-semibold text-foreground">{title}</h2>
        <span className="ml-auto text-[9px] uppercase tracking-wider text-muted-foreground">By known change</span>
      </div>
      {items.length ? <div className={cn('grid gap-2', desktop ? 'grid-cols-2' : 'grid-cols-2')}>{items.map(c => <ContractCard key={c.key} c={c} onOpen={onOpen} />)}</div>
        : !loading && <p className="px-1 py-3 text-xs text-muted-foreground">No {gaining ? 'gainers' : 'losers'} with a known previous-close change yet.</p>}
    </section>
  );
}

function SmallItem({ c, onClick }: { c: SavedContract & { live?: boolean }; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="h-[88px] w-[96px] flex-shrink-0 rounded-xl bg-card p-2 text-center transition-transform duration-100 active:scale-95">
      <div className="mx-auto mb-1 flex justify-center"><TypeBadge type={c.type} /></div>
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
  const a = useMemo(() => chainAnalytics(rows), [rows]);
  const popular = useMemo(() => popularContracts(symbol, expiry, rows, board, a.atm), [symbol, expiry, rows, board, a.atm]);
  const gainers = useMemo(() => topMovers(symbol, expiry, rows, board, 'gainers', 4), [symbol, expiry, rows, board]);
  const losers = useMemo(() => topMovers(symbol, expiry, rows, board, 'losers', 4), [symbol, expiry, rows, board]);
  const liveMap = useMemo(() => {
    const m = new Map<string, FnoContractItem>();
    for (const c of [...topMovers(symbol, expiry, rows, board, 'gainers', 999), ...topMovers(symbol, expiry, rows, board, 'losers', 999), ...popular]) m.set(c.key, c);
    if (quote) m.set(contractKey(symbol, 'IDX'), { key: contractKey(symbol, 'IDX'), symbol, type: 'IDX', ltp: quote.spot, changePct: change });
    return m;
  }, [symbol, expiry, rows, board, popular, quote, change]);
  const recent = withLive(useSaved(readRecent), liveMap);
  const watch = withLive(useSaved(readWatch), liveMap);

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

  const results = useMemo(() => {
    const raw = query.trim().toLowerCase();
    if (!raw) return [];
    const wantsFut = /\bfut/.test(raw), wantsOpt = /\b(opt|option|ce|pe|call|put)/.test(raw);
    const text = raw.replace(/\b(futures?|fut|options?|opt|ce|pe|calls?|puts?)\b/g, '').replace(/\d+/g, '').trim();
    return instruments.filter(i => !text || i.symbol.toLowerCase().includes(text.replace(/\s+/g, '')) || i.name.toLowerCase().includes(text)).slice(0, 6)
      .flatMap(i => [
        ...(!wantsFut && !wantsOpt ? [{ id: `${i.symbol}-u`, label: i.symbol, sub: i.name, go: () => openUnderlying(i.symbol) }] : []),
        ...(!wantsOpt ? [{ id: `${i.symbol}-f`, label: `${i.symbol} Futures`, sub: 'Futures contracts', go: () => { pickSymbol(i.symbol); onOpen('futures'); } }] : []),
        ...(!wantsFut ? [{ id: `${i.symbol}-o`, label: `${i.symbol} Options`, sub: 'Option chain', go: () => { pickSymbol(i.symbol); onOpen('chain'); } }] : []),
      ]).slice(0, 12);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, instruments]);

  const searchBar = (
    <div className="relative">
      <div className={cn('flex items-center gap-2.5 glass-surface rounded-2xl px-4 py-3 transition-all', focused && 'border-primary/30 bg-card/60')}>
        <Search className="h-4 w-4 flex-shrink-0 text-muted-foreground/40" />
        <input type="text" aria-label="Search F&O" placeholder="Search NIFTY, BANKNIFTY, options, futures..." value={query}
          onChange={e => setQuery(e.target.value)} onFocus={() => setFocused(true)} onBlur={() => setTimeout(() => setFocused(false), 200)}
          className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/30" />
        {query && <button type="button" aria-label="Clear search" onClick={() => setQuery('')} className="p-0.5"><X className="h-3.5 w-3.5 text-muted-foreground/40" /></button>}
      </div>
      {focused && query && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-[320px] overflow-y-auto rounded-2xl glass-card-strong shadow-2xl">
          {results.length ? results.map(r => (
            <button key={r.id} type="button" onMouseDown={() => { r.go(); setQuery(''); }} className="flex w-full items-center justify-between px-4 py-3 text-left transition-colors hover:bg-muted/20">
              <span className="min-w-0"><span className="block text-[13px] font-semibold text-foreground">{r.label}</span><span className="block truncate text-[10px] text-muted-foreground/60">{r.sub}</span></span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/50" />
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
          <Heading title={`Popular Contracts · ${symbol}`} action={quote && <span className="font-mono text-[11px] tabular-nums text-muted-foreground">{inr(quote.spot)} <span className={tone(change)}>{pctText(change)}</span></span>} />
          {isLoading ? <p className="flex items-center gap-2 px-1 py-4 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading {symbol}…</p>
            : unavailableMessage ? <p className="px-1 text-xs text-warning">{unavailableMessage}</p>
            : popular.length === 0 ? <p className="px-1 text-xs text-muted-foreground">Contract prices aren't available right now.</p>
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
            <div className="flex items-center gap-2.5"><span className="grid h-9 w-9 place-items-center rounded-xl bg-warning/10 text-warning"><Gem className="h-4 w-4" /></span><div><h2 className="text-[13px] font-semibold text-foreground">MCX Commodities</h2><p className="text-[10px] text-muted-foreground">Commodity futures &amp; options</p></div></div>
            <Link to="/mcx" className="flex min-h-9 items-center gap-1 rounded-full px-2 text-[11px] font-semibold text-primary">Open MCX<ChevronRight className="h-3.5 w-3.5" /></Link>
          </div>
          <div className="grid grid-cols-2 gap-1.5 p-2">
            {mcxMarkets.map(m => {
              const price = mcxPrices.get(m.symbol);
              return (
                <button key={m.symbol} type="button" aria-label={`Open ${m.label} MCX`} onClick={() => openUnderlying(m.symbol)} className="flex min-h-[64px] items-center justify-between gap-2 rounded-xl bg-background/40 px-3 py-2 text-left active:scale-[0.98]">
                  <span className="min-w-0">
                    <span className="flex items-center gap-0.5 text-xs font-semibold text-foreground"><span className="truncate">{m.label}</span><ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" /></span>
                    <span className="block truncate text-[9px] text-muted-foreground">{m.symbol}</span>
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
        <p className="px-1 text-[11px] leading-snug text-muted-foreground">Practice with virtual money only. Prices without a live feed are model values. Not SEBI/SEC registered; nothing here is investment advice.</p>
      </div>
    </div>
  );

  const watchPane = (
    <section aria-label="Watched contracts" className="mx-auto w-full max-w-4xl space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2"><h2 className="text-base font-semibold text-foreground">Watchlist</h2><span className="text-xs tabular-nums text-muted-foreground">{watch.length}</span></div>
        <span className="text-[11px] text-muted-foreground">On this device</span>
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

  const body = pane === 'explore' ? explore : pane === 'watchlist' ? watchPane : <div className="mx-auto w-full max-w-4xl"><FnoPositions marketOpen={!!quote?.marketOpen} /></div>;

  if (desktop) return (
    <div className="mx-auto w-full max-w-6xl space-y-4 px-5 py-4">
      <FnoIndexTicker onSelect={openUnderlying} />
      <div className="flex flex-wrap items-center gap-3"><div className="min-w-[280px] flex-1">{searchBar}</div><div className="w-full max-w-md">{segments}</div></div>
      {body}
    </div>
  );
  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-background">
      <div className="sticky top-0 z-30 flex-shrink-0 border-0 border-b border-border/10 glass-card-strong pt-[max(0.5rem,env(safe-area-inset-top))]">
        <div className="px-4 pb-2 pt-1">
          {header}
          <FnoIndexTicker onSelect={openUnderlying} />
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
