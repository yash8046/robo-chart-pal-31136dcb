import { Fragment, memo } from 'react';
import { cn } from '@/lib/utils';
import type { ChainRow, OptionQuote } from '../../../supabase/functions/_shared/options/chain';
import type { OptionType } from '../../../supabase/functions/_shared/options/math';

interface Props { rows: ChainRow[]; spot: number; onPick: (type: OptionType, strike: number) => void }

const pct = (v: number | null) => v === null ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`;
const num = (v: number, d = 2) => v.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
const HEAD = ['θ', 'δ', 'IV', 'Chg', 'LTP'];
const HIDE = ['hidden lg:table-cell', 'hidden sm:table-cell', 'hidden sm:table-cell', '', ''];

function Side({ q, mirror, onPick }: { q: OptionQuote; mirror: boolean; onPick: () => void }) {
  const tint = q.moneyness === 'ITM' ? (q.type === 'CE' ? 'bg-gain/5' : 'bg-loss/5') : '';
  const cells = [
    <td key="th" className={cn(HIDE[0], 'px-2 py-2 text-right text-muted-foreground', tint)}>{num(q.theta)}</td>,
    <td key="d" className={cn(HIDE[1], 'px-2 py-2 text-right text-muted-foreground', tint)}>{q.delta.toFixed(2)}</td>,
    <td key="iv" className={cn(HIDE[2], 'px-2 py-2 text-right text-muted-foreground', tint)}>{(q.iv * 100).toFixed(1)}</td>,
    <td key="c" className={cn('px-2 py-2 text-right', tint, q.changePct === null ? 'text-muted-foreground' : q.changePct >= 0 ? 'text-gain' : 'text-loss')}>{pct(q.changePct)}</td>,
    <td key="l" className={cn('p-0 text-right', tint)}><button type="button" onClick={onPick} aria-label={`Trade ${q.strike} ${q.type} at ${num(q.ltp)}`} className="min-h-11 w-full px-2 font-mono font-semibold text-foreground hover:bg-primary/10 focus-visible:bg-primary/10 focus-visible:outline-none">{num(q.ltp)}</button></td>,
  ];
  return <>{mirror ? [...cells].reverse() : cells}</>;
}

function OptionChainTable({ rows, spot, onPick }: Props) {
  const spotIndex = rows.findIndex(r => r.strike > spot);
  return (
    <div className="overflow-x-auto scrollbar-thin">
      <table className="w-full min-w-[340px] border-collapse font-mono text-xs tabular-nums">
        <thead className="sticky top-0 z-10 replay-glass text-[10px] uppercase tracking-wide text-muted-foreground">
          <tr><th colSpan={5} className="px-2 py-1.5 text-left font-semibold text-gain">Calls (CE)</th><th className="px-2 py-1.5">Strike</th><th colSpan={5} className="px-2 py-1.5 text-right font-semibold text-loss">Puts (PE)</th></tr>
          <tr>{HEAD.map((h, i) => <th key={`c${h}`} className={cn('px-2 py-1 text-right font-medium', HIDE[i])}>{h}</th>)}<th className="px-2 py-1 text-center font-medium">₹</th>{[...HEAD].reverse().map((h, i) => <th key={`p${h}`} className={cn('px-2 py-1 text-right font-medium', HIDE[4 - i])}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <Fragment key={row.strike}>
              {i === spotIndex && <tr aria-label={`Spot ${num(spot)}`}><td colSpan={11} className="p-0"><div className="relative h-px bg-primary"><span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary px-2 py-0.5 text-[10px] font-semibold text-primary-foreground">Spot {num(spot)}</span></div></td></tr>}
              <tr className={cn('border-b border-border/50', row.ce.moneyness === 'ATM' && 'bg-primary/10')}>
                <Side q={row.ce} mirror={false} onPick={() => onPick('CE', row.strike)} />
                <td className={cn('px-2 py-2 text-center font-semibold', row.ce.moneyness === 'ATM' ? 'text-primary' : 'text-foreground')}>{row.strike}</td>
                <Side q={row.pe} mirror onPick={() => onPick('PE', row.strike)} />
              </tr>
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default memo(OptionChainTable);
