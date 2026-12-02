import { Fragment, memo, useMemo, useState } from 'react';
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
  /** ZeroStake-style inline Buy/Sell on each strike row — when provided,
   *  a B/S pair renders next to each side's LTP and adds that leg to the
   *  Quick Basket instead of opening the single-leg ticket. */
  onQuickAdd?: (type: OptionType, strike: number, side: 'buy' | 'sell', ltp: number) => void;
}

const pct = (v: number | null) => v === null ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`;
const num = (v: number, d = 2) => v.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
const compact = (v: number | null | undefined) => v === null || v === undefined ? '—' : Math.abs(v) >= 1e5 ? `${(v / 1e5).toFixed(2)}L` : Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(2)}K` : `${v}`;

// ── dual (both-sides) view ───────────────────────────────────────────────
// Model view: theta, delta, IV, change, LTP. Live view adds OI alongside LTP.
const HEAD_MODEL = ['θ', 'δ', 'IV', 'Chg', 'LTP'];
const HIDE_MODEL = ['hidden lg:table-cell', 'hidden sm:table-cell', 'hidden sm:table-cell', '', ''];
const HEAD_LIVE = ['OI', 'IV', 'Vol', 'Chg', 'LTP'];
const HIDE_LIVE = ['hidden md:table-cell', 'hidden lg:table-cell', 'hidden sm:table-cell', '', ''];

function BSPair({ onBuy, onSell }: { onBuy: () => void; onSell: () => void }) {
  return (
    <span className="ml-1.5 inline-flex items-center gap-1 align-middle">
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); onBuy(); }}
        aria-label="Add Buy to basket"
        className="grid h-6 w-6 place-items-center rounded-md border border-gain/40 bg-gain/10 text-[10px] font-bold text-gain active:scale-95"
      >B</button>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); onSell(); }}
        aria-label="Add Sell to basket"
        className="grid h-6 w-6 place-items-center rounded-md border border-loss/40 bg-loss/10 text-[10px] font-bold text-loss active:scale-95"
      >S</button>
    </span>
  );
}

function DualSide({ q, mirror, onPick, live, onQuickAdd }: { q: OptionQuote; mirror: boolean; onPick: () => void; live: boolean; onQuickAdd?: (side: 'buy' | 'sell') => void }) {
  const tint = q.moneyness === 'ITM' ? (q.type === 'CE' ? 'bg-gain/5' : 'bg-loss/5') : '';
  const cells = live ? [
    <td key="oi" className={cn(HIDE_LIVE[0], 'px-2 py-2 text-right text-muted-foreground', tint)}>{compact(q.oi)}</td>,
    <td key="iv" className={cn(HIDE_LIVE[1], 'px-2 py-2 text-right text-muted-foreground', tint)}>{(q.iv * 100).toFixed(1)}</td>,
    <td key="vol" className={cn(HIDE_LIVE[2], 'px-2 py-2 text-right text-muted-foreground', tint)}>{compact(q.volume)}</td>,
    <td key="c" className={cn('px-2 py-2 text-right', tint, q.changePct === null ? 'text-muted-foreground' : q.changePct >= 0 ? 'text-gain' : 'text-loss')}>{pct(q.changePct)}</td>,
    <td key="l" className={cn('p-0 text-right', tint)}>
      <span className="flex min-h-11 items-center justify-end gap-0 px-2">
        <Button variant="ghost" type="button" onClick={onPick} aria-label={`Trade ${q.strike} ${q.type} at ${num(q.ltp)}`} className="min-h-9 px-2 font-mono font-semibold text-foreground hover:bg-primary/10 focus-visible:bg-primary/10 focus-visible:outline-none">{num(q.ltp)}</Button>
        {onQuickAdd && <BSPair onBuy={() => onQuickAdd('buy')} onSell={() => onQuickAdd('sell')} />}
      </span>
    </td>,
  ] : [
    <td key="th" className={cn(HIDE_MODEL[0], 'px-2 py-2 text-right text-muted-foreground', tint)}>{num(q.theta)}</td>,
    <td key="d" className={cn(HIDE_MODEL[1], 'px-2 py-2 text-right text-muted-foreground', tint)}>{q.delta.toFixed(2)}</td>,
    <td key="iv" className={cn(HIDE_MODEL[2], 'px-2 py-2 text-right text-muted-foreground', tint)}>{(q.iv * 100).toFixed(1)}</td>,
    <td key="c" className={cn('px-2 py-2 text-right', tint, q.changePct === null ? 'text-muted-foreground' : q.changePct >= 0 ? 'text-gain' : 'text-loss')}>{pct(q.changePct)}</td>,
    <td key="l" className={cn('p-0 text-right', tint)}>
      <span className="flex min-h-11 items-center justify-end gap-0 px-2">
        <Button variant="ghost" type="button" onClick={onPick} aria-label={`Trade ${q.strike} ${q.type} at ${num(q.ltp)}`} className="min-h-9 px-2 font-mono font-semibold text-foreground hover:bg-primary/10 focus-visible:bg-primary/10 focus-visible:outline-none">{num(q.ltp)}</Button>
        {onQuickAdd && <BSPair onBuy={() => onQuickAdd('buy')} onSell={() => onQuickAdd('sell')} />}
      </span>
    </td>,
  ];
  return <>{mirror ? [...cells].reverse() : cells}</>;
}

function DualTable({ rows, spot, onPick, live, onQuickAdd }: Pick<Props, 'rows' | 'spot' | 'onPick' | 'onQuickAdd'> & { live: boolean }) {
  const spotIndex = rows.findIndex(r => r.strike > spot);
  return (
    <>
      {/* Mobile layout (ZeroStake parity): 3-col grid per row — Call price+Δ%+B/S | Strike | B/S+Δ%+Put price.
          Horizontal moneyness bars between rows visualise distance from ATM. Desktop keeps the detailed table below. */}
      <div className="sm:hidden">
        <div className="grid grid-cols-[1fr_auto_1fr] items-stretch gap-x-1 px-2 py-2 text-[10px] uppercase tracking-wider text-muted-foreground">
          <span className="text-left">Call price</span>
          <span className="px-6 text-center">Strike</span>
          <span className="text-right">Put price</span>
        </div>
        {rows.map((row, i) => (
          <MobileChainRow
            key={row.strike}
            row={row}
            spot={spot}
            isSpotMarker={i === spotIndex}
            onPick={onPick}
            onQuickAdd={onQuickAdd}
          />
        ))}
      </div>

      {/* Desktop/tablet layout: full greeks table for power users. */}
      <div className="hidden overflow-x-auto scrollbar-thin sm:block">
        <DesktopDualTable rows={rows} spot={spot} onPick={onPick} live={live} onQuickAdd={onQuickAdd} spotIndex={spotIndex} />
      </div>
    </>
  );
}

function MobileChainRow({
  row,
  spot,
  isSpotMarker,
  onPick,
  onQuickAdd,
}: {
  row: ChainRow;
  spot: number;
  isSpotMarker: boolean;
  onPick: Props['onPick'];
  onQuickAdd?: Props['onQuickAdd'];
}) {
  const atm = row.ce.moneyness === 'ATM';
  // Moneyness-distance bar visuals: CE side is red when far OTM (call unlikely
  // to profit), green when ITM. PE opposite. Short bar = close to ATM.
  const ceBarPct = row.ce.moneyness === 'ITM' ? 70 : row.ce.moneyness === 'ATM' ? 20 : 45;
  const peBarPct = row.pe.moneyness === 'ITM' ? 70 : row.pe.moneyness === 'ATM' ? 20 : 45;
  return (
    <div className={cn('relative border-t border-border/40', atm && 'bg-primary/5')}>
      {/* Spot marker line + pill on the ATM strike */}
      {isSpotMarker && (
        <div className="absolute inset-x-0 -top-px h-px bg-primary/60" />
      )}
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-x-2 px-2 py-2">
        <ChainSide
          side="CE"
          q={row.ce}
          onPick={() => onPick('CE', row.strike)}
          onQuickAdd={onQuickAdd ? (s) => onQuickAdd('CE', row.strike, s, row.ce.ltp) : undefined}
        />
        <div className="flex min-w-[64px] flex-col items-center px-2">
          <span className={cn('font-mono text-sm font-bold tabular-nums', atm ? 'text-primary' : 'text-foreground')}>
            {row.strike}
          </span>
          {atm && (
            <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[9px] font-semibold text-primary-foreground tabular-nums">
              ₹{num(spot)}<span className="h-1 w-1 rounded-full bg-primary-foreground" />
            </span>
          )}
        </div>
        <ChainSide
          side="PE"
          q={row.pe}
          mirror
          onPick={() => onPick('PE', row.strike)}
          onQuickAdd={onQuickAdd ? (s) => onQuickAdd('PE', row.strike, s, row.pe.ltp) : undefined}
        />
      </div>
      {/* Moneyness distance bars (CE red on left when OTM, PE green on right) */}
      <div className="pointer-events-none grid grid-cols-2 gap-px pb-px opacity-70">
        <div className="relative h-0.5 bg-transparent"><div className="absolute right-0 top-0 h-0.5 bg-loss/60" style={{ width: `${ceBarPct}%` }} /></div>
        <div className="relative h-0.5 bg-transparent"><div className="absolute left-0 top-0 h-0.5 bg-gain/60" style={{ width: `${peBarPct}%` }} /></div>
      </div>
    </div>
  );
}

function ChainSide({ side, q, mirror, onPick, onQuickAdd }: { side: 'CE' | 'PE'; q: OptionQuote; mirror?: boolean; onPick: () => void; onQuickAdd?: (side: 'buy' | 'sell') => void }) {
  const colorChange = q.changePct === null ? 'text-muted-foreground' : q.changePct >= 0 ? 'text-gain' : 'text-loss';
  const price = (
    <button
      type="button"
      onClick={onPick}
      aria-label={`Trade ${q.strike} ${side} at ${num(q.ltp)}`}
      className={cn('min-w-0 min-h-11 px-1 text-left font-mono tabular-nums active:scale-[0.98]', mirror && 'text-right')}
    >
      <span className="block truncate text-sm font-bold text-foreground">₹{num(q.ltp)}</span>
      <span className={cn('block truncate text-[10px] font-semibold', colorChange)}>
        {q.changePct === null ? '—' : `${q.changePct >= 0 ? '+' : ''}${q.changePct.toFixed(2)}%`}
      </span>
    </button>
  );
  const bs = onQuickAdd && <BSPair onBuy={() => onQuickAdd('buy')} onSell={() => onQuickAdd('sell')} />;
  return (
    <div className={cn('flex items-center gap-1', mirror && 'flex-row-reverse')}>
      {price}
      {bs}
    </div>
  );
}

function DesktopDualTable({ rows, spot, onPick, live, onQuickAdd, spotIndex }: Pick<Props, 'rows' | 'spot' | 'onPick' | 'onQuickAdd'> & { live: boolean; spotIndex: number }) {
  const head = live ? HEAD_LIVE : HEAD_MODEL;
  const hide = live ? HIDE_LIVE : HIDE_MODEL;
  return (
    <table className="w-full min-w-[340px] border-collapse font-mono text-xs tabular-nums">
      <thead className="sticky top-0 z-10 glass-surface text-[10px] uppercase tracking-wide text-muted-foreground">
        <tr><th colSpan={5} className="px-2 py-1 text-left font-semibold text-gain">Calls</th><th className="px-2 py-1" /><th colSpan={5} className="px-2 py-1 text-right font-semibold text-loss">Puts</th></tr>
        <tr>{head.map((h, i) => <th key={`c${h}`} className={cn('px-2 py-1 text-right font-medium', hide[i])}>{h}</th>)}<th className="px-2 py-1 text-center font-medium">Strike</th>{[...head].reverse().map((h, i) => <th key={`p${h}`} className={cn('px-2 py-1 text-right font-medium', hide[4 - i])}>{h}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <Fragment key={row.strike}>
            <tr className={cn('border-b border-border/40', row.ce.moneyness === 'ATM' && 'bg-primary/10', i === spotIndex && 'border-t-2 border-t-primary')}>
              <DualSide q={row.ce} mirror={false} live={live} onPick={() => onPick('CE', row.strike)} onQuickAdd={onQuickAdd ? (side) => onQuickAdd('CE', row.strike, side, row.ce.ltp) : undefined} />
              <td className={cn('relative px-2 py-2 text-center font-semibold', row.ce.moneyness === 'ATM' ? 'text-primary' : 'text-foreground')}>{i === spotIndex && <span aria-label={`Spot ${num(spot)}`} className="absolute left-1/2 top-0 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full bg-primary px-2 py-0.5 text-[9px] font-semibold text-primary-foreground">Spot {num(spot)}</span>}{row.strike}</td>
              <DualSide q={row.pe} mirror live={live} onPick={() => onPick('PE', row.strike)} onQuickAdd={onQuickAdd ? (side) => onQuickAdd('PE', row.strike, side, row.pe.ltp) : undefined} />
            </tr>
          </Fragment>
        ))}
      </tbody>
    </table>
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

function OptionChainTable({ rows, spot, onPick, change = null, iv = null, source = 'model', sourceMessage, onQuickAdd }: Props) {
  const [view, setView] = useState<ChainView>('both');
  const atm = rows.find(r => r.ce.moneyness === 'ATM')?.strike ?? null;
  const views: { id: ChainView; label: string }[] = [{ id: 'calls', label: 'Calls' }, { id: 'both', label: 'Both' }, { id: 'puts', label: 'Puts' }];
  const live = source === 'live';

  // ── Chain analytics (OI, PCR, Max Pain) from the loaded rows ──
  // When the feed carries OI (live path), compute the ZeroStake header strip:
  // CE/PE OI totals, PCR, and Max Pain (strike with the minimum writer loss).
  const analytics = useMemo(() => {
    let ceOi = 0, peOi = 0;
    for (const r of rows) { ceOi += r.ce.oi ?? 0; peOi += r.pe.oi ?? 0; }
    const hasOi = ceOi > 0 || peOi > 0;
    const pcr = hasOi && ceOi > 0 ? peOi / ceOi : null;
    // Max Pain — classic simplification: strike that minimises total writer pain
    // = sum over strikes of (max(S*-Kᵢ,0)·CE_oi(Kᵢ) + max(Kᵢ-S*,0)·PE_oi(Kᵢ))
    let maxPain: number | null = null;
    if (hasOi) {
      let best = Infinity;
      for (const candidate of rows) {
        let pain = 0;
        for (const k of rows) {
          const ceOi = k.ce.oi ?? 0;
          const peOi = k.pe.oi ?? 0;
          pain += Math.max(0, candidate.strike - k.strike) * ceOi;
          pain += Math.max(0, k.strike - candidate.strike) * peOi;
        }
        if (pain < best) { best = pain; maxPain = candidate.strike; }
      }
    }
    return { ceOi, peOi, pcr, maxPain, hasOi };
  }, [rows]);

  return (
    <div className="space-y-2 px-2 pt-2">
      {/* ZS-style header strip: CE OI ━━━━━ PE OI stacked bar + PCR / Max Pain / Spot pills */}
      <div className="glass-card space-y-2 rounded-xl px-3 py-2.5">
        {analytics.hasOi && (
          <>
            <div className="flex items-baseline justify-between text-[10px] font-medium">
              <span className="text-gain tabular-nums">CE {compact(analytics.ceOi)}</span>
              <span className="text-loss tabular-nums">PE {compact(analytics.peOi)}</span>
            </div>
            <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted/40">
              {(() => {
                const total = analytics.ceOi + analytics.peOi;
                const cePct = total > 0 ? (analytics.ceOi / total) * 100 : 50;
                return (
                  <>
                    <div className="bg-gain" style={{ width: `${cePct}%` }} />
                    <div className="bg-loss" style={{ width: `${100 - cePct}%` }} />
                  </>
                );
              })()}
            </div>
          </>
        )}
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          {/* Spot pill */}
          <span className="inline-flex items-baseline gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-2.5 py-1">
            <span className="font-mono text-xs font-semibold tabular-nums">₹{num(spot)}</span>
            {change !== null && (
              <span className={cn('font-mono text-[10px] font-medium', change >= 0 ? 'text-gain' : 'text-loss')}>
                {change >= 0 ? '+' : ''}{change.toFixed(2)}%
              </span>
            )}
          </span>
          {analytics.pcr != null && (
            <span className="inline-flex items-baseline gap-1 rounded-full border border-border/50 bg-background/40 px-2.5 py-1 text-muted-foreground">
              PCR <span className="font-semibold text-foreground tabular-nums">{analytics.pcr.toFixed(2)}</span>
            </span>
          )}
          {analytics.maxPain != null && (
            <span className="inline-flex items-baseline gap-1 rounded-full border border-border/50 bg-background/40 px-2.5 py-1 text-muted-foreground">
              Max Pain <span className="font-semibold text-foreground tabular-nums">{analytics.maxPain}</span>
            </span>
          )}
          {iv !== null && (
            <span className="ml-auto text-muted-foreground">IV <span className="font-semibold text-foreground">{(iv * 100).toFixed(1)}%</span></span>
          )}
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
        {view === 'both' ? <DualTable rows={rows} spot={spot} onPick={onPick} live={live} onQuickAdd={onQuickAdd} /> : <SingleTable rows={rows} spot={spot} side={view === 'calls' ? 'CE' : 'PE'} onPick={onPick} />}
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
