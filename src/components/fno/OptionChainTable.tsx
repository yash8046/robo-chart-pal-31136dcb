import { Fragment, memo } from 'react';
import { cn } from '@/lib/utils';
import type { ChainRow, OptionQuote } from '../../../supabase/functions/_shared/options/chain';
import type { OptionType } from '../../../supabase/functions/_shared/options/math';

interface Props { rows: ChainRow[]; spot: number; onPick: (type: OptionType, strike: number) => void }

const pct = (v: number | null) => v === null ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`;
const num = (v: number, d = 2) => v.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });

function Side({ q, mirror, onPick }: { q: OptionQuote; mirror: boolean; onPick: () => void }) {
  const cells = [
    <td key="th" className="hidden px-2 py-2 text-right text-muted-foreground lg:table-cell">{num(q.theta)}</td>,
    <td key="d" className="hidden px-2 py-2 text-right text-muted-foreground sm:table-cell">{q.delta.toFixed(2)}</td>,
    <td key="iv" className="hidden px-2 py-2 text-right text-muted-foreground sm:table-cell">{(q.iv * 100).toFixed(1)}</td>,
    <td key="c" className={cn('px-2 py-2 text-right', q.changePct === null ? 'text-muted-foreground' : q.changePct >= 0 ? 'text-gain' : 'text-loss')}>{pct(q.changePct)}</td>,
    <td key="l" className="p-0 text-right"><button type="button" onClick={onPick} aria-label={`Trade ${q.strike} ${q.type} at ${num(q.ltp)}`} className="min-h-11 w-full px-2 font-mono font-semibold text-foreground hover:bg-primary/10 focus-visible:bg-primary/10 focus-visible:outline-none">{num(q.ltp)}</button></td>,
  ];
  return <>{mirror ? [...cells].reverse() : cells}</>;
}

function OptionChainTable({ rows, spot, onPick }: Props) {
  const spotIndex = rows.findIndex(r => r.strike > spot);
  const head = ['θ', 'δ', 'IV', 'Chg', 'LTP'];
  const hideCls = ['hidden lg:table-cell', 'hidden sm:table-cell', 'hidden sm:table-cell', '', ''];
  return (
    <div className="overflow-x-auto scrollbar-thin">
      <table className="w-full min-w-[340px] border-collapse font-mono text-xs tabular-nums">
        <thead className="sticky top-0 z-10 replay-glass text-[10px] uppercase tracking-wide text-muted-foreground">
          <tr><th colSpan={5} className="px-2 py-1.5 text-left font-semibold text-gain">Calls (CE)</th><th className="px-2 py-1.5">Strike</th><th colSpan={5} className="px-2 py-1.5 text-right font-semibold text-loss">Puts (PE)</th></tr>
          <tr>{head.map((h, i) => <th key={`c${h}`} className={cn('px-2 py-1 text-right font-medium', hideCls[i])}>{h}</th>)}<th className="px-2 py-1 text-center font-medium">₹</th>{[...head].reverse().map((h, i) => <th key={`p${h}`} className={cn('px-2 py-1 text-right font-medium', hideCls[4 - i])}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <Fragment key={row.strike}>
              {i === spotIndex && <tr aria-label={`Spot ${num(spot)}`}><td colSpan={11} className="p-0"><div className="relative h-px bg-primary"><span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary px-2 py-0.5 text-[10px] font-semibold text-primary-foreground">Spot {num(spot)}</span></div></td></tr>}
              <tr className={cn('border-b border-border/50', row.ce.moneyness === 'ATM' && 'glass-card-strong')}>
                <SideWrap itm={row.ce.moneyness === 'ITM'} tone="gain"><Side q={row.ce} mirror={false} onPick={() => onPick('CE', row.strike)} /></SideWrap>
                <td className={cn('px-2 py-2 text-center font-semibold', row.ce.moneyness === 'ATM' ? 'text-primary' : 'text-foreground')}>{row.strike}</td>
                <SideWrap itm={row.pe.moneyness === 'ITM'} tone="loss"><Side q={row.pe} mirror onPick={() => onPick('PE', row.strike)} /></SideWrap>
              </tr>
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** ITM shading wrapper: applies a tint to each cell of a side via CSS variable class. */
function SideWrap({ itm, tone, children }: { itm: boolean; tone: 'gain' | 'loss'; children: React.ReactNode }) {
  if (!itm) return <>{children}</>;
  return <>{Array.isArray(children) ? children : <ItmCells tone={tone}>{children}</ItmCells>}</>;
}
function ItmCells({ tone, children }: { tone: 'gain' | 'loss'; children: React.ReactNode }) {
  return <>{/* cells receive tint through the data attribute selector in fno.css */}<FragmentTint tone={tone}>{children}</FragmentTint></>;
}
function FragmentTint({ tone, children }: { tone: 'gain' | 'loss'; children: React.ReactNode }) {
  return <>{children}<td hidden data-itm={tone} /></>;
}

export default memo(OptionChainTable);
