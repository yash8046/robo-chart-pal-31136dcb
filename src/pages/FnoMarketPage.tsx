import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Loader2, RefreshCw } from 'lucide-react';
import DesktopLayout from '@/components/DesktopLayout';
import { Button } from '@/components/ui/button';
import { AppSelect } from '@/components/ui/app-select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import '@/components/replay/replay.css';
import OptionChainTable from '@/components/fno/OptionChainTable';
import FuturesPanel from '@/components/fno/FuturesPanel';
import FnoPositions from '@/components/fno/FnoPositions';
import OptionStrategyBuilder from '@/components/fno/OptionStrategyBuilder';
import FnoTradeSheet, { type FnoTicket } from '@/components/fno/FnoTradeSheet';
import { findInstrument, isMonthlyExpiry } from '../../supabase/functions/_shared/options/instruments';
import { analyticalProvider } from '../../supabase/functions/_shared/options/chain';
import { fmtExpiry, marketInputs, useFnoQuote } from '@/lib/fno/api';
import { fnoInstrumentOptions, useFnoRuntimeConfig, useFnoSettings } from '@/lib/fno/config';
import { FnoExplainButton } from '@/components/fno/FnoAiInsight';
import FnoDisabled from '@/components/fno/FnoDisabled';
import ReplayPanel from '@/components/replay/ReplayPanel';

/** One F&O screen: live practice tabs plus Replay (past sessions) as a mode, not a separate silo. */
const TABS = ['chain', 'futures', 'positions', 'strategy', 'replay'] as const;
type Tab = typeof TABS[number];
const RANGES = [5, 10, 15] as const;

export default function FnoMarketPage() {
  const [params, setParams] = useSearchParams();
  const { instruments, version } = useFnoRuntimeConfig();
  const settings = useFnoSettings();
  const symbol = instruments.find(i => i.symbol === params.get('symbol'))?.symbol ?? instruments[0]?.symbol ?? 'NIFTY';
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

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const rows = useMemo(() => quote && expiry && inst ? analyticalProvider.computeChain(inst, expiry, marketInputs(quote, quote.asOf), range) : [], [quote, expiry, inst, range, version]);
  const change = quote?.prevClose ? ((quote.spot - quote.prevClose) / quote.prevClose) * 100 : null;

  if (!settings.enabled) return <FnoDisabled />;
  if (!inst) return <DesktopLayout><p className="p-4 text-muted-foreground">No instruments available.</p></DesktopLayout>;

  return (
    <DesktopLayout>
      <main className="replay-workspace flex h-[100dvh] min-w-0 flex-col bg-background safe-area-top pb-[calc(var(--app-safe-area-inset-bottom)+88px)] md:pb-0">
        {!replay && <header className="replay-glass shrink-0 border-b border-border px-3 py-2">
          <div className="flex items-center gap-2">
            <div className="w-40 shrink-0 sm:w-56"><AppSelect compact searchable placeholder="F&O instrument" value={symbol} onChange={v => { setExpiry(''); set({ symbol: v }); }} options={fnoInstrumentOptions(instruments)} /></div>
            <div className="ml-auto text-right">
              <p className="font-mono text-base font-semibold tabular-nums">{quote ? quote.spot.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'}</p>
              {change !== null && <p className={cn('font-mono text-xs', change >= 0 ? 'text-gain' : 'text-loss')}>{change >= 0 ? '+' : ''}{change.toFixed(2)}%</p>}
            </div>
            <Button variant="ghost" size="icon" className="min-h-11 min-w-11" aria-label="Refresh" onClick={() => refetch()} disabled={isFetching}><RefreshCw className={cn(isFetching && 'animate-spin')} /></Button>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
            <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">Lot {quote?.lotSizesByExpiry?.[expiry] ?? inst.lotSize}</span>
            {inst.reviewDue && <span className="text-warning">Due for review</span>}
            {expiry && <span className="rounded-full bg-primary/15 px-2 py-0.5 text-primary">Expiry {fmtExpiry(expiry)}</span>}
            {quote && <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">IV {(quote.iv * 100).toFixed(1)}% {quote.ivSource === 'historical_realized' ? `· realized ${quote.ivAsOf ?? ''}` : quote.ivSource === 'india_vix' ? '· India VIX' : '· default'}</span>}
            {quote && quote.asOf > 0 && <span className="text-muted-foreground">As of {new Date(quote.asOf).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</span>}
            {settings.tradingKill && <span className="rounded-full bg-warning/15 px-2 py-0.5 text-warning">New orders paused</span>}
            {quote && <span className={cn('rounded-full px-2 py-0.5', quote.marketOpen ? 'bg-gain/15 text-gain' : 'bg-warning/15 text-warning')}>{quote.marketOpen ? 'Market open' : 'Market closed'}</span>}
          </div>
        </header>}
        <Tabs value={tab} onValueChange={v => set({ tab: v })} className="flex min-h-0 flex-1 flex-col">
          <div className="shrink-0 border-b border-border px-3 py-1.5">
            <TabsList className="grid h-auto w-full grid-cols-5 rounded-full bg-muted/60 p-1">
              {([['chain', 'Option Chain'], ['futures', 'Futures'], ['positions', 'Positions'], ['strategy', 'Strategy'], ['replay', 'Replay']] as const).map(([v, label]) => <TabsTrigger key={v} value={v} className="min-h-9 rounded-full px-1 text-[11px] sm:text-xs data-[state=active]:bg-primary/15 data-[state=active]:text-primary">{label}</TabsTrigger>)}
            </TabsList>
            {(tab === 'chain' || tab === 'strategy') && quote && <div className="mt-1.5 flex gap-1.5 overflow-x-auto scrollbar-thin pb-0.5" role="group" aria-label="Expiry">
              {quote.expiries.map(e => <button key={e} type="button" aria-pressed={e === expiry} onClick={() => setExpiry(e)} className={cn('min-h-9 shrink-0 rounded-full border px-3 text-xs', e === expiry ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground')}>{fmtExpiry(e)}{isMonthlyExpiry(inst, e) ? ' · M' : ' · W'}</button>)}
              {tab === 'chain' && <div className="ml-auto flex shrink-0 gap-1">{RANGES.map(r => <button key={r} type="button" aria-pressed={r === range} onClick={() => setRange(r)} className={cn('min-h-9 rounded-full px-2.5 text-xs', r === range ? 'bg-muted text-foreground' : 'text-muted-foreground')}>±{r}</button>)}</div>}
            </div>}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {!replay && isLoading && <p className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Loader2 className="animate-spin" />Loading {symbol}…</p>}
            {!replay && data?.status === 'unavailable' && <p className="p-4 text-sm text-warning">{data.message} Retrying in {data.retryAfterSeconds}s.</p>}
            {quote && <>
              <TabsContent value="chain" className="mt-0">{settings.aiEnabled && expiry && <div className="px-3 pt-3"><FnoExplainButton label="Explain this chain" payload={{ mode: 'chain', symbol, expiry }} /></div>}<OptionChainTable rows={rows} spot={quote.spot} onPick={(type, strike) => setTicket({ kind: 'option', optionType: type, strike, expiry, side: 'buy' })} /></TabsContent>
              <TabsContent value="futures" className="mt-0"><FuturesPanel quote={quote} onTrade={setTicket} /></TabsContent>
              <TabsContent value="strategy" className="mt-0">{expiry && <OptionStrategyBuilder key={`${symbol}-${expiry}`} quote={quote} expiry={expiry} />}</TabsContent>
            </>}
            <TabsContent value="positions" className="mt-0"><FnoPositions marketOpen={!!quote?.marketOpen} /></TabsContent>
            <TabsContent value="replay" className="mt-0">{replay && <ReplayPanel symbol={symbol} onSymbolChange={v => set({ symbol: v })} initialKind={params.get('kind') === 'options' ? 'options' : 'futures'} initialSessionId={params.get('session')} />}</TabsContent>
            {!replay && <footer className="space-y-1 px-4 py-4 text-[11px] leading-snug text-muted-foreground">
              <p>Premiums are Black-Scholes model prices, not exchange quotes. Index volatility uses India VIX; stock volatility uses completed historical closes. OI and volume are unavailable. Underlying prices may be delayed.</p>
              <p>Practice with virtual money only. Not SEBI/SEC registered; nothing here is investment advice.</p>
            </footer>}
          </div>
        </Tabs>
        <FnoTradeSheet ticket={ticket} quote={quote} onClose={() => setTicket(null)} />
      </main>
    </DesktopLayout>
  );
}
