import { useMemo } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { fmtExpiry, inr, useFnoAccount, type FnoQuote } from '@/lib/fno/api';
import { chainAnalytics } from '@/lib/fno/chainAnalytics';
import type { LiveChainResult, LiveFuturesResult } from '@/lib/fno/liveChain';
import { isMonthlyExpiry, type FnoInstrument } from '../../../../supabase/functions/_shared/options/instruments';
import { FNO_SECTIONS, type FnoSection } from './sections';
import { FnoCard, FnoMetric, FnoSectionTitle, FnoToolRow, changeTone } from './FnoUi';

interface Props {
  layout: 'desktop' | 'mobile';
  inst: FnoInstrument;
  quote: FnoQuote | undefined;
  isLoading: boolean;
  unavailableMessage?: string;
  change: number | null;
  expiry: string;
  onExpiryChange: (e: string) => void;
  liveChain: LiveChainResult;
  liveFutures: LiveFuturesResult;
  onOpen: (s: FnoSection) => void;
}

/** F&O landing: underlying snapshot, chain indicators, expiries and tool shortcuts. Read-only; no trading here. */
export default function FnoOverview({ layout, inst, quote, isLoading, unavailableMessage, change, expiry, onExpiryChange, liveChain, liveFutures, onOpen }: Props) {
  const a = useMemo(() => chainAnalytics(liveChain.rows), [liveChain.rows]);
  const account = useFnoAccount();
  const openPositions = account.data?.account?.positions?.length ?? 0;
  const pendingOrders = account.data?.orders?.length ?? 0;
  const atmRow = liveChain.rows.find(r => r.strike === a.atm);
  const nearFut = liveFutures.board?.[0];
  const desktop = layout === 'desktop';
  const tools = FNO_SECTIONS.filter(s => s.id !== 'overview' && (desktop ? !s.mobileOnly : true));

  if (isLoading) return <p className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading {inst.symbol}…</p>;

  const snapshot = (
    <FnoCard className="p-4">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{inst.symbol} · underlying</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums">{quote ? inr(quote.spot) : '—'}</p>
          {change !== null && <p className={cn('font-mono text-sm tabular-nums', change > 0 ? 'text-gain' : change < 0 ? 'text-loss' : 'text-muted-foreground')}>{change > 0 ? '+' : ''}{change.toFixed(2)}% today</p>}
        </div>
      </div>
      {unavailableMessage && <p className="mt-2 text-xs text-warning">{unavailableMessage}</p>}
      <div className={cn('mt-4 grid gap-2', 'grid-cols-3')}>
        <FnoMetric label="PCR" value={a.pcr != null ? a.pcr.toFixed(2) : '—'} sub={a.hasOi ? 'Put / call OI' : 'Needs OI feed'} />
        <FnoMetric label="Max pain" value={a.maxPain ?? '—'} sub={a.hasOi ? 'Strike' : 'Needs OI feed'} />
        <FnoMetric label="ATM IV" value={atmRow?.ce.iv != null ? `${(atmRow.ce.iv * 100).toFixed(1)}%` : quote ? `${(quote.iv * 100).toFixed(1)}%` : '—'} sub={a.atm ? `Strike ${a.atm}` : undefined} />
        <FnoMetric label="Near future" value={nearFut ? inr(nearFut.ltp) : '—'} sub={nearFut ? fmtExpiry(nearFut.expiry) : undefined} />
        <FnoMetric label="Lot size" value={quote?.lotSize ?? inst.lotSize} />
        <FnoMetric label="Strike step" value={quote?.strikeStep ?? '—'} />
      </div>
    </FnoCard>
  );

  const expiries = quote && (
    <div>
      <FnoSectionTitle title="Upcoming expiries" />
      <FnoCard className="divide-y divide-border/50 overflow-hidden">
        {quote.expiries.slice(0, desktop ? 6 : 4).map(e => (
          <button key={e} type="button" onClick={() => { onExpiryChange(e); onOpen('chain'); }} className={cn('flex min-h-12 w-full items-center justify-between px-3 text-sm transition-colors hover:bg-muted/30', e === expiry && 'text-primary')}>
            <span className="font-medium">{fmtExpiry(e)}</span>
            <span className="text-xs text-muted-foreground">{isMonthlyExpiry(inst, e) ? 'Monthly' : 'Weekly'}</span>
          </button>
        ))}
      </FnoCard>
    </div>
  );

  const toolList = (
    <div>
      <FnoSectionTitle title="F&O tools" />
      <FnoCard className="divide-y divide-border/50 overflow-hidden">
        {tools.map(t => (
          <FnoToolRow key={t.id} icon={t.icon} label={t.label} hint={t.hint} onClick={() => onOpen(t.id)}
            badge={t.id === 'positions' && openPositions > 0 ? <Count n={openPositions} /> : t.id === 'orders' && pendingOrders > 0 ? <Count n={pendingOrders} /> : undefined} />
        ))}
      </FnoCard>
    </div>
  );

  const disclaimer = <p className="px-1 text-[11px] leading-snug text-muted-foreground">Practice with virtual money only. Premiums without a live feed are Black-Scholes model values. Not SEBI/SEC registered; nothing here is investment advice.</p>;

  if (desktop) return (
    <div className="mx-auto grid w-full max-w-6xl gap-5 p-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-5">{snapshot}{toolList}</div>
      <div className="space-y-5">
        <div><FnoSectionTitle title="Your activity" /><div className="grid grid-cols-2 gap-2"><FnoMetric label="Open positions" value={openPositions} /><FnoMetric label="Pending orders" value={pendingOrders} /></div></div>
        {expiries}{disclaimer}
      </div>
    </div>
  );
  return (
    <div className="space-y-5 px-3 py-3">
      {snapshot}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => onOpen('positions')} className="text-left"><FnoMetric label="Open positions" value={openPositions} tone={openPositions ? undefined : 'muted'} /></button>
        <button type="button" onClick={() => onOpen('orders')} className="text-left"><FnoMetric label="Pending orders" value={pendingOrders} tone={pendingOrders ? undefined : 'muted'} /></button>
      </div>
      {toolList}{expiries}{disclaimer}
    </div>
  );
}

function Count({ n }: { n: number }) { return <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-semibold text-primary">{n}</span>; }
export { changeTone };
