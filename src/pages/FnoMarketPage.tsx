import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Loader2, RefreshCw, ShoppingBasket } from 'lucide-react';
import QuickBasketSheet from '@/components/fno/QuickBasketSheet';
import { addQuickLeg, useFnoBasket } from '@/lib/fno/basket';
import { basketLegLimit } from '@/lib/fno/basketPolicy';
import { useSubscription } from '@/hooks/useSubscription';
import { toast } from 'sonner';
import DesktopLayout from '@/components/DesktopLayout';
import { Button } from '@/components/ui/button';
import { AppSelect } from '@/components/ui/app-select';
import AnimatedNumber from '@/components/AnimatedNumber';
import { cn } from '@/lib/utils';
import { useIsMobile } from '@/hooks/use-mobile';
import '@/components/replay/replay.css';
import OptionChainTable from '@/components/fno/OptionChainTable';
import FnoChainScreen from '@/components/fno/chain/FnoChainScreen';
import FuturesPanel from '@/components/fno/FuturesPanel';
import FnoPositions from '@/components/fno/FnoPositions';
import FnoOrders from '@/components/fno/FnoOrders';
import OptionStrategyBuilder from '@/components/fno/OptionStrategyBuilder';
import FnoTradeSheet, { type FnoTicket } from '@/components/fno/FnoTradeSheet';
import FnoContractSheet from '@/components/fno/FnoContractSheet';
import FnoMobileLayout from '@/components/fno/mobile/FnoMobileLayout';
import FnoTerminalLayout from '@/components/fno/terminal/FnoTerminalLayout';
import FnoExplore from '@/components/fno/explore/FnoExplore';
import HomeHeaderBar from '@/components/home/HomeHeaderBar';
import { FNO_SECTIONS, isFnoSection, type FnoSection } from '@/components/fno/shell/sections';
import { FnoStatus } from '@/components/fno/shell/FnoUi';
import { contractKey, liveContract, recordRecent, type FnoContractItem } from '@/lib/fno/explore';
import { findInstrument, isMonthlyExpiry } from '../../supabase/functions/_shared/options/instruments';
import { fmtExpiry, inr, useFnoAccount, useFnoQuote, useGttOrders } from '@/lib/fno/api';
import { Settings2 } from 'lucide-react';
import FnoChainSettingsSheet from '@/components/fno/terminal/FnoChainSettingsSheet';
import { useChainPrefs } from '@/lib/fno/chainPrefs';
import { useFnoRealtime } from '@/lib/fno/realtime';
import { fnoInstrumentOptions, useFnoRuntimeConfig, useFnoSettings } from '@/lib/fno/config';
import { useFnoLiveChain, useFnoLiveFutures } from '@/lib/fno/liveChain';
import { useContractPrices, type InstrumentContract } from '@/lib/fno/contractPrices';
import { saveExpiries, savedNearExpiry } from '@/lib/fno/nearExpiry';
import { FnoExplainButton } from '@/components/fno/FnoAiInsight';
import FnoDisabled from '@/components/fno/FnoDisabled';
import ReplayPanel from '@/components/replay/ReplayPanel';

/** F&O hub: an overview landing plus one dedicated screen per workflow, addressed by ?tab= (old deep links keep working). */
const IV_LABEL: Record<string, string> = { india_vix: 'IV · India VIX', historical_realized: 'IV · realized vol', fallback: 'IV · estimate' };

interface FnoMarketPageProps {
  /** Restrict the instrument picker to one kind (e.g. 'commodity' for /mcx). */
  marketFilter?: 'index' | 'stock' | 'commodity';
  /** Fallback symbol when the URL carries none and the filtered list isn't empty. */
  defaultSymbol?: string;
  /** Overrides the "F&O instrument" placeholder in the symbol picker. */
  pickerLabel?: string;
}

export default function FnoMarketPage({ marketFilter, defaultSymbol, pickerLabel }: FnoMarketPageProps = {}) {
  const [params, setParams] = useSearchParams();
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  useFnoRealtime();
  const { instruments: allInstruments, version } = useFnoRuntimeConfig();
  const instruments = useMemo(
    () => marketFilter ? allInstruments.filter(i => i.kind === marketFilter) : allInstruments,
    [allInstruments, marketFilter],
  );
  const settings = useFnoSettings();
  const symbol = instruments.find(i => i.symbol === params.get('symbol'))?.symbol
    ?? instruments.find(i => i.symbol === defaultSymbol)?.symbol
    ?? instruments[0]?.symbol
    ?? (marketFilter === 'commodity' ? 'GOLD' : 'NIFTY');
  const rawTab = params.get('tab');
  const section: FnoSection = isFnoSection(rawTab) ? rawTab : 'overview';
  // Desktop has no separate Trade screen: the chain is its trading surface.
  // Desktop now has a proper trade terminal (chart-dominant with a right-rail
  // ticket); `trade` and `replay` keep their meaning there. The chain stays
  // reachable from the section rail.
  const tab = section;
  const open = (s: FnoSection) => setParams(p => { const n = new URLSearchParams(p); n.delete('view'); if (s === 'overview') n.delete('tab'); else n.set('tab', s); return n; });
  const set = (patch: Record<string, string>) => setParams(p => { const n = new URLSearchParams(p); Object.entries(patch).forEach(([k, v]) => n.set(k, v)); return n; }, { replace: true });
  const inst = findInstrument(symbol);
  const replay = tab === 'replay';
  // Replay never polls the live underlying: live snapshots stay out of historical sessions.
  // The terminal and strategy builder stay on the practice engine's own quote: it fills their orders.
  const { data, isLoading, isFetching, refetch } = useFnoQuote(symbol, !replay, { preferExchange: tab === 'overview' || tab === 'chain' || tab === 'futures' });
  const quote = data?.status === 'available' ? data.quote : undefined;
  const [expiryChoice, setExpiry] = useState<string>(() => params.get('expiry') ?? '');
  const expiry = quote?.expiries.includes(expiryChoice) ? expiryChoice : quote?.expiries[0] ?? '';
  // Until the quote names the expiries, the chain is asked for with the nearest one of last time.
  const nearExpiry = useMemo(() => savedNearExpiry(symbol), [symbol]);
  useEffect(() => { if (quote?.symbol === symbol) saveExpiries(symbol, quote.expiries); }, [quote, symbol]);
  const [{ strikes: range }] = useChainPrefs();
  const [ticket, setTicket] = useState<FnoTicket | null>(null);
  const [quickContract, setQuickContract] = useState<FnoContractItem | null>(null);
  const [pendingQuickTrade, setPendingQuickTrade] = useState<{ symbol: string; ticket: FnoTicket } | null>(null);
  const [basketOpen, setBasketOpen] = useState(false);
  const [basketMode, setBasketMode] = useState(false);
  const basketCount = useFnoBasket((s) => s.legs.length);
  const maxLegs = basketLegLimit(useSubscription().plan);

  const liveChain = useFnoLiveChain({ symbol, expiry: expiry || nearExpiry, quote, range, enabled: !replay });
  const liveFutures = useFnoLiveFutures({ symbol, quote, enabled: !replay });
  // Bump the live chain re-render when runtime config version changes so new specs apply.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const rows = useMemo(() => liveChain.rows, [liveChain.rows, version]);
  const prevClose = quote?.prevClose ?? null;
  const change = quote && prevClose ? ((quote.spot - prevClose) / prevClose) * 100 : null;
  // The loaded chain covers one expiry of one instrument. Every other contract (from the search, a list
  // or the recent ones) is priced on its own: a row of another expiry would show the wrong price.
  const inChain = !!quickContract && quickContract.symbol === symbol && (quickContract.type === 'FUT' || quickContract.expiry === expiry);
  const fromChain = quickContract && inChain && quickContract.type !== 'IDX' ? liveContract(quickContract, expiry, rows, liveFutures.board) : null;
  const alone: InstrumentContract | null = !quickContract?.expiry || quickContract.type === 'IDX' || fromChain ? null
    : quickContract.type === 'FUT' ? { instrument: quickContract.symbol, kind: 'future', expiry: quickContract.expiry }
    : quickContract.strike ? { instrument: quickContract.symbol, kind: 'option', strike: quickContract.strike, optionType: quickContract.type, expiry: quickContract.expiry } : null;
  const priceOf = useContractPrices(alone ? [alone] : []);
  const ownPrice = alone ? priceOf(alone) : undefined;
  const indexPrice = quickContract?.type === 'IDX' && quote?.symbol === quickContract.symbol ? { ltp: quote.spot, changePct: change } : null;
  const hydratedQuick = !quickContract ? null
    : fromChain ?? (ownPrice ? { ...quickContract, ltp: ownPrice.ltp, changePct: ownPrice.changePercent } : indexPrice ? { ...quickContract, ...indexPrice } : quickContract);

  // A watchlist action can target another underlying. Wait for that symbol's
  // authoritative quote before mounting the existing server-priced order ticket.
  useEffect(() => {
    if (!pendingQuickTrade) return;
    if (data?.status === 'unavailable' && symbol === pendingQuickTrade.symbol) {
      setPendingQuickTrade(null);
      toast.error(data.message);
      return;
    }
    if (!quote || quote.symbol !== pendingQuickTrade.symbol) return;
    const validExpiry = quote.expiries.includes(pendingQuickTrade.ticket.expiry) || quote.futuresExpiries.includes(pendingQuickTrade.ticket.expiry);
    if (!validExpiry) {
      setPendingQuickTrade(null);
      toast.error('This saved contract expiry is no longer available. Refresh the contract list and try again.');
      return;
    }
    setTicket(pendingQuickTrade.ticket);
    setPendingQuickTrade(null);
  }, [pendingQuickTrade, quote, data, symbol]);

  const inspect = (contract: FnoContractItem) => {
    recordRecent(contract);
    setQuickContract(contract);
  };
  const inspectOption = (type: 'CE' | 'PE', strike: number) => {
    const seed: FnoContractItem = { key: contractKey(symbol, type, expiry, strike), symbol, type, strike, expiry, ltp: 0, changePct: null };
    const contract = liveContract(seed, expiry, rows, liveFutures.board);
    // A strike with no trade yet still opens, so its depth can be checked and an order placed.
    if (contract) inspect(contract); else setQuickContract(seed);
  };
  // /mcx only knows commodities; every other contract belongs to /fno.
  const outside = (s: string) => !!marketFilter && findInstrument(s)?.kind !== marketFilter;
  const quickTrade = (quickTicket: FnoTicket) => {
    if (!quickContract) return;
    const targetSymbol = quickContract.symbol;
    if (outside(targetSymbol)) { quickNavigate('trade'); return; }
    if (targetSymbol !== symbol) pickSymbol(targetSymbol);
    setExpiry(quickTicket.expiry);
    setPendingQuickTrade({ symbol: targetSymbol, ticket: quickTicket });
  };
  const quickNavigate = (destination: 'chain' | 'trade') => {
    if (!quickContract) return;
    const target = quickContract;
    if (outside(target.symbol)) {
      const next = new URLSearchParams({ symbol: target.symbol, tab: destination, kind: target.type === 'FUT' ? 'futures' : 'options' });
      if (target.expiry) next.set('expiry', target.expiry);
      if (target.strike != null && (target.type === 'CE' || target.type === 'PE')) { next.set('strike', String(target.strike)); next.set('side', target.type); }
      navigate(`/fno?${next}`);
      return;
    }
    if (target.symbol !== symbol) pickSymbol(target.symbol);
    if (target.expiry) setExpiry(target.expiry);
    setParams(current => {
      const next = new URLSearchParams(current);
      next.set('symbol', target.symbol);
      next.set('tab', destination);
      next.set('kind', target.type === 'FUT' ? 'futures' : 'options');
      // Chart the contract that was tapped, not the at-the-money one. MCX is left out: the terminal
      // still prices those strikes on another scale.
      const tapped = destination === 'trade' && (target.type === 'CE' || target.type === 'PE') && target.strike != null && findInstrument(target.symbol)?.exchange !== 'MCX';
      if (tapped) { next.set('strike', String(target.strike)); next.set('side', target.type); }
      else { next.delete('strike'); next.delete('side'); }
      next.delete('view');
      return next;
    });
  };

  const contractSheet = (
    <FnoContractSheet
      contract={hydratedQuick}
      source={fromChain ? (quickContract?.type === 'FUT' ? liveFutures.source : liveChain.source) : ownPrice || indexPrice ? 'live' : undefined}
      sourceMessage={fromChain ? (quickContract?.type === 'FUT' ? liveFutures.message : liveChain.message) : undefined}
      onClose={() => setQuickContract(null)}
      onTrade={quickTrade}
      onOpenChain={tab === 'chain' ? undefined : () => quickNavigate('chain')}
      onViewChart={() => quickNavigate('trade')}
    />
  );

  if (!settings.enabled) return <FnoDisabled />;
  if (!inst) return <DesktopLayout><p className="p-4 text-muted-foreground">No instruments available.</p></DesktopLayout>;

  const back = () => (params.get('from') === 'tools' ? navigate('/tools') : open('overview'));
  // Replay is opened from Stocks, Tools and F&O, so it goes back to where it came from.
  const leaveReplay = () => { if (window.history.state?.idx > 0) navigate(-1); else back(); };
  // Mobile: overview hub by default; Trade/Replay open the chart terminal; other tools are dedicated screens.
  const pickSymbol = (v: string) => { setExpiry(''); set({ symbol: v }); };
  const exploreProps = {
    inst, instruments, onSymbolChange: pickSymbol, quote, isLoading, change, expiry, onExpiryChange: setExpiry,
    liveChain: { ...liveChain, rows }, liveFutures, onOpen: open, onInspect: inspect, onTrade: setTicket,
  };
  // Mobile Explore mirrors Stocks Explore: shared app header, index ticker, search, segments. Tools live in the Tools tab.
  if (isMobile && tab === 'overview') {
    return (
      <>
        <FnoExplore layout="mobile" {...exploreProps} unavailableMessage={data?.status === 'unavailable' ? data.message : undefined} header={<HomeHeaderBar />} />
        <FnoTradeSheet ticket={ticket} quote={quote} onClose={() => setTicket(null)} />
        {contractSheet}
      </>
    );
  }
  if (tab === 'overview') {
    return (
      <DesktopLayout>
        <main className="flex h-[100dvh] min-w-0 flex-col overflow-y-auto overscroll-contain bg-background">
          <FnoExplore layout="desktop" {...exploreProps} unavailableMessage={data?.status === 'unavailable' ? `${data.message} Retrying in ${data.retryAfterSeconds}s.` : undefined} />
        </main>
        <FnoTradeSheet ticket={ticket} quote={quote} onClose={() => setTicket(null)} />
        {contractSheet}
      </DesktopLayout>
    );
  }
  const wantsTabs = params.get('view') === 'tabs' || ['chain', 'futures', 'positions', 'orders', 'strategy'].includes(tab);
  if (!wantsTabs && (tab === 'trade' || tab === 'replay')) {
    const mode: 'live' | 'replay' = replay ? 'replay' : 'live';
    // Cross-market pick: searching lists every instrument (indices,
    // stocks, commodities). If the user is on /mcx and picks NIFTY,
    // staying on /mcx would silently filter NIFTY out and snap back to
    // GOLD. Route to /fno (unfiltered) in that case, and to /mcx when
    // they pick a commodity from an index-filtered view.
    const pickSymbol = (v: string) => {
      const target = allInstruments.find(i => i.symbol === v);
      setExpiry('');
      if (target && marketFilter && target.kind !== marketFilter) {
        const dest = target.kind === 'commodity' ? '/mcx' : '/fno';
        navigate(`${dest}?symbol=${encodeURIComponent(v)}`);
        return;
      }
      if (target && !marketFilter && target.kind === 'commodity') {
        navigate(`/mcx?symbol=${encodeURIComponent(v)}`);
        return;
      }
      // The strike in the address belongs to the contract that was open before.
      setParams(current => { const next = new URLSearchParams(current); next.set('symbol', v); for (const key of ['strike', 'side', 'expiry']) next.delete(key); return next; }, { replace: true });
    };
    const terminal = (
      <FnoTerminalLayout
          symbol={symbol}
          onSymbolChange={pickSymbol}
          instruments={instruments}
          pickerLabel={pickerLabel}
          inst={inst}
          quote={quote}
          isLoading={isLoading}
          isFetching={isFetching}
          onRefresh={() => refetch()}
          change={change}
          mode={mode}
          onModeChange={m => set({ tab: m === 'replay' ? 'replay' : 'trade' })}
          replayChildren={
            <ReplayPanel
              symbol={symbol}
              onSymbolChange={v => set({ symbol: v })}
              initialKind={params.get('kind') === 'options' ? 'options' : 'futures'}
              initialSessionId={params.get('session')}
              onBack={leaveReplay}
            />
          }
          expiry={expiry}
          onExpiryChange={setExpiry}
          onOpenPositions={() => open('positions')}
          onOpenOrders={() => open('orders')}
          initialKind={params.get('kind') === 'options' ? 'options' : 'futures'}
          initialStrike={(() => { const s = Number(params.get('strike')); return Number.isFinite(s) && s > 0 ? s : null; })()}
          initialSide={params.get('side') === 'PE' ? 'PE' : 'CE'}
          searchInstruments={allInstruments}
          onInspect={inspect}
        />
    );
    // Mobile renders bare; desktop wraps in DesktopLayout so the sidebar/
    // nav chrome still appears around it.
    const screen = <>{terminal}<FnoTradeSheet ticket={ticket} quote={quote} onClose={() => setTicket(null)} />{contractSheet}</>;
    return isMobile ? screen : <DesktopLayout>{screen}</DesktopLayout>;
  }
  if (isMobile && tab === 'chain') {
    return (
      <>
        <FnoChainScreen
          symbol={symbol}
          inst={inst}
          instruments={instruments}
          onSymbolChange={pickSymbol}
          onBack={back}
          quote={quote}
          prevClose={prevClose}
          isLoading={isLoading}
          unavailableMessage={data?.status === 'unavailable' ? data.message : undefined}
          onRetry={() => refetch()}
          expiry={expiry}
          onExpiryChange={setExpiry}
          liveChain={liveChain}
          onPick={inspectOption}
          onInspect={inspect}
          tradingKill={settings.tradingKill}
          aiEnabled={settings.aiEnabled}
        />
        <FnoTradeSheet ticket={ticket} quote={quote} onClose={() => setTicket(null)} />
        {contractSheet}
      </>
    );
  }
  if (isMobile && wantsTabs) {
    return (
      <>
        <FnoMobileLayout
          tab={tab as 'futures' | 'positions' | 'orders' | 'strategy' | 'replay'}
          onTabChange={v => set({ tab: v })}
          onBack={back}
          symbol={symbol}
          onSymbolChange={v => { setExpiry(''); set({ symbol: v }); }}
          instruments={instruments}
          pickerLabel={pickerLabel}
          inst={inst}
          quote={quote}
          isLoading={isLoading}
          isFetching={isFetching}
          onRefresh={() => refetch()}
          expiry={expiry}
          onExpiryChange={setExpiry}
          liveChain={{ ...liveChain, rows }}
          liveFutures={liveFutures}
          replayChildren={replay ? (
            <ReplayPanel
              symbol={symbol}
              onSymbolChange={v => set({ symbol: v })}
              initialKind={params.get('kind') === 'options' ? 'options' : 'futures'}
              initialSessionId={params.get('session')}
            />
          ) : null}
          onInspect={inspect}
          onTrade={setTicket}
          tradingKill={settings.tradingKill}
          showMcxLink={!marketFilter}
          change={change}
        />
        <FnoTradeSheet ticket={ticket} quote={quote} onClose={() => setTicket(null)} />
        {contractSheet}
      </>
    );
  }

  const sectionMeta = FNO_SECTIONS.find(x => x.id === tab);
  const showExpiries = (tab === 'chain' || tab === 'strategy') && quote;
  const quickAdd = (type: 'CE' | 'PE', strike: number, side: 'buy' | 'sell', ltp: number) => {
    const r = addQuickLeg({ symbol, expiry, kind: 'option', optionType: type, strike, side, snapPrice: ltp }, maxLegs);
    if (!r.ok) toast.error(r.reason ?? 'Could not add to basket');
  };

  return (
    <DesktopLayout>
      <main className="fno-workspace replay-workspace flex h-[100dvh] min-w-0 flex-col bg-background safe-area-top pb-[calc(var(--app-safe-area-inset-bottom)+88px)] md:pb-0">
        {/* Global F&O bar: instrument, underlying price, market state. Shared by every section. */}
        <header className="shrink-0 border-b border-border/60 px-5 py-3">
          <div className="flex items-center gap-4">
            <h1 className="text-lg font-bold tracking-tight">F&amp;O</h1>
            <div className="w-56"><AppSelect compact searchable placeholder={pickerLabel ?? 'F&O instrument'} value={symbol} onChange={v => { setExpiry(''); set({ symbol: v }); }} options={fnoInstrumentOptions(instruments)} /></div>
            {quote && !replay && <div className="flex items-baseline gap-2">
              <AnimatedNumber value={quote.spot} cacheKey={`fno-spot-${symbol}`} format={v => inr(v)} className="font-mono text-base font-semibold tabular-nums" />
              {change !== null && <span className={cn('font-mono text-xs tabular-nums', change > 0 ? 'text-gain' : change < 0 ? 'text-loss' : 'text-muted-foreground')}>{change > 0 ? '+' : ''}{change.toFixed(2)}%</span>}
            </div>}
            <div className="ml-auto flex items-center gap-2">
              {!replay && <FnoStatus tone={liveChain.source === 'live' ? 'gain' : liveChain.loading ? 'muted' : 'warning'}>{liveChain.source === 'live' ? 'Live' : liveChain.loading ? 'Loading prices' : 'No live prices'}</FnoStatus>}
              {quote && !replay && <FnoStatus tone={quote.marketOpen ? 'gain' : 'warning'}>{quote.marketOpen ? 'Market open' : 'Market closed'}</FnoStatus>}
              {quote && !replay && <span className="text-[11px] text-muted-foreground">{IV_LABEL[quote.ivSource] ?? 'IV'} · {quote.asOf > 0 ? new Date(quote.asOf).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }) + ' IST' : 'time unavailable'}</span>}
              {settings.tradingKill && <FnoStatus tone="warning">Orders paused</FnoStatus>}
              {inst.reviewDue && <FnoStatus tone="warning">Review due</FnoStatus>}
              {!marketFilter && <Button asChild variant="ghost" size="sm" className="min-h-10 px-3 text-xs font-semibold"><Link to="/mcx" aria-label="Open MCX commodities">MCX</Link></Button>}
              <Button variant="ghost" size="icon" className="min-h-10 min-w-10" aria-label="Refresh" onClick={() => refetch()} disabled={isFetching || replay}><RefreshCw className={cn(isFetching && 'animate-spin')} /></Button>
            </div>
          </div>
        </header>
        <div className="flex min-h-0 flex-1">
          {/* Section rail: one destination per workflow instead of six crammed tabs. */}
          <nav aria-label="F&O sections" className="w-56 shrink-0 space-y-0.5 border-r border-border/60 p-3">
            <Link to="/fno" className="mb-2 flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-semibold text-muted-foreground hover:bg-muted/40 hover:text-foreground"><ArrowLeft className="h-4 w-4" />F&amp;O Explore</Link>
            {FNO_SECTIONS.filter(x => !x.mobileOnly && x.id !== 'overview').map(x => {
              const active = x.id === tab;
              return <button key={x.id} type="button" aria-current={active ? 'page' : undefined} onClick={() => open(x.id)} className={cn('flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm transition-colors', active ? 'bg-primary/10 font-semibold text-primary' : 'text-muted-foreground hover:bg-muted/40 hover:text-foreground')}>
                <x.icon className="h-4 w-4 shrink-0" />{x.label}
              </button>;
            })}
            <p className="px-3 pt-4 text-[11px] leading-snug text-muted-foreground">Practice with virtual money only. Not SEBI/SEC registered; nothing here is investment advice.</p>
          </nav>
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain">
            {tab !== 'replay' && <div className="mx-auto w-full max-w-7xl px-5 py-4">
              <div className="mb-3 flex flex-wrap items-center gap-3">
                <div className="mr-auto"><h2 className="text-base font-semibold">{sectionMeta?.label}</h2><p className="text-xs text-muted-foreground">{sectionMeta?.hint}{quote ? ` · Lot ${quote.lotSize ?? inst.lotSize}` : ''}</p></div>
                {tab === 'chain' && settings.aiEnabled && expiry && <FnoExplainButton label="Explain this chain" payload={{ mode: 'chain', symbol, expiry }} />}
                {tab === 'chain' && <button type="button" onClick={() => setBasketMode(v => !v)} aria-pressed={basketMode} className={cn('flex min-h-10 items-center gap-2 rounded-full border px-3.5 text-xs font-medium', basketMode ? 'border-gain/60 bg-gain/10 text-gain' : 'border-border/60 text-muted-foreground hover:text-foreground')}><ShoppingBasket className="h-4 w-4" />Basket</button>}
                {tab === 'chain' && <ChainSettingsGear />}
              </div>
              {showExpiries && <div className="mb-3 flex items-center gap-3">
                <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto scrollbar-thin pb-0.5" role="group" aria-label="Expiry">
                  {quote.expiries.map(e => <button key={e} type="button" aria-pressed={e === expiry} onClick={() => setExpiry(e)} className={cn('min-h-10 shrink-0 rounded-full border px-3.5 text-xs font-medium transition-colors', e === expiry ? 'border-primary/60 bg-primary/10 text-primary' : 'border-border/60 text-muted-foreground hover:text-foreground')}>{fmtExpiry(e)}<span className="ml-1 opacity-60">{isMonthlyExpiry(inst, e) ? 'M' : 'W'}</span></button>)}
                </div>
              </div>}
              {isLoading && <p className="flex items-center gap-2 py-4 text-sm text-muted-foreground"><Loader2 className="animate-spin" />Loading {symbol}…</p>}
              {data?.status === 'unavailable' && (tab === 'chain' || tab === 'futures' || tab === 'strategy') && <p className="py-4 text-sm text-warning">{data.message} Retrying in {data.retryAfterSeconds}s.</p>}
              <div className="overflow-clip rounded-2xl border border-border/60 bg-card">
                {quote && tab === 'chain' && <OptionChainTable rows={rows} analytics={liveChain.analytics} spot={liveChain.spot ?? quote.spot} change={change} changePoints={prevClose ? (liveChain.spot ?? quote.spot) - prevClose : null} iv={quote.iv} source={liveChain.source} sourceMessage={liveChain.message} loading={liveChain.loading} oiMultiplier={inst.exchange === 'MCX' ? 1 : quote.lotSizesByExpiry?.[expiry] ?? quote.lotSize} basket={basketMode} onPick={inspectOption} onQuickAdd={quickAdd} />}
                {quote && tab === 'futures' && <FuturesPanel quote={quote} board={liveFutures.board} source={liveFutures.source} sourceMessage={liveFutures.message} onInspect={inspect} onTrade={setTicket} />}
                {quote && tab === 'strategy' && expiry && <OptionStrategyBuilder key={`${symbol}-${expiry}`} quote={quote} expiry={expiry} />}
                {tab === 'positions' && <div className="p-4"><FnoPositions /></div>}
                {tab === 'orders' && <div className="p-4"><FnoOrders /></div>}
              </div>
              {(tab === 'chain' || tab === 'futures') && <p className="mt-3 text-[11px] leading-snug text-muted-foreground">
                {liveChain.source === 'live'
                  ? 'Last traded prices from the exchange. Practice orders fill at these prices. Greeks are calculated from them.'
                  : liveChain.loading ? 'Loading exchange prices.' : liveChain.message}
              </p>}
            </div>}
            {replay && <ReplayPanel symbol={symbol} onSymbolChange={v => set({ symbol: v })} initialKind={params.get('kind') === 'options' ? 'options' : 'futures'} initialSessionId={params.get('session')} />}
          </div>
        </div>
        <FnoTradeSheet ticket={ticket} quote={quote} onClose={() => setTicket(null)} />
        {contractSheet}
        {basketCount > 0 && (
          <button
            type="button"
            onClick={() => setBasketOpen(true)}
            aria-label={`Open basket (${basketCount} legs)`}
            className="fixed bottom-6 right-6 z-40 grid h-14 w-14 place-items-center rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/30 active:scale-95"
          >
            <ShoppingBasket className="h-6 w-6" />
            <span className="absolute -top-1 -right-1 grid h-5 min-w-[1.25rem] place-items-center rounded-full bg-background px-1 text-[10px] font-bold text-foreground">{basketCount}</span>
          </button>
        )}
        <QuickBasketSheet open={basketOpen} onOpenChange={setBasketOpen} />
      </main>
    </DesktopLayout>
  );
}

// ───────────────────── Chain settings gear (⚙️) ───────────────────────────
// ZeroStake-parity entry point for the chain settings sheet (Layout + Columns).
// Rendered on the Option Chain tool page next to the Explain button. Hosts
// the sheet locally so the page doesn't have to carry extra state.
function ChainSettingsGear() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Chain settings"
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border/50 bg-card/40 text-muted-foreground transition-colors hover:text-foreground"
      >
        <Settings2 className="h-4 w-4" />
      </button>
      <FnoChainSettingsSheet open={open} onOpenChange={setOpen} />
    </>
  );
}
