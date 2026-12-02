import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Loader2, RefreshCw, ShoppingBasket } from 'lucide-react';
import QuickBasketSheet from '@/components/fno/QuickBasketSheet';
import { addQuickLeg, useFnoBasket } from '@/lib/fno/basket';
import { toast } from 'sonner';
import DesktopLayout from '@/components/DesktopLayout';
import { Button } from '@/components/ui/button';
import { AppSelect } from '@/components/ui/app-select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import AnimatedNumber from '@/components/AnimatedNumber';
import { cn } from '@/lib/utils';
import { useIsMobile } from '@/hooks/use-mobile';
import '@/components/replay/replay.css';
import OptionChainTable from '@/components/fno/OptionChainTable';
import FuturesPanel from '@/components/fno/FuturesPanel';
import FnoPositions from '@/components/fno/FnoPositions';
import FnoOpenOrders from '@/components/fno/FnoOpenOrders';
import OptionStrategyBuilder from '@/components/fno/OptionStrategyBuilder';
import FnoTradeSheet, { type FnoTicket } from '@/components/fno/FnoTradeSheet';
import FnoMobileLayout from '@/components/fno/mobile/FnoMobileLayout';
import FnoTerminalLayout from '@/components/fno/terminal/FnoTerminalLayout';
import { findInstrument, isMonthlyExpiry } from '../../supabase/functions/_shared/options/instruments';
import { fmtExpiry, inr, useFnoAccount, useFnoQuote } from '@/lib/fno/api';
import { useFnoRealtime } from '@/lib/fno/realtime';
import { fnoInstrumentOptions, useFnoRuntimeConfig, useFnoSettings } from '@/lib/fno/config';
import { useFnoLiveChain, useFnoLiveFutures } from '@/lib/fno/liveChain';
import { FnoExplainButton } from '@/components/fno/FnoAiInsight';
import FnoDisabled from '@/components/fno/FnoDisabled';
import ReplayPanel from '@/components/replay/ReplayPanel';

/** One F&O screen: live practice tabs plus Replay (past sessions) as a mode, not a separate silo. */
const TABS = ['chain', 'futures', 'positions', 'orders', 'strategy', 'replay'] as const;
type Tab = typeof TABS[number];
const RANGES = [5, 10, 15] as const;
const IV_LABEL: Record<string, string> = { india_vix: 'IV · India VIX', historical_realized: 'IV · realized vol', fallback: 'IV · fallback' };

function FnoOrdersTab({ marketOpen }: { marketOpen: boolean }) {
  const account = useFnoAccount();
  if (account.isLoading) return <p className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Loader2 className="animate-spin" />Loading orders…</p>;
  if (account.error) return <div className="p-4 text-sm text-loss">{account.error.message} <Button variant="link" onClick={() => account.refetch()}>Retry</Button></div>;
  if (!account.data) return null;
  return <div className="p-3"><FnoOpenOrders orders={account.data.orders ?? []} marketOpen={marketOpen} /></div>;
}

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
  const tab: Tab = (TABS as readonly string[]).includes(params.get('tab') ?? '') ? params.get('tab') as Tab : 'chain';
  const set = (patch: Record<string, string>) => setParams(p => { const n = new URLSearchParams(p); Object.entries(patch).forEach(([k, v]) => n.set(k, v)); return n; }, { replace: true });
  const inst = findInstrument(symbol);
  const replay = tab === 'replay';
  // Replay never polls the live underlying: live snapshots stay out of historical sessions.
  const { data, isLoading, isFetching, refetch } = useFnoQuote(symbol, !replay);
  const quote = data?.status === 'available' ? data.quote : undefined;
  const [expiryChoice, setExpiry] = useState<string>('');
  const expiry = quote?.expiries.includes(expiryChoice) ? expiryChoice : quote?.expiries[0] ?? '';
  const [range, setRange] = useState<number>(10);
  const [ticket, setTicket] = useState<FnoTicket | null>(null);
  const [basketOpen, setBasketOpen] = useState(false);
  const basketCount = useFnoBasket((s) => s.legs.length);

  const liveChain = useFnoLiveChain({ symbol, expiry, quote, range, enabled: !replay });
  const liveFutures = useFnoLiveFutures({ symbol, quote, enabled: !replay });
  // Bump the live chain re-render when runtime config version changes so new specs apply.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const rows = useMemo(() => liveChain.rows, [liveChain.rows, version]);
  const change = quote?.prevClose ? ((quote.spot - quote.prevClose) / quote.prevClose) * 100 : null;

  if (!settings.enabled) return <FnoDisabled />;
  if (!inst) return <DesktopLayout><p className="p-4 text-muted-foreground">No instruments available.</p></DesktopLayout>;

  // Mobile viewport gets the F&O Trading Terminal — unified LIVE + REPLAY shell
  // with a big candle chart up top and an inline order ticket. The older
  // tabbed mobile layout is still available at ?view=tabs for anyone who
  // prefers the chain-first density.
  const wantsTabs = params.get('view') === 'tabs';
  if (isMobile && !wantsTabs) {
    const mode: 'live' | 'replay' = replay ? 'replay' : 'live';
    return (
      <>
        <FnoTerminalLayout
          symbol={symbol}
          onSymbolChange={v => { setExpiry(''); set({ symbol: v }); }}
          instruments={instruments}
          pickerLabel={pickerLabel}
          inst={inst}
          quote={quote}
          isLoading={isLoading}
          isFetching={isFetching}
          onRefresh={() => refetch()}
          change={change}
          mode={mode}
          onModeChange={m => set({ tab: m === 'replay' ? 'replay' : 'chain' })}
          replayChildren={
            <ReplayPanel
              symbol={symbol}
              onSymbolChange={v => set({ symbol: v })}
              initialKind={params.get('kind') === 'options' ? 'options' : 'futures'}
              initialSessionId={params.get('session')}
            />
          }
          expiry={expiry}
          onExpiryChange={setExpiry}
          onOpenPositions={() => set({ tab: 'positions', view: 'tabs' })}
          onOpenOrders={() => set({ tab: 'orders', view: 'tabs' })}
        />
      </>
    );
  }
  if (isMobile && wantsTabs) {
    return (
      <>
        <FnoMobileLayout
          tab={tab}
          onTabChange={v => set({ tab: v })}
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
          range={range}
          onRangeChange={setRange}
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
          onTrade={setTicket}
          tradingKill={settings.tradingKill}
          aiEnabled={settings.aiEnabled}
          showMcxLink={!marketFilter}
          change={change}
        />
        <FnoTradeSheet ticket={ticket} quote={quote} onClose={() => setTicket(null)} />
      </>
    );
  }

  return (
    <DesktopLayout>
      <main className="fno-workspace replay-workspace flex h-[100dvh] min-w-0 flex-col bg-background safe-area-top pb-[calc(var(--app-safe-area-inset-bottom)+88px)] md:pb-0">
        {/* Sticky header: instrument, spot LTP + day change, status badges, refresh. */}
        {!replay && <header className="replay-glass shrink-0 border-b border-border px-3 py-2">
          <div className="flex items-center gap-2">
            <div className="min-w-0 w-32 sm:w-56"><AppSelect compact searchable placeholder={pickerLabel ?? 'F&O instrument'} value={symbol} onChange={v => { setExpiry(''); set({ symbol: v }); }} options={fnoInstrumentOptions(instruments)} /></div>
            {quote && <div className="min-w-0 leading-tight">
              <AnimatedNumber value={quote.spot} cacheKey={`fno-spot-${symbol}`} format={v => inr(v)} className="block truncate font-mono text-sm font-semibold tabular-nums" />
              {change !== null && <span className={cn('font-mono text-[11px] tabular-nums', change > 0 ? 'text-gain' : change < 0 ? 'text-loss' : 'text-muted-foreground')}>{change > 0 ? '+' : ''}{change.toFixed(2)}%</span>}
            </div>}
            {quote && <span className={cn('ml-auto shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium', quote.marketOpen ? 'bg-gain/15 text-gain' : 'bg-warning/15 text-warning')}>{quote.marketOpen ? 'Open' : 'Closed'}</span>}
            {!marketFilter && <Button asChild variant="ghost" size="sm" className="min-h-11 shrink-0 px-2 text-[11px] font-semibold"><Link to="/mcx" aria-label="Open MCX commodities">MCX</Link></Button>}
            <Button variant="ghost" size="icon" className={cn('min-h-11 min-w-11 shrink-0', !quote && 'ml-auto')} aria-label="Refresh" onClick={() => refetch()} disabled={isFetching}><RefreshCw className={cn(isFetching && 'animate-spin')} /></Button>
          </div>
          <div className="mt-1.5 flex gap-1.5 overflow-x-auto scrollbar-thin pb-0.5" role="group" aria-label="Instrument details">
            <span className={cn('pill-chip shrink-0 text-[10px]', liveChain.source === 'live' && 'bg-gain/15 text-gain')}>
              {liveChain.source === 'live' ? `Live · ${liveChain.providerName ?? 'feed'}` : liveChain.source === 'unavailable' ? 'Feed offline' : 'Model prices'}
            </span>
            {quote && <span className="pill-chip shrink-0 text-[10px]">Spot · {quote.asOf > 0 ? new Date(quote.asOf).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }) + ' IST' : 'time unavailable'}</span>}
            <span className="pill-chip shrink-0 text-[10px]">Lot {quote?.lotSize ?? inst.lotSize}</span>
            {expiry && <span className="pill-chip shrink-0 text-[10px]">Exp {fmtExpiry(expiry)}</span>}
            {quote && <span className="pill-chip shrink-0 text-[10px]">{IV_LABEL[quote.ivSource] ?? 'IV'}</span>}
            {settings.tradingKill && <span className="shrink-0 rounded-full bg-warning/15 px-2 py-0.5 text-[10px] text-warning">Orders paused</span>}
            {inst.reviewDue && <span className="shrink-0 rounded-full bg-warning/15 px-2 py-0.5 text-[10px] text-warning">Review due</span>}
          </div>
        </header>}
        <Tabs value={tab} onValueChange={v => set({ tab: v })} className="flex min-h-0 flex-1 flex-col">
          <div className="shrink-0 border-b border-border px-3 py-1.5">
            <TabsList className="grid h-auto w-full grid-cols-6 gap-0 rounded-lg bg-muted/40 p-0.5">
              {([['chain', 'Chain'], ['futures', 'Futures'], ['positions', 'Positions'], ['orders', 'Orders'], ['strategy', 'Strategy'], ['replay', 'Replay']] as const).map(([v, label]) => <TabsTrigger key={v} value={v} className="min-h-11 min-w-0 rounded-md px-0 text-[10px] sm:text-xs data-[state=active]:bg-primary/15 data-[state=active]:text-primary">{label}</TabsTrigger>)}
            </TabsList>
            {(tab === 'chain' || tab === 'strategy') && quote && <div className="mt-1.5 flex gap-1.5 overflow-x-auto scrollbar-thin pb-0.5" role="group" aria-label="Expiry">
              {quote.expiries.map(e => <Button variant="ghost" key={e} type="button" aria-pressed={e === expiry} onClick={() => setExpiry(e)} className={cn('min-h-11 shrink-0 rounded-full border px-3 text-xs', e === expiry ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground')}>{fmtExpiry(e)}{isMonthlyExpiry(inst, e) ? ' · M' : ' · W'}</Button>)}
              {tab === 'chain' && <div className="ml-auto flex shrink-0 gap-1">{RANGES.map(r => <Button variant="ghost" key={r} type="button" aria-pressed={r === range} onClick={() => setRange(r)} className={cn('min-h-11 rounded-full px-2.5 text-xs', r === range ? 'bg-muted text-foreground' : 'text-muted-foreground')}>±{r}</Button>)}</div>}
            </div>}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {!replay && isLoading && <p className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Loader2 className="animate-spin" />Loading {symbol}…</p>}
            {!replay && data?.status === 'unavailable' && <p className="p-4 text-sm text-warning">{data.message} Retrying in {data.retryAfterSeconds}s.</p>}
            {quote && <>
              <TabsContent value="chain" className="mt-0">{settings.aiEnabled && expiry && <div className="px-3 pt-3"><FnoExplainButton label="Explain this chain" payload={{ mode: 'chain', symbol, expiry }} /></div>}<OptionChainTable rows={rows} spot={quote.spot} change={change} iv={quote.iv} source={liveChain.source} sourceMessage={liveChain.message} onPick={(type, strike) => setTicket({ kind: 'option', optionType: type, strike, expiry, side: 'buy' })} onQuickAdd={(type, strike, side, ltp) => {
                const r = addQuickLeg({ symbol, expiry, kind: 'option', optionType: type, strike, side, snapPrice: ltp });
                if (!r.ok) toast.error(r.reason ?? 'Could not add to basket');
                else toast.success(`${side === 'buy' ? 'Buy' : 'Sell'} ${strike} ${type} added`);
              }} /></TabsContent>
              <TabsContent value="futures" className="mt-0"><FuturesPanel quote={quote} board={liveFutures.board} source={liveFutures.source} sourceMessage={liveFutures.message} onTrade={setTicket} /></TabsContent>
              <TabsContent value="strategy" className="mt-0">{expiry && <OptionStrategyBuilder key={`${symbol}-${expiry}`} quote={quote} expiry={expiry} />}</TabsContent>
            </>}
            <TabsContent value="positions" className="mt-0"><FnoPositions marketOpen={!!quote?.marketOpen} /></TabsContent>
            <TabsContent value="orders" className="mt-0"><FnoOrdersTab marketOpen={!!quote?.marketOpen} /></TabsContent>
            <TabsContent value="replay" className="mt-0">{replay && <ReplayPanel symbol={symbol} onSymbolChange={v => set({ symbol: v })} initialKind={params.get('kind') === 'options' ? 'options' : 'futures'} initialSessionId={params.get('session')} />}</TabsContent>
            {!replay && <footer className="space-y-1 px-3 py-3 text-[11px] leading-snug text-muted-foreground">
              {liveChain.source === 'live'
                ? <p>Live option chain via {liveChain.providerName ?? 'provider'}. Greeks are Black-Scholes using the live IV. Fills remain at the server's model price.</p>
                : <p>Premiums are Black-Scholes model prices, not exchange quotes. Index volatility uses India VIX; stock volatility uses completed historical closes. {liveChain.source === 'unavailable' && liveChain.message ? liveChain.message : 'Underlying prices may be delayed.'}</p>}
              <p>Practice with virtual money only. Not SEBI/SEC registered; nothing here is investment advice.</p>
            </footer>}
          </div>
        </Tabs>
        <FnoTradeSheet ticket={ticket} quote={quote} onClose={() => setTicket(null)} />
        {/* Floating basket FAB — appears once legs are staged. ZeroStake has
            it in the header; we float it so it stays visible across tabs. */}
        {basketCount > 0 && (
          <button
            type="button"
            onClick={() => setBasketOpen(true)}
            aria-label={`Open basket (${basketCount} legs)`}
            className="fixed bottom-20 right-4 z-40 grid h-14 w-14 place-items-center rounded-full bg-gain text-white shadow-lg shadow-gain/40 active:scale-95"
            style={{ bottom: 'calc(var(--app-safe-area-inset-bottom, 0px) + 80px)' }}
          >
            <ShoppingBasket className="h-6 w-6" />
            <span className="absolute -top-1 -right-1 grid h-5 min-w-[1.25rem] place-items-center rounded-full bg-background px-1 text-[10px] font-bold text-foreground">
              {basketCount}
            </span>
          </button>
        )}
        <QuickBasketSheet open={basketOpen} onOpenChange={setBasketOpen} />
      </main>
    </DesktopLayout>
  );
}
