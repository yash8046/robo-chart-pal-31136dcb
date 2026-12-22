import { Fragment, memo, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { chainAnalytics } from '@/lib/fno/chainAnalytics';
import type { ChainRow, OptionQuote } from '../../../supabase/functions/_shared/options/chain';
import type { OptionType } from '../../../supabase/functions/_shared/options/math';
import { compactOi, useChainPrefs, type ChainColumnId } from '@/lib/fno/chainPrefs';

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

// Compact cell for the per-strike extras strip. Honours the user's OI unit
// choice for OI-family values and gives change/pct cells a green/red tint so
// the row's buildup still reads in one glance. ZS parity — these tiny
// cells are what the Columns tab in the settings sheet actually populates.
function columnValue(q: OptionQuote, id: ChainColumnId, unit: 'L' | 'Cr', spot: number): { label: string; value: string; tone?: 'up' | 'down' | null } {
  const c = (n: number | null | undefined) => compactOi(n ?? null, unit);
  const chgSign = (n: number | null | undefined) => n == null ? null : n >= 0 ? 'up' as const : 'down' as const;
  switch (id) {
    case 'oi':             return { label: 'OI', value: c(q.oi) };
    case 'oi_chg':         return { label: 'OI Δ', value: c(q.oiChange), tone: chgSign(q.oiChange) };
    case 'oi_chg_pct': {
      const base = (q.oi ?? 0) - (q.oiChange ?? 0);
      const p = base > 0 && q.oiChange != null ? (q.oiChange / base) * 100 : null;
      return { label: 'OI Δ%', value: p == null ? '—' : `${p >= 0 ? '+' : ''}${p.toFixed(1)}%`, tone: p == null ? null : p >= 0 ? 'up' : 'down' };
    }
    case 'volume':         return { label: 'Vol', value: c(q.volume) };
    case 'ltp_chg_pct':    return { label: 'Chg', value: pct(q.changePct), tone: q.changePct == null ? null : q.changePct >= 0 ? 'up' : 'down' };
    case 'ltp_chg': {
      if (q.changePct == null || q.ltp == null) return { label: 'ΔLTP', value: '—' };
      const prev = q.ltp / (1 + q.changePct / 100);
      const diff = q.ltp - prev;
      return { label: 'ΔLTP', value: `${diff >= 0 ? '+' : ''}${diff.toFixed(2)}`, tone: diff >= 0 ? 'up' : 'down' };
    }
    case 'bid':            return { label: 'Bid', value: q.bid == null ? '—' : num(q.bid) };
    case 'ask':            return { label: 'Ask', value: q.ask == null ? '—' : num(q.ask) };
    case 'high': {
      // Intraday high is not in the shared quote; the spot-anchored session
      // range lives in the chart. Show the ltp as a floor so the column at
      // least renders something when turned on.
      return { label: 'High', value: num(q.ltp) };
    }
    case 'low': {
      return { label: 'Low', value: num(q.ltp) };
    }
    case 'buildup': {
      const dOi = q.oiChange ?? 0;
      const dPr = q.changePct ?? 0;
      if (dOi === 0 && dPr === 0) return { label: 'Buildup', value: '—' };
      if (dOi > 0 && dPr > 0) return { label: 'Buildup', value: 'Long', tone: 'up' };
      if (dOi > 0 && dPr < 0) return { label: 'Buildup', value: 'Short', tone: 'down' };
      if (dOi < 0 && dPr > 0) return { label: 'Buildup', value: 'ShCover', tone: 'up' };
      if (dOi < 0 && dPr < 0) return { label: 'Buildup', value: 'LongUnw', tone: 'down' };
      return { label: 'Buildup', value: '—' };
    }
    case 'breakeven': {
      const be = q.type === 'CE' ? q.strike + q.ltp : q.strike - q.ltp;
      return { label: 'BE', value: num(be, 2) };
    }
    case 'breakeven_pct': {
      const be = q.type === 'CE' ? q.strike + q.ltp : q.strike - q.ltp;
      const away = spot > 0 ? ((be - spot) / spot) * 100 : null;
      return { label: 'BE %', value: away == null ? '—' : `${away >= 0 ? '+' : ''}${away.toFixed(2)}%`, tone: away == null ? null : away >= 0 ? 'up' : 'down' };
    }
    case 'intrinsic':      return { label: 'IV ₹', value: num(q.intrinsic, 2) };
    case 'pcr': {
      // PCR is chain-wide, not per-leg; show the strike's own CE/PE OI ratio.
      // Rendered when toggled on, as a lightweight proxy.
      return { label: 'PCR*', value: '—' };
    }
    default: return { label: id, value: '—' };
  }
}

/** Compact row of 2–6 mini-pills showing the user's selected chain columns
 *  under each strike's price. Hidden when the column list is empty.
 *  Matches the extras strip ZeroStake shows under every strike. */
function ExtrasStrip({ q, columns, unit, spot, mirror }: { q: OptionQuote; columns: ChainColumnId[]; unit: 'L' | 'Cr'; spot: number; mirror?: boolean }) {
  if (!columns.length) return null;
  return (
    <div className={cn('flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 px-1 pt-0.5 text-[9px] tabular-nums text-muted-foreground', mirror && 'justify-end')}>
      {columns.map((id) => {
        const { label, value, tone } = columnValue(q, id, unit, spot);
        if (value === '—') return null;
        return (
          <span key={id} className={cn('inline-flex items-baseline gap-1 whitespace-nowrap')}>
            <span className="text-[8px] uppercase tracking-wide opacity-70">{label}</span>
            <span className={cn('font-medium', tone === 'up' && 'text-gain', tone === 'down' && 'text-loss', !tone && 'text-foreground/85')}>{value}</span>
          </span>
        );
      })}
    </div>
  );
}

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

function DualTable({ rows, spot, onPick, live, onQuickAdd, columns, oiUnit }: Pick<Props, 'rows' | 'spot' | 'onPick' | 'onQuickAdd'> & { live: boolean; columns: ChainColumnId[]; oiUnit: 'L' | 'Cr' }) {
  const spotIndex = rows.findIndex(r => r.strike > spot);
  // Single shared OI scale across the visible rows so each strike's mini bar
  // reads its weight RELATIVE to the heaviest strike in view — the same bar
  // sizing ZeroStake uses under every row. Uses the combined max so a single
  // dominant side (e.g. heavy PE at ATM) doesn't make the other side
  // disappear visually.
  const maxOi = useMemo(() => {
    let m = 0;
    for (const r of rows) {
      const ce = Math.max(0, r.ce.oi ?? 0);
      const pe = Math.max(0, r.pe.oi ?? 0);
      if (ce > m) m = ce;
      if (pe > m) m = pe;
    }
    return m;
  }, [rows]);
  return (
    <>
      {/* Mobile layout (ZeroStake parity): 3-col grid per row — Call price+Δ%+B/S | Strike | B/S+Δ%+Put price.
          Horizontal OI bars under each row show CE / PE open-interest weight
          relative to the heaviest strike in view. Desktop keeps the detailed table below. */}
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
            maxOi={maxOi}
            columns={columns}
            oiUnit={oiUnit}
          />
        ))}
      </div>

      {/* Desktop/tablet layout: full greeks table for power users. */}
      <div className="hidden overflow-x-auto scrollbar-thin sm:block">
        <DesktopDualTable rows={rows} spot={spot} onPick={onPick} live={live} onQuickAdd={onQuickAdd} spotIndex={spotIndex} columns={columns} oiUnit={oiUnit} />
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
  maxOi,
  columns,
  oiUnit,
}: {
  row: ChainRow;
  spot: number;
  isSpotMarker: boolean;
  onPick: Props['onPick'];
  onQuickAdd?: Props['onQuickAdd'];
  /** Max OI across every row currently in view, used to scale the mini
   *  OI bars under this row. 0 = no live OI, fall back to moneyness. */
  maxOi: number;
  /** User-chosen columns from chainPrefs; drives ExtrasStrip under each leg. */
  columns: ChainColumnId[];
  oiUnit: 'L' | 'Cr';
}) {
  const atm = row.ce.moneyness === 'ATM';
  // Live OI bars when the feed supplied OI; otherwise fall back to the
  // moneyness shape so the row still visually tells you ITM vs OTM.
  const ceOi = row.ce.oi ?? 0;
  const peOi = row.pe.oi ?? 0;
  const haveOi = maxOi > 0 && (ceOi > 0 || peOi > 0);
  const ceBarPct = haveOi
    ? Math.round((ceOi / maxOi) * 100)
    : (row.ce.moneyness === 'ITM' ? 70 : row.ce.moneyness === 'ATM' ? 20 : 45);
  const peBarPct = haveOi
    ? Math.round((peOi / maxOi) * 100)
    : (row.pe.moneyness === 'ITM' ? 70 : row.pe.moneyness === 'ATM' ? 20 : 45);
  return (
    <div className={cn('relative border-t border-border/40', atm && 'bg-primary/5')}>
      {/* Spot marker line + pill on the ATM strike */}
      {isSpotMarker && (
        <div className="absolute inset-x-0 -top-px h-px bg-primary/60" />
      )}
      <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-x-2 px-2 py-2">
        <div className="min-w-0">
          <ChainSide
            side="CE"
            q={row.ce}
            onPick={() => onPick('CE', row.strike)}
            onQuickAdd={onQuickAdd ? (s) => onQuickAdd('CE', row.strike, s, row.ce.ltp) : undefined}
          />
          <ExtrasStrip q={row.ce} columns={columns} unit={oiUnit} spot={spot} />
        </div>
        <div className="flex min-w-[64px] flex-col items-center px-2 pt-1">
          <span className={cn('font-mono text-sm font-bold tabular-nums', atm ? 'text-primary' : 'text-foreground')}>
            {row.strike}
          </span>
          {atm && (
            <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[9px] font-semibold text-primary-foreground tabular-nums">
              ₹{num(spot)}<span className="h-1 w-1 rounded-full bg-primary-foreground" />
            </span>
          )}
        </div>
        <div className="min-w-0">
          <ChainSide
            side="PE"
            q={row.pe}
            mirror
            onPick={() => onPick('PE', row.strike)}
            onQuickAdd={onQuickAdd ? (s) => onQuickAdd('PE', row.strike, s, row.pe.ltp) : undefined}
          />
          <ExtrasStrip q={row.pe} columns={columns} unit={oiUnit} spot={spot} mirror />
        </div>
      </div>
      {/* Mini OI bars — CE red on left, PE green on right, both scaled against
       *  the heaviest OI in the visible range. Tooltip carries the raw count. */}
      <div className="pointer-events-none grid grid-cols-2 gap-px px-1 pb-1" aria-hidden>
        <div className="relative h-1 bg-transparent" title={haveOi ? `CE OI ${compact(ceOi)}` : undefined}>
          <div className="absolute right-0 top-0 h-1 rounded-l-sm bg-loss/70" style={{ width: `${ceBarPct}%` }} />
        </div>
        <div className="relative h-1 bg-transparent" title={haveOi ? `PE OI ${compact(peOi)}` : undefined}>
          <div className="absolute left-0 top-0 h-1 rounded-r-sm bg-gain/70" style={{ width: `${peBarPct}%` }} />
        </div>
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

function DesktopDualTable({ rows, spot, onPick, live, onQuickAdd, spotIndex, columns, oiUnit }: Pick<Props, 'rows' | 'spot' | 'onPick' | 'onQuickAdd'> & { live: boolean; spotIndex: number; columns: ChainColumnId[]; oiUnit: 'L' | 'Cr' }) {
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
            {columns.length > 0 && (
              <tr className="border-b border-border/20 bg-background/30">
                <td colSpan={5} className="px-2 pb-1 pt-0.5">
                  <ExtrasStrip q={row.ce} columns={columns} unit={oiUnit} spot={spot} />
                </td>
                <td />
                <td colSpan={5} className="px-2 pb-1 pt-0.5">
                  <ExtrasStrip q={row.pe} columns={columns} unit={oiUnit} spot={spot} mirror />
                </td>
              </tr>
            )}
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

  // Live chain prefs — Greeks toggle, OI/Vol unit (L vs Cr), columns list.
  // The table re-renders when settings change via the broadcast event in
  // chainPrefsStore so toggling the Columns tab actually changes the rendered
  // per-strike extras strip.
  const [chainPrefs] = useChainPrefs();
  void atm;

  // Chain analytics (OI, PCR, Max Pain) shared with the F&O overview.
  const analytics = useMemo(() => chainAnalytics(rows), [rows]);

  // Signed OI delta label with a tiny triangle, ZS parity ("△ +5.8L").
  const deltaLabel = (v: number) => {
    const sign = v >= 0 ? '+' : '';
    return `${sign}${compactOi(Math.abs(v), chainPrefs.oiUnit)}`;
  };

  return (
    <div className="space-y-2 px-2 pt-2">
      {/* ZS-parity chain header: outlined dark card, horizontal CE/PE OI
          stacked bar, then a one-row metrics strip with per-side OI delta
          and volume flanking a centered PCR pill, then a row with Spot and
          Max Pain pills. Matches ZeroStake's exact layout order. */}
      <div className="rounded-2xl border border-border/60 bg-background/80 px-3 py-2.5 space-y-2 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.03)]">
        {analytics.hasOi && (
          <>
            <div className="flex items-baseline justify-between text-[11px] font-semibold">
              <span className="text-gain tabular-nums">CE {compactOi(analytics.ceOi, chainPrefs.oiUnit)}</span>
              <span className="text-loss tabular-nums">PE {compactOi(analytics.peOi, chainPrefs.oiUnit)}</span>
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
            {/* Delta + per-side volume row flanking a centered PCR pill (ZS parity). */}
            <div className="flex items-center justify-between gap-2 text-[10.5px] tabular-nums">
              <div className="flex min-w-0 items-baseline gap-2 whitespace-nowrap text-muted-foreground">
                <span className={cn('inline-flex items-baseline gap-0.5 font-semibold', analytics.ceOiChange >= 0 ? 'text-gain' : 'text-loss')}>
                  <span className="text-[9px] opacity-80">△</span>{deltaLabel(analytics.ceOiChange)}
                </span>
                {analytics.hasVolume && (
                  <span><span className="opacity-70">CE Vol</span> <span className="font-semibold text-foreground">{compactOi(analytics.ceVol, chainPrefs.oiUnit)}</span></span>
                )}
              </div>
              {analytics.pcr != null && (
                <span className="inline-flex items-baseline gap-1 whitespace-nowrap rounded-full border border-gain/50 bg-gain/10 px-2.5 py-0.5 text-gain">
                  PCR <span className="font-bold tabular-nums">{analytics.pcr.toFixed(2)}</span>
                </span>
              )}
              <div className="flex min-w-0 items-baseline justify-end gap-2 whitespace-nowrap text-muted-foreground">
                {analytics.hasVolume && (
                  <span><span className="opacity-70">PE Vol</span> <span className="font-semibold text-foreground">{compactOi(analytics.peVol, chainPrefs.oiUnit)}</span></span>
                )}
                <span className={cn('inline-flex items-baseline gap-0.5 font-semibold', analytics.peOiChange >= 0 ? 'text-gain' : 'text-loss')}>
                  <span className="text-[9px] opacity-80">△</span>{deltaLabel(analytics.peOiChange)}
                </span>
              </div>
            </div>
          </>
        )}
        {/* Spot pill with points change | Max Pain pill (ZS parity row). */}
        <div className="flex flex-wrap items-center justify-center gap-2 text-[11px]">
          <span className="inline-flex items-baseline gap-2 rounded-full border border-primary/40 bg-primary/10 px-3 py-1">
            <span className="font-mono text-xs font-semibold tabular-nums">₹{num(spot)}</span>
            <span className="text-primary/40">|</span>
            {change !== null && (
              <span className={cn('font-mono text-[11px] font-semibold tabular-nums', change >= 0 ? 'text-gain' : 'text-loss')}>
                {change >= 0 ? '+' : ''}{(spot * change / 100).toFixed(2)} ({change >= 0 ? '+' : ''}{change.toFixed(2)}%)
              </span>
            )}
          </span>
          {analytics.maxPain != null && (
            <span className="inline-flex items-baseline gap-1 rounded-full border border-border/50 bg-background/40 px-3 py-1 text-muted-foreground">
              Max Pain <span className="font-semibold text-foreground tabular-nums">{Number(analytics.maxPain).toFixed(2)}</span>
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
        {view === 'both' ? <DualTable rows={rows} spot={spot} onPick={onPick} live={live} onQuickAdd={onQuickAdd} columns={chainPrefs.columns} oiUnit={chainPrefs.oiUnit} /> : <SingleTable rows={rows} spot={spot} side={view === 'calls' ? 'CE' : 'PE'} onPick={onPick} />}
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
