import { Fragment, memo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { ChainRow, OptionQuote } from '../../../supabase/functions/_shared/options/chain';
import type { OptionType } from '../../../supabase/functions/_shared/options/math';

type ChainView = 'both' | 'calls' | 'puts';
interface Props {
  rows: ChainRow[];
  spot: number;
  onPick: (type: OptionType, strike: number) => void;
  /** Underlying change % for the header strip (optional). */
  change?: number | null;
  /** ATM implied volatility, 0–1 (optional). */
  iv?: number | null;
  /** Where the chain came from; drives the footer copy + the OI/volume cells. */
  source?: 'live' | 'model' | 'unavailable';
  sourceMessage?: string;
}

const pct = (v: number | null) => v === null ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`;
const num = (v: number, d = 2) => v.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
const compact = (v: number | null | undefined) => v === null || v === undefined ? '—' : Math.abs(v) >= 1e5 ? `${(v / 1e5).toFixed(2)}L` : Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(1)}K` : `${v}`;

// ── dual (both-sides) view ───────────────────────────────────────────────
// Model view: theta, delta, IV, change, LTP. Live view adds OI alongside LTP.
const HEAD_MODEL = ['θ', 'δ', 'IV', 'Chg', 'LTP'];
const HIDE_MODEL = ['hidden lg:table-cell', 'hidden sm:table-cell', 'hidden sm:table-cell', '', ''];
const HEAD_LIVE = ['OI', 'IV', 'Vol', 'Chg', 'LTP'];
const HIDE_LIVE = ['hidden md:table-cell', 'hidden lg:table-cell', 'hidden sm:table-cell', '', ''];

function DualSide({ q, mirror, onPick, live }: { q: OptionQuote; mirror: boolean; onPick: () => void; live: boolean }) {
  const tint = q.moneyness === 'ITM' ? (q.type === 'CE' ? 'bg-gain/5' : 'bg-loss/5') : '';
  const cells = live ? [
    <td key="oi" className={cn(HIDE_LIVE[0], 'px-2 py-2 text-right text-muted-foreground', tint)}>{compact(q.oi)}</td>,
    <td key="iv" className={cn(HIDE_LIVE[1], 'px-2 py-2 text-right text-muted-foreground', tint)}>{(q.iv * 100).toFixed(1)}</td>,
    <td key="vol" className={cn(HIDE_LIVE[2], 'px-2 py-2 text-right text-muted-foreground', tint)}>{compact(q.volume)}</td>,
    <td key="c" className={cn('px-2 py-2 text-right', tint, q.changePct === null ? 'text-muted-foreground' : q.changePct >= 0 ? 'text-gain' : 'text-loss')}>{pct(q.changePct)}</td>,
    <td key="l" className={cn('p-0 text-right', tint)}><Button variant="ghost" type="button" onClick={onPick} aria-label={`Trade ${q.strike} ${q.type} at ${num(q.ltp)}`} className="min-h-11 w-full px-2 font-mono font-semibold text-foreground hover:bg-primary/10 focus-visible:bg-primary/10 focus-visible:outline-none">{num(q.ltp)}</Button></td>,
  ] : [
    <td key="th" className={cn(HIDE_MODEL[0], 'px-2 py-2 text-right text-muted-foreground', tint)}>{num(q.theta)}</td>,
    <td key="d" className={cn(HIDE_MODEL[1], 'px-2 py-2 text-right text-muted-foreground', tint)}>{q.delta.toFixed(2)}</td>,
    <td key="iv" className={cn(HIDE_MODEL[2], 'px-2 py-2 text-right text-muted-foreground', tint)}>{(q.iv * 100).toFixed(1)}</td>,
    <td key="c" className={cn('px-2 py-2 text-right', tint, q.changePct === null ? 'text-muted-foreground' : q.changePct >= 0 ? 'text-gain' : 'text-loss')}>{pct(q.changePct)}</td>,
    <td key="l" className={cn('p-0 text-right', tint)}><Button variant="ghost" type="button" onClick={onPick} aria-label={`Trade ${q.strike} ${q.type} at ${num(q.ltp)}`} className="min-h-11 w-full px-2 font-mono font-semibold text-foreground hover:bg-primary/10 focus-visible:bg-primary/10 focus-visible:outline-none">{num(q.ltp)}</Button></td>,
  ];
  return <>{mirror ? [...cells].reverse() : cells}</>;
}

function DualTable({ rows, spot, onPick, live }: Pick<Props, 'rows' | 'spot' | 'onPick'> & { live: boolean }) {
  const spotIndex = rows.findIndex(r => r.strike > spot);
  const head = live ? HEAD_LIVE : HEAD_MODEL;
  const hide = live ? HIDE_LIVE : HIDE_MODEL;
  return (
    <div className="overflow-x-auto scrollbar-thin">
      <table className="w-full min-w-[340px] border-collapse font-mono text-xs tabular-nums">
        <thead className="sticky top-0 z-10 glass-surface text-[10px] uppercase tracking-wide text-muted-foreground">
          <tr><th colSpan={5} className="px-2 py-1 text-left font-semibold text-gain">Calls</th><th className="px-2 py-1" /><th colSpan={5} className="px-2 py-1 text-right font-semibold text-loss">Puts</th></tr>
          <tr>{head.map((h, i) => <th key={`c${h}`} className={cn('px-2 py-1 text-right font-medium', hide[i])}>{h}</th>)}<th className="px-2 py-1 text-center font-medium">Strike</th>{[...head].reverse().map((h, i) => <th key={`p${h}`} className={cn('px-2 py-1 text-right font-medium', hide[4 - i])}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <Fragment key={row.strike}>
              <tr className={cn('border-b border-border/40', row.ce.moneyness === 'ATM' && 'bg-primary/10', i === spotIndex && 'border-t-2 border-t-primary')}>
                <DualSide q={row.ce} mirror={false} live={live} onPick={() => onPick('CE', row.strike)} />
                <td className={cn('relative px-2 py-2 text-center font-semibold', row.ce.moneyness === 'ATM' ? 'text-primary' : 'text-foreground')}>{i === spotIndex && <span aria-label={`Spot ${num(spot)}`} className="absolute left-1/2 top-0 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full bg-primary px-2 py-0.5 text-[9px] font-semibold text-primary-foreground">Spot {num(spot)}</span>}{row.strike}</td>
                <DualSide q={row.pe} mirror live={live} onPick={() => onPick('PE', row.strike)} />
              </tr>
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── single-side view ──────────────────────────────────────────────────────
function SingleTable({ rows, spot, side, onPick }: Pick<Props, 'rows' | 'spot' | 'onPick'> & { side: 'CE' | 'PE' }) {
  const spotIndex = rows.findIndex(r => r.strike > spot);
  return (
    <div className="overflow-x-auto scrollbar-thin">
      <table className="w-full min-w-[300px] border-collapse font-mono text-xs tabular-nums">
        <thead className="sticky top-0 z-10 glass-surface text-[10px] uppercase tracking-wide text-muted-foreground">
          <tr>
            <th className="px-3 py-1.5 text-left font-medium">Strike</th>
            <th className="px-3 py-1.5 text-right font-medium">{side === 'CE' ? 'Call' : 'Put'} LTP</th>
            <th className="px-3 py-1.5 text-right font-medium">Chg</th>
            <th className="hidden px-3 py-1.5 text-right font-medium sm:table-cell">IV</th>
            <th className="hidden px-3 py-1.5 text-right font-medium sm:table-cell">δ</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const q = side === 'CE' ? row.ce : row.pe;
            return (
              <tr key={row.strike} className={cn('border-b border-border/40', q.moneyness === 'ATM' && 'bg-primary/10', i === spotIndex && 'border-t-2 border-t-primary', q.moneyness === 'ITM' && (side === 'CE' ? 'bg-gain/5' : 'bg-loss/5'))}>
                <td className={cn('relative px-3 py-2.5 text-left font-semibold', q.moneyness === 'ATM' ? 'text-primary' : 'text-foreground')}>
                  {i === spotIndex && <span aria-label={`Spot ${num(spot)}`} className="absolute left-3 top-0 -translate-y-1/2 whitespace-nowrap rounded-full bg-primary px-2 py-0.5 text-[9px] font-semibold text-primary-foreground">Spot {num(spot)}</span>}
                  {row.strike}
                  <span className="ml-1.5 text-[9px] font-normal text-muted-foreground">{q.moneyness}</span>
                </td>
                <td className="p-0 text-right"><Button variant="ghost" type="button" onClick={() => onPick(side, row.strike)} aria-label={`Trade ${row.strike} ${side} at ${num(q.ltp)}`} className="min-h-11 w-full px-3 text-right font-mono font-semibold text-foreground hover:bg-primary/10 focus-visible:bg-primary/10 focus-visible:outline-none">{num(q.ltp)}</Button></td>
                <td className={cn('px-3 py-2.5 text-right', q.changePct === null ? 'text-muted-foreground' : q.changePct >= 0 ? 'text-gain' : 'text-loss')}>{pct(q.changePct)}</td>
                <td className="hidden px-3 py-2.5 text-right text-muted-foreground sm:table-cell">{(q.iv * 100).toFixed(1)}</td>
                <td className="hidden px-3 py-2.5 text-right text-muted-foreground sm:table-cell">{q.delta.toFixed(2)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function OptionChainTable({ rows, spot, onPick, change = null, iv = null, source = 'model', sourceMessage }: Props) {
  const [view, setView] = useState<ChainView>('both');
  const atm = rows.find(r => r.ce.moneyness === 'ATM')?.strike ?? null;
  const views: { id: ChainView; label: string }[] = [{ id: 'calls', label: 'Calls' }, { id: 'both', label: 'Both' }, { id: 'puts', label: 'Puts' }];
  const live = source === 'live';

  return (
    <div className="space-y-2 px-2 pt-2">
      {/* Glass header strip: spot · change · ATM · IV */}
      <div className="glass-card flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg px-4 py-2.5">
        <div className="flex items-baseline gap-2">
          <span className="font-mono text-base font-semibold tabular-nums">{num(spot)}</span>
          {change !== null && <span className={cn('font-mono text-xs font-medium', change >= 0 ? 'text-gain' : 'text-loss')}>{change >= 0 ? '+' : ''}{change.toFixed(2)}%</span>}
        </div>
        <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
          {atm !== null && <span>ATM <span className="font-semibold text-foreground">{atm}</span></span>}
          {iv !== null && <span>IV <span className="font-semibold text-foreground">{(iv * 100).toFixed(1)}%</span></span>}
        </div>
      </div>

      {/* Segmented view switch + single-side paging */}
      <div className="flex items-center justify-between gap-2">
        <div className="glass-pill flex items-center rounded-full p-0.5" role="group" aria-label="Option chain view">
          {views.map(v => <Button variant="ghost" key={v.id} type="button" aria-pressed={view === v.id} onClick={() => setView(v.id)} className={cn('min-h-11 rounded-full px-3.5 text-xs font-medium transition-colors', view === v.id ? 'bg-primary/20 text-primary' : 'text-muted-foreground')}>{v.label}</Button>)}
        </div>
        {view !== 'both' && (
          <div className="flex items-center gap-1">
            <Button variant="ghost" type="button" aria-label="Show calls" disabled={view === 'calls'} onClick={() => setView('calls')} className="flex min-h-11 items-center gap-1 rounded-full px-2 text-xs text-muted-foreground disabled:text-primary"><ChevronLeft className="h-4 w-4" />Call</Button>
            <Button variant="ghost" type="button" aria-label="Show puts" disabled={view === 'puts'} onClick={() => setView('puts')} className="flex min-h-11 items-center gap-1 rounded-full px-2 text-xs text-muted-foreground disabled:text-primary">Put<ChevronRight className="h-4 w-4" /></Button>
          </div>
        )}
      </div>

      <div className="glass-card overflow-hidden rounded-lg">
        {view === 'both' ? <DualTable rows={rows} spot={spot} onPick={onPick} live={live} /> : <SingleTable rows={rows} spot={spot} side={view === 'calls' ? 'CE' : 'PE'} onPick={onPick} />}
      </div>
      <p className="px-1 pb-1 text-[10px] text-muted-foreground">
        {live
          ? 'Live LTP, OI and volume from the provider; Greeks are Black-Scholes using the live IV. Fills execute at the server’s model price.'
          : source === 'unavailable'
            ? (sourceMessage ?? 'Live feed unavailable — showing Black-Scholes model values.')
            : 'Premiums are Black-Scholes model values. OI, PCR and Max Pain need a licensed options feed.'}
      </p>
    </div>
  );
}

export default memo(OptionChainTable);
