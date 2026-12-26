// Positions of the replay day: what is open and waiting, how the day went, and the user's own notes.
import { useState } from 'react';
import { ArrowRight, Clock } from 'lucide-react';
import { ExitAllSwipe } from '@/components/fno/ExitAllSwipe';
import { Button } from '@/components/ui/button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { Input } from '@/components/ui/input';
import { Segmented } from '@/components/ui/segmented';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { changeTone, signed } from '@/lib/change';
import { exactReplayBar, replayStatistics, replayUnrealized } from '../../../supabase/functions/_shared/replay/engine';
import type { ReplayDataset, ReplayLedger, ReplayPosition, ReplayTrade } from '../../../supabase/functions/_shared/replay/types';

export const replayMoney = (value: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(value);
export const signedMoney = (value: number) => signed(value, replayMoney);
export const replayTime = (time: number) => new Date(time * 1000).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
const lotsText = (lots: number) => `${lots} lot${lots === 1 ? '' : 's'}`;

type Tab = 'positions' | 'insights' | 'notes';
interface Props {
  open: boolean; onClose: () => void; title: string;
  ledger: ReplayLedger; dataset: ReplayDataset; timestamp: number;
  onExit: (position: ReplayPosition) => void; onExitAll: () => void;
  onProtect: (contractId: string, stop: number | undefined, target: number | undefined) => void;
  onCancelOrder: (id: string, contractId: string) => void;
  note: string; onNote: (note: string) => void;
}

export default function ReplayPositions({ open, onClose, title, ledger, dataset, timestamp, onExit, onExitAll, onProtect, onCancelOrder, note, onNote }: Props) {
  const [tab, setTab] = useState<Tab>('positions');
  const [asking, setAsking] = useState(false);
  const orders = ledger.orders ?? [];
  const running = ledger.positions.reduce((sum, p) => sum + (replayUnrealized(p, dataset, timestamp) ?? 0), 0);
  return (
    <Sheet open={open} onOpenChange={next => { if (!next) onClose(); }}>
      <SheetContent side="bottom" data-native-ad-blocker className="z-[200] mx-auto flex h-[82dvh] max-w-lg flex-col gap-0 rounded-t-3xl border-x border-border/50 p-0">
        <SheetHeader className="shrink-0 space-y-3 px-4 pb-3 pt-4 text-left">
          <SheetTitle className="pr-12 text-lg">{title}</SheetTitle>
          <SheetDescription className="sr-only">Open positions, results and notes of this replay day.</SheetDescription>
          <Segmented label="Replay day" value={tab} onChange={setTab} options={[{ key: 'positions', label: 'Positions' }, { key: 'insights', label: 'Insights' }, { key: 'notes', label: 'Notes' }]} />
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[calc(var(--app-safe-area-inset-bottom)+20px)]">
          {tab === 'positions' && <div className="space-y-5">
            {ledger.positions.length > 0 && <ExitAllSwipe count={ledger.positions.length} busy={false} onConfirm={onExitAll} onAsk={() => setAsking(true)} />}
            <section className="space-y-2" aria-label="Open positions">
              <Heading label="Open" value={ledger.positions.length ? running : null} />
              {!ledger.positions.length && <Empty>Nothing open. Buy or sell on the chart to start.</Empty>}
              {ledger.positions.map(p => <PositionCard key={p.id} position={p} dataset={dataset} timestamp={timestamp} onExit={() => onExit(p)} onProtect={(stop, target) => onProtect(p.contractId, stop, target)} />)}
            </section>
            {orders.length > 0 && <section className="space-y-2" aria-label="Waiting orders">
              <Heading label="Waiting" value={null} />
              {orders.map(o => (
                <div key={o.id} className="flex items-center gap-3 rounded-2xl border border-border/40 bg-card/70 px-3.5 py-2.5">
                  <div className="min-w-0 flex-1"><p className="truncate text-[13px] font-semibold">{o.symbol}</p><p className="text-[12px] tabular-nums text-muted-foreground"><span className={o.side === 'buy' ? 'text-gain' : 'text-loss'}>{o.side === 'buy' ? 'Buy' : 'Sell'}</span> {lotsText(o.lots)} at {replayMoney(o.price)}</p></div>
                  <Button variant="outline" size="sm" className="min-h-10 rounded-full" onClick={() => onCancelOrder(o.id, o.contractId)}>Cancel</Button>
                </div>
              ))}
            </section>}
            {ledger.trades.length > 0 && <section className="space-y-2" aria-label="Closed trades">
              <Heading label="Closed" value={ledger.trades.reduce((sum, t) => sum + t.netPnl, 0)} />
              {[...ledger.trades].reverse().map(t => <TradeRow key={t.id} trade={t} />)}
            </section>}
          </div>}
          {tab === 'insights' && <Insights ledger={ledger} running={running} />}
          {tab === 'notes' && <label className="block text-[12px] text-muted-foreground">What did you see, and why did you trade? Kept on this device.
            <Textarea value={note} maxLength={2000} rows={9} onChange={e => onNote(e.target.value)} placeholder="Your notes on this day" className="mt-2 resize-none rounded-2xl text-[14px] text-foreground" />
          </label>}
        </div>
        <ConfirmDialog open={asking} tone="danger" title="Close all positions?" description="Each one is closed at the price of the current candle." confirmLabel="Close all" onClose={() => setAsking(false)} onConfirm={() => { setAsking(false); onExitAll(); }} />
      </SheetContent>
    </Sheet>
  );
}

function Heading({ label, value }: { label: string; value: number | null }) {
  return <div className="flex items-baseline justify-between px-0.5"><h3 className="text-[13px] font-medium text-foreground">{label}</h3>{value !== null && <span className={cn('text-[13px] font-semibold tabular-nums', changeTone(value))}>{signedMoney(value)}</span>}</div>;
}
const Empty = ({ children }: { children: string }) => <p className="rounded-2xl border border-dashed border-border/60 px-4 py-6 text-center text-[13px] text-muted-foreground">{children}</p>;

function PositionCard({ position: p, dataset, timestamp, onExit, onProtect }: { position: ReplayPosition; dataset: ReplayDataset; timestamp: number; onExit: () => void; onProtect: (stop: number | undefined, target: number | undefined) => void }) {
  const pnl = replayUnrealized(p, dataset, timestamp);
  const contract = dataset.contracts.find(c => c.id === p.contractId);
  const last = contract ? exactReplayBar(contract, timestamp)?.close : undefined;
  const [editing, setEditing] = useState(false);
  const [stop, setStop] = useState(''), [target, setTarget] = useState('');
  const price = (v: string) => (Number(v) > 0 ? Number(v) : undefined);
  return (
    <article className="rounded-2xl border border-border/40 bg-card/70 p-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0"><p className="truncate text-[14px] font-semibold">{p.symbol}</p><p className="mt-0.5 text-[12px] tabular-nums text-muted-foreground"><span className={p.side === 'buy' ? 'text-gain' : 'text-loss'}>{p.side === 'buy' ? 'Bought' : 'Sold'}</span> {lotsText(p.lots)} · {p.quantity} units</p></div>
        <div className="shrink-0 text-right"><p className={cn('text-[15px] font-semibold tabular-nums', pnl === null ? 'text-muted-foreground' : changeTone(pnl))}>{pnl === null ? '—' : signedMoney(pnl)}</p><p className="text-[11px] tabular-nums text-muted-foreground">Now {last ? replayMoney(last) : '—'}</p></div>
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
        {[['Average', replayMoney(p.entry)], ['Stop-loss', p.stop ? replayMoney(p.stop) : '—'], ['Target', p.target ? replayMoney(p.target) : '—']].map(([label, value]) => <div key={label} className="rounded-xl bg-muted/40 px-1 py-1.5"><dt className="text-[11px] text-muted-foreground">{label}</dt><dd className="truncate text-[12px] font-medium tabular-nums">{value}</dd></div>)}
      </dl>
      {editing && (
        <form className="mt-3 space-y-2.5" onSubmit={e => { e.preventDefault(); onProtect(price(stop), price(target)); setEditing(false); }}>
          <div className="grid grid-cols-2 gap-2.5">
            <label className="text-[12px] text-muted-foreground">Stop-loss (₹)<Input inputMode="decimal" value={stop} onChange={e => setStop(e.target.value)} placeholder="None" className="mt-1 min-h-11 rounded-xl tabular-nums text-foreground" /></label>
            <label className="text-[12px] text-muted-foreground">Target (₹)<Input inputMode="decimal" value={target} onChange={e => setTarget(e.target.value)} placeholder="None" className="mt-1 min-h-11 rounded-xl tabular-nums text-foreground" /></label>
          </div>
          <div className="grid grid-cols-2 gap-2.5"><Button type="button" variant="outline" className="min-h-10 rounded-full" onClick={() => setEditing(false)}>Back</Button><Button type="submit" className="min-h-10 rounded-full">Save</Button></div>
        </form>
      )}
      {!editing && <div className="mt-3 grid grid-cols-2 gap-2.5">
        <Button variant="outline" className="min-h-10 rounded-full text-[13px]" onClick={() => { setStop(p.stop ? String(p.stop) : ''); setTarget(p.target ? String(p.target) : ''); setEditing(true); }}>{p.stop || p.target ? 'Change levels' : 'Stop-loss, target'}</Button>
        <Button variant="outline" className="replay-sell min-h-10 rounded-full text-[13px]" disabled={pnl === null} onClick={onExit}>Exit</Button>
      </div>}
    </article>
  );
}

function TradeRow({ trade: t }: { trade: ReplayTrade }) {
  return (
    <div className="rounded-2xl border border-border/40 bg-card/70 px-3.5 py-3">
      <div className="flex items-baseline justify-between gap-3"><p className="min-w-0 truncate text-[13px] font-semibold">{t.symbol}</p><p className={cn('shrink-0 text-[13px] font-semibold tabular-nums', changeTone(t.netPnl))}>{signedMoney(t.netPnl)}</p></div>
      <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[12px] tabular-nums text-muted-foreground"><span className={t.side === 'buy' ? 'text-gain' : 'text-loss'}>{t.side === 'buy' ? 'Buy' : 'Sell'}</span> {lotsText(t.lots)} · {replayMoney(t.entry)}<ArrowRight className="h-3 w-3" aria-label="to" />{replayMoney(t.exit)}</p>
      <p className="mt-0.5 flex items-center gap-1 text-[11px] tabular-nums text-muted-foreground"><Clock className="h-3 w-3" aria-hidden />{replayTime(t.entryTime)} to {replayTime(t.exitTime)} · charges {replayMoney(t.entryFee + t.exitFee)}{t.reason && ` · ${t.reason === 'stop' ? 'stop-loss' : 'target'} reached`}</p>
    </div>
  );
}

function Insights({ ledger, running }: { ledger: ReplayLedger; running: number }) {
  const stats = replayStatistics(ledger);
  const results = ledger.trades.map(t => t.netPnl);
  const none = !stats.completed;
  const average = (list: number[]) => (list.length ? signedMoney(list.reduce((a, b) => a + b, 0) / list.length) : '—');
  const rows: [string, string][] = [
    ['Closed trades', String(stats.completed)],
    ['Win rate', none ? '—' : `${stats.winRate.toFixed(0)}%`],
    ['Average win', average(results.filter(r => r > 0))],
    ['Average loss', average(results.filter(r => r < 0))],
    ['Best trade', none ? '—' : signedMoney(Math.max(...results))],
    ['Worst trade', none ? '—' : signedMoney(Math.min(...results))],
    ['Average time held', none ? '—' : `${Math.max(1, Math.round(stats.averageHoldingSeconds / 60))} min`],
    ['Charges', none ? '—' : replayMoney(ledger.trades.reduce((sum, t) => sum + t.entryFee + t.exitFee, 0))],
    ['Cash', replayMoney(ledger.cash)],
  ];
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5">
        {([['Closed', stats.realized, none], ['Open', running, !ledger.positions.length]] as const).map(([label, value, empty]) => <div key={label} className="rounded-2xl border border-border/40 bg-card/70 px-3.5 py-3"><p className="text-[12px] text-muted-foreground">{label}</p><p className={cn('mt-0.5 truncate text-[17px] font-semibold tabular-nums', empty ? 'text-muted-foreground' : changeTone(value))}>{empty ? '—' : signedMoney(value)}</p></div>)}
      </div>
      <dl className="divide-y divide-border/40 rounded-2xl border border-border/40 bg-card/70 px-3.5">{rows.map(([label, value]) => <div key={label} className="flex items-baseline justify-between gap-3 py-2.5 text-[13px]"><dt className="text-muted-foreground">{label}</dt><dd className="font-medium tabular-nums">{value}</dd></div>)}</dl>
    </div>
  );
}
