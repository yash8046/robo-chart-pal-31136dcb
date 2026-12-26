// The small sheets around the replay chart: contract, moving in time, sessions and the guide.
import { useState, type ReactNode } from 'react';
import { CalendarDays, Check, ChevronLeft, ChevronRight, CircleHelp, ClipboardList, Gauge, History, PencilLine, Play, RotateCcw, Rewind, Trash2 } from 'lucide-react';
import OptionChainTable from '@/components/fno/OptionChainTable';
import { Button } from '@/components/ui/button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { Segmented } from '@/components/ui/segmented';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Slider } from '@/components/ui/slider';
import { cn } from '@/lib/utils';
import type { ReplaySavedSession } from '@/lib/replay/repository';
import type { ChainRow } from '../../../supabase/functions/_shared/options/chain';
import { fmtReplayExpiry, replayContractLabel } from '../../../supabase/functions/_shared/replay/historical';
import type { ReplayKind } from '../../../supabase/functions/_shared/replay/types';

function Frame({ open, onClose, title, description, tall, children }: { open: boolean; onClose: () => void; title: string; description: string; tall?: boolean; children: ReactNode }) {
  return (
    <Sheet open={open} onOpenChange={next => { if (!next) onClose(); }}>
      <SheetContent side="bottom" className={cn('z-[200] mx-auto flex max-w-lg flex-col gap-0 rounded-t-3xl border-x border-border/50 p-0', tall ? 'h-[86dvh]' : 'max-h-[80dvh]')}>
        <SheetHeader className="shrink-0 px-4 pb-3 pt-4 text-left"><SheetTitle className="pr-12 text-lg">{title}</SheetTitle><SheetDescription className="sr-only">{description}</SheetDescription></SheetHeader>
        {children}
      </SheetContent>
    </Sheet>
  );
}
const foot = 'pb-[calc(var(--app-safe-area-inset-bottom)+20px)]';

export function ReplayContractSheet({ open, onClose, symbols, symbol, onSymbol, kind, onKind, expiries, expiry, onExpiry, chain }: {
  open: boolean; onClose: () => void;
  symbols: { value: string; label: string }[]; symbol: string; onSymbol: (symbol: string) => void;
  kind: ReplayKind; onKind: (kind: ReplayKind) => void;
  expiries: string[]; expiry: string | undefined; onExpiry: (expiry: string) => void;
  chain: { rows: ChainRow[]; spot: number; change: number | null; changePoints: number | null; iv: number | null; onPick: (type: 'CE' | 'PE', strike: number) => void } | null;
}) {
  return (
    <Frame open={open} onClose={onClose} title="Contract" description="Choose the index, futures or options, the expiry and the strike." tall={kind === 'options'}>
      <div className="shrink-0 space-y-3 px-4 pb-3">
        <Segmented label="Index" value={symbol} onChange={onSymbol} options={symbols.map(s => ({ key: s.value, label: s.label }))} />
        <Segmented label="Contract type" value={kind} onChange={onKind} options={[{ key: 'futures', label: 'Futures' }, { key: 'options', label: 'Options' }]} />
        <div role="group" aria-label="Expiry" className="-mx-4 flex gap-1.5 overflow-x-auto px-4 scrollbar-none">
          {expiries.map(e => <button key={e} type="button" aria-pressed={e === expiry} onClick={() => { onExpiry(e); if (kind === 'futures') onClose(); }} className={cn('min-h-10 shrink-0 rounded-full border px-4 text-[13px] font-medium tabular-nums', e === expiry ? 'border-primary/30 bg-primary/15 text-primary' : 'border-border/50 text-muted-foreground')}>{fmtReplayExpiry(e)}</button>)}
        </div>
      </div>
      {kind === 'futures' ? <div className={foot} /> : (
        <div className="min-h-0 flex-1 border-t border-border/40">
          {chain?.rows.length
            ? <OptionChainTable fill rows={chain.rows} spot={chain.spot} change={chain.change} changePoints={chain.changePoints} iv={chain.iv} source="replay" centerKey={`${symbol}:${expiry}`} onPick={(type, strike) => { chain.onPick(type, strike); onClose(); }} footer={<div className={foot} />} />
            : <p className="px-6 py-10 text-center text-[13px] text-muted-foreground">There are no option prices for this expiry.</p>}
        </div>
      )}
    </Frame>
  );
}

export function ReplaySeekSheet({ open, onClose, index, count, time, onSeek, onCommit, onStart }: { open: boolean; onClose: () => void; index: number; count: number; time: string; onSeek: (index: number) => void; onCommit: (index: number) => void; onStart: () => void }) {
  const last = Math.max(0, count - 1);
  const step = (by: number) => onCommit(Math.max(0, Math.min(last, index + by)));
  return (
    <Frame open={open} onClose={onClose} title="Go to candle" description="Move to any candle of this day.">
      <div className={cn('space-y-5 px-4', foot)}>
        <p className="text-center"><span className="block text-[28px] font-semibold leading-9 tabular-nums">{time}</span><span className="text-[12px] tabular-nums text-muted-foreground">Candle {index + 1} of {count}</span></p>
        <Slider aria-label="Position in the day" min={0} max={Math.max(1, last)} step={1} value={[index]} onValueChange={v => onSeek(v[0])} onValueCommit={v => onCommit(v[0])} />
        <div className="grid grid-cols-4 gap-2">
          {([[-10, 'Back 10'], [-1, 'Back 1'], [1, 'Next 1'], [10, 'Next 10']] as const).map(([by, label]) => (
            <Button key={by} variant="outline" className="min-h-11 rounded-full px-1 text-[13px]" disabled={by < 0 ? index === 0 : index === last} aria-label={`${by < 0 ? 'Back' : 'Forward'} ${Math.abs(by)} ${Math.abs(by) === 1 ? 'candle' : 'candles'}`} onClick={() => step(by)}>{by < 0 && <ChevronLeft className="h-4 w-4" />}{label.split(' ')[1]}{by > 0 && <ChevronRight className="h-4 w-4" />}</Button>
          ))}
        </div>
        <Button variant="outline" className="min-h-11 w-full rounded-full text-[13px]" onClick={onStart}><RotateCcw className="h-4 w-4" />Start of the day</Button>
        <p className="text-center text-[11px] leading-snug text-muted-foreground">Going back keeps later trades until you place a new order from there.</p>
      </div>
    </Frame>
  );
}

const longDay = (date: string) => new Date(`${date}T12:00:00+05:30`).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });

export function ReplaySessionsSheet({ open, onClose, sessions, openId, openSummary, busy, onOpen, onDelete, onPickDay, onRestart }: {
  open: boolean; onClose: () => void; sessions: ReplaySavedSession[]; openId?: string;
  /** Result line of the session on screen; the others are not loaded. */
  openSummary: string;
  busy: boolean; onOpen: (session: ReplaySavedSession) => void; onDelete: (id: string) => void; onPickDay: () => void; onRestart: () => void;
}) {
  const [asking, setAsking] = useState<{ kind: 'delete'; id: string; name: string } | { kind: 'restart' } | null>(null);
  return (
    <Frame open={open} onClose={onClose} title="Sessions" description="Your saved replay days.">
      <div className={cn('min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-4', foot)}>
        {sessions.map(s => {
          const active = s.id === openId, name = s.date ? longDay(s.date) : 'Unknown date';
          return (
            <div key={s.id} className={cn('flex items-center rounded-2xl border bg-card/70 pr-1', active ? 'border-primary/40' : 'border-border/40')}>
              <button type="button" disabled={busy || s.retired} onClick={() => { if (!active) onOpen(s); onClose(); }} className="min-h-[68px] min-w-0 flex-1 px-3.5 py-2.5 text-left disabled:opacity-60">
                <span className="flex items-center gap-2"><span className="truncate text-[14px] font-semibold">{s.underlying ?? ''} {name}</span>{active && <span className="shrink-0 rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-medium text-primary">Open</span>}</span>
                <span className="mt-0.5 block truncate text-[12px] tabular-nums text-muted-foreground">{active ? openSummary : [replayContractLabel(s.contract_id), s.progress !== null && `${s.progress}% played`, s.synthetic && 'sample data', s.retired && 'data no longer available'].filter(Boolean).join(' · ')}</span>
              </button>
              <button type="button" aria-label={`Delete session ${name}`} onClick={() => setAsking({ kind: 'delete', id: s.id, name })} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-loss active:scale-95"><Trash2 className="h-4 w-4" /></button>
            </div>
          );
        })}
        <div className="grid grid-cols-2 gap-2.5 pt-2">
          <Button variant="outline" className="min-h-12 rounded-full text-[13px]" onClick={() => setAsking({ kind: 'restart' })}><RotateCcw className="h-4 w-4" />Start day again</Button>
          <Button className="min-h-12 rounded-full text-[13px]" onClick={() => { onClose(); onPickDay(); }}><CalendarDays className="h-4 w-4" />Another day</Button>
        </div>
      </div>
      <ConfirmDialog open={!!asking} tone="danger" icon={asking?.kind === 'restart' ? <RotateCcw className="h-6 w-6" /> : <Trash2 className="h-6 w-6" />}
        title={asking?.kind === 'restart' ? 'Start this day again?' : 'Delete this session?'}
        description={asking?.kind === 'restart' ? 'Your replay trades of this day are removed. Your notes stay.' : asking?.kind === 'delete' ? `The trades and progress of ${asking.name} are removed.` : ''}
        confirmLabel={asking?.kind === 'restart' ? 'Start again' : 'Delete'} onClose={() => setAsking(null)}
        onConfirm={() => { if (asking?.kind === 'restart') { onRestart(); onClose(); } else if (asking) onDelete(asking.id); setAsking(null); }} />
    </Frame>
  );
}

export function ReplaySpeedSheet({ open, onClose, speeds, speed, limited, onSpeed }: { open: boolean; onClose: () => void; speeds: number[]; speed: number; limited: boolean; onSpeed: (speed: number) => void }) {
  return (
    <Frame open={open} onClose={onClose} title="Speed" description="How fast the candles play.">
      <div className={cn('space-y-3 px-4', foot)}>
        <div className="grid grid-cols-3 gap-2">{speeds.map(s => <button key={s} type="button" aria-pressed={s === speed} onClick={() => { onSpeed(s); onClose(); }} className={cn('flex min-h-12 items-center justify-center gap-1.5 rounded-2xl border text-[14px] font-medium tabular-nums', s === speed ? 'border-primary/30 bg-primary/15 text-primary' : 'border-border/50 bg-card/70')}>{s}x{s === speed && <Check className="h-4 w-4" />}</button>)}</div>
        <p className="text-center text-[12px] text-muted-foreground">At 1x a new candle comes every second.{limited && ' Pro and Elite play up to 12x.'}</p>
      </div>
    </Frame>
  );
}

const GUIDE = [
  [CalendarDays, 'Pick a day', 'Choose any past market day with the date button.'],
  [Play, 'Play', 'Candles appear one by one, as they did that day.'],
  [Rewind, 'Go to candle', 'Jump back or forward to any minute of the day.'],
  [Gauge, 'Speed', 'Slow down for detail or speed up quiet hours.'],
  [ClipboardList, 'Orders', 'Market orders fill at the current candle. Limit orders wait for their price.'],
  [PencilLine, 'Stop-loss and target', 'Set them in Positions, then drag the lines on the chart.'],
  [History, 'Sessions', 'Each day is saved here, so you can go on later.'],
] as const;

export function ReplayGuideSheet({ open, onClose, source }: { open: boolean; onClose: () => void; source: ReactNode }) {
  return (
    <Frame open={open} onClose={onClose} title="How replay works" description="A short guide to replay trading.">
      <div className={cn('min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4', foot)}>
        <ul className="space-y-3">{GUIDE.map(([Icon, title, text]) => <li key={title} className="flex gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Icon className="h-[18px] w-[18px]" aria-hidden /></span><span><span className="block text-[13px] font-semibold">{title}</span><span className="block text-[12px] leading-relaxed text-muted-foreground">{text}</span></span></li>)}</ul>
        <div className="rounded-2xl bg-muted/40 px-3.5 py-3 text-[12px] leading-relaxed text-muted-foreground"><p className="mb-1 flex items-center gap-1.5 font-medium text-foreground"><CircleHelp className="h-4 w-4" aria-hidden />Where the prices come from</p>{source}</div>
      </div>
    </Frame>
  );
}
