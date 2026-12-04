// Mobile-first option chain. Prioritizes Strike + both LTP cells in the
// default row and reveals IV/OI/volume/Greeks on tap. No horizontal scroll;
// the row fits a 320 px viewport.

import { memo, useState } from 'react';
import { ChevronDown, Info } from 'lucide-react';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import type { ChainRow, OptionQuote } from '../../../../supabase/functions/_shared/options/chain';
import type { OptionType } from '../../../../supabase/functions/_shared/options/math';
import { FnoExplainButton } from '@/components/fno/FnoAiInsight';

type ChainView = 'both' | 'calls' | 'puts';

interface Props {
  rows: ChainRow[];
  spot: number;
  change: number | null;
  iv: number | null;
  source: 'live' | 'model' | 'unavailable';
  sourceMessage?: string;
  expiry: string;
  symbol: string;
  onPick: (type: OptionType, strike: number) => void;
  onInspect: (type: OptionType, strike: number) => void;
}

const pct = (v: number | null) => (v === null ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`);
const num = (v: number, d = 2) => v.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
const compact = (v: number | null | undefined) =>
  v === null || v === undefined
    ? '—'
    : Math.abs(v) >= 1e5
    ? `${(v / 1e5).toFixed(2)}L`
    : Math.abs(v) >= 1000
    ? `${(v / 1000).toFixed(2)}K`
    : `${v}`;

function FnoMobileChain({ rows, spot, change, iv, source, sourceMessage, expiry, symbol, onPick, onInspect }: Props) {
  const [view, setView] = useState<ChainView>('both');
  const [detail, setDetail] = useState<{ row: ChainRow; side: OptionType } | null>(null);
  const atm = rows.find(r => r.ce.moneyness === 'ATM')?.strike ?? null;
  const live = source === 'live';
  const spotIndex = rows.findIndex(r => r.strike > spot);

  return (
    <div className="space-y-2 px-3 pt-3">
      {/* Summary card — spot, change, ATM, IV, status */}
      <div className="rounded-2xl border border-border/40 bg-card/50 p-3">
        <div className="flex items-baseline gap-2">
          <span className="font-mono text-xl font-bold tabular-nums">{num(spot)}</span>
          {change !== null && (
            <span className={cn('font-mono text-xs font-semibold', change >= 0 ? 'text-gain' : 'text-loss')}>
              {change >= 0 ? '+' : ''}{change.toFixed(2)}%
            </span>
          )}
        </div>
        <div className="mt-1.5 flex items-center gap-4 text-[10px] uppercase tracking-wider text-muted-foreground">
          {atm !== null && (
            <span>
              ATM <span className="font-mono text-xs font-bold text-foreground">{atm}</span>
            </span>
          )}
          {iv !== null && (
            <span>
              IV <span className="font-mono text-xs font-bold text-foreground">{(iv * 100).toFixed(1)}%</span>
            </span>
          )}
          <span className="ml-auto text-[9px]">{live ? `Live · ${rows.length} strikes` : source === 'unavailable' ? 'Feed offline' : 'Model'}</span>
        </div>
      </div>

      {/* AI explain */}
      {expiry && (
        <FnoExplainButton label="Explain this chain" payload={{ mode: 'chain', symbol, expiry }} />
      )}

      {/* View segmented control */}
      <div className="flex rounded-full bg-card/40 p-1">
        {(['calls', 'both', 'puts'] as const).map(v => (
          <button
            key={v}
            type="button"
            onClick={() => setView(v)}
            aria-pressed={view === v}
            className={cn(
              'min-h-9 flex-1 rounded-full text-xs font-semibold capitalize transition-colors',
              view === v ? 'bg-primary/20 text-primary' : 'text-muted-foreground',
            )}
          >
            {v}
          </button>
        ))}
      </div>

      {/* Chain rows */}
      <div className="overflow-hidden rounded-2xl border border-border/40 bg-card/30">
        {/* Column header */}
        <div
          className={cn(
            'grid items-center gap-1 border-b border-border/30 bg-muted/20 px-2 py-1.5 text-[9px] font-semibold uppercase tracking-wider text-muted-foreground',
            view === 'both' ? 'grid-cols-[1fr_72px_1fr]' : 'grid-cols-[1fr_1fr_1fr]',
          )}
        >
          {view === 'both' ? (
            <>
              <span className="text-left">Call LTP</span>
              <span className="text-center">Strike</span>
              <span className="text-right">Put LTP</span>
            </>
          ) : view === 'calls' ? (
            <>
              <span className="text-left">Strike</span>
              <span className="text-center">LTP</span>
              <span className="text-right">Chg</span>
            </>
          ) : (
            <>
              <span className="text-left">Strike</span>
              <span className="text-center">LTP</span>
              <span className="text-right">Chg</span>
            </>
          )}
        </div>

        {rows.length === 0 && (
          <p className="p-4 text-center text-xs text-muted-foreground">
            {sourceMessage ?? 'No strikes to display for this expiry.'}
          </p>
        )}

        {view === 'both' ? (
          <ul className="divide-y divide-border/30">
            {rows.map((row, i) => (
              <BothRow
                key={row.strike}
                row={row}
                spot={spot}
                isSpotBoundary={i === spotIndex}
                onPickCall={() => onInspect('CE', row.strike)}
                onPickPut={() => onInspect('PE', row.strike)}
                onDetailCall={() => setDetail({ row, side: 'CE' })}
                onDetailPut={() => setDetail({ row, side: 'PE' })}
              />
            ))}
          </ul>
        ) : (
          <ul className="divide-y divide-border/30">
            {rows.map((row, i) => (
              <SingleRow
                key={row.strike}
                row={row}
                side={view === 'calls' ? 'CE' : 'PE'}
                isSpotBoundary={i === spotIndex}
                onPick={() => onInspect(view === 'calls' ? 'CE' : 'PE', row.strike)}
                onDetail={() => setDetail({ row, side: view === 'calls' ? 'CE' : 'PE' })}
              />
            ))}
          </ul>
        )}
      </div>

      <p className="px-1 py-2 text-[10px] leading-snug text-muted-foreground">
        {live
          ? 'Live LTP / OI / IV from the provider. Greeks are Black-Scholes using the live IV. Fills execute at the server model price.'
          : source === 'unavailable'
          ? sourceMessage ?? 'Live feed unavailable — showing Black-Scholes model values.'
          : 'Premiums are Black-Scholes model values. OI and PCR need a licensed feed.'}
      </p>

      {/* Detailed Greeks remain available from the strike; price taps open quick actions. */}
      <Sheet open={!!detail} onOpenChange={o => !o && setDetail(null)}>
        <SheetContent side="bottom" className="z-[200] rounded-t-3xl border-t border-border/40 px-0">
          {detail && (
            <OptionDetail
              row={detail.row}
              side={detail.side}
              live={live}
              onTrade={() => {
                onPick(detail.side, detail.row.strike);
                setDetail(null);
              }}
            />
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function BothRow({
  row,
  spot,
  isSpotBoundary,
  onPickCall,
  onPickPut,
  onDetailCall,
  onDetailPut,
}: {
  row: ChainRow;
  spot: number;
  isSpotBoundary: boolean;
  onPickCall: () => void;
  onPickPut: () => void;
  onDetailCall: () => void;
  onDetailPut: () => void;
}) {
  const isAtm = row.ce.moneyness === 'ATM';
  const ceItm = row.ce.moneyness === 'ITM';
  const peItm = row.pe.moneyness === 'ITM';
  return (
    <li className={cn('relative', isAtm && 'bg-primary/5', isSpotBoundary && 'border-t-2 border-t-primary/60')}>
      {isSpotBoundary && (
        <span
          aria-label={`Spot ${num(spot)}`}
          className="pointer-events-none absolute left-1/2 top-0 z-[1] -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full bg-primary px-2 py-0.5 text-[9px] font-semibold text-primary-foreground"
        >
          Spot {num(spot)}
        </span>
      )}
      <div className="grid grid-cols-[1fr_72px_1fr] items-stretch">
        {/* Call */}
        <button
          type="button"
          onClick={onPickCall}
          aria-label={`Open ${row.strike} CE quick actions`}
          onContextMenu={e => {
            e.preventDefault();
            onDetailCall();
          }}
          className={cn(
            'flex min-h-14 flex-col items-start justify-center gap-0.5 px-3 py-2 text-left transition-colors active:bg-primary/10',
            ceItm && 'bg-gain/5',
          )}
        >
          <span className="font-mono text-sm font-bold tabular-nums text-foreground">{num(row.ce.ltp)}</span>
          <span
            className={cn(
              'font-mono text-[10px] tabular-nums',
              row.ce.changePct === null ? 'text-muted-foreground' : row.ce.changePct >= 0 ? 'text-gain' : 'text-loss',
            )}
          >
            {pct(row.ce.changePct)}
          </span>
        </button>
        {/* Strike */}
        <button
          type="button"
          onClick={onDetailCall}
          className={cn(
            'flex min-h-14 flex-col items-center justify-center border-x border-border/30 px-1 font-mono text-sm font-bold',
            isAtm ? 'text-primary' : 'text-foreground',
          )}
        >
          {row.strike}
          <span className="text-[8px] uppercase tracking-wider text-muted-foreground/70">
            {row.ce.moneyness === 'ATM' ? 'ATM' : ''}
          </span>
        </button>
        {/* Put */}
        <button
          type="button"
          onClick={onPickPut}
          aria-label={`Open ${row.strike} PE quick actions`}
          onContextMenu={e => {
            e.preventDefault();
            onDetailPut();
          }}
          className={cn(
            'flex min-h-14 flex-col items-end justify-center gap-0.5 px-3 py-2 text-right transition-colors active:bg-primary/10',
            peItm && 'bg-loss/5',
          )}
        >
          <span className="font-mono text-sm font-bold tabular-nums text-foreground">{num(row.pe.ltp)}</span>
          <span
            className={cn(
              'font-mono text-[10px] tabular-nums',
              row.pe.changePct === null ? 'text-muted-foreground' : row.pe.changePct >= 0 ? 'text-gain' : 'text-loss',
            )}
          >
            {pct(row.pe.changePct)}
          </span>
        </button>
      </div>
    </li>
  );
}

function SingleRow({
  row,
  side,
  isSpotBoundary,
  onPick,
  onDetail,
}: {
  row: ChainRow;
  side: OptionType;
  isSpotBoundary: boolean;
  onPick: () => void;
  onDetail: () => void;
}) {
  const q = side === 'CE' ? row.ce : row.pe;
  const isAtm = q.moneyness === 'ATM';
  const itm = q.moneyness === 'ITM';
  return (
    <li
      className={cn(
        'relative grid grid-cols-[1fr_1fr_1fr] items-center',
        isAtm && 'bg-primary/5',
        itm && (side === 'CE' ? 'bg-gain/5' : 'bg-loss/5'),
        isSpotBoundary && 'border-t-2 border-t-primary/60',
      )}
    >
      <button
        type="button"
        onClick={onDetail}
        className="flex min-h-14 flex-col items-start justify-center gap-0.5 px-3 py-2 text-left"
      >
        <span className={cn('font-mono text-sm font-bold', isAtm ? 'text-primary' : 'text-foreground')}>
          {row.strike}
        </span>
        <span className="text-[9px] uppercase tracking-wider text-muted-foreground">{q.moneyness}</span>
      </button>
      <button
        type="button"
        onClick={onPick}
        className="flex min-h-14 items-center justify-center font-mono text-sm font-bold tabular-nums text-foreground active:bg-primary/10"
      >
        {num(q.ltp)}
      </button>
      <span
        className={cn(
          'flex min-h-14 items-center justify-end px-3 text-right font-mono text-xs tabular-nums',
          q.changePct === null ? 'text-muted-foreground' : q.changePct >= 0 ? 'text-gain' : 'text-loss',
        )}
      >
        {pct(q.changePct)}
      </span>
    </li>
  );
}

function OptionDetail({
  row,
  side,
  live,
  onTrade,
}: {
  row: ChainRow;
  side: OptionType;
  live: boolean;
  onTrade: () => void;
}) {
  const q = side === 'CE' ? row.ce : row.pe;
  const tone = side === 'CE' ? 'text-gain' : 'text-loss';
  return (
    <div className="px-5 pb-6">
      <SheetHeader className="pb-3">
        <SheetTitle className="flex items-center justify-between gap-2">
          <span>
            <span className={cn('font-mono', tone)}>{side}</span> · Strike{' '}
            <span className="font-mono">{row.strike}</span>
          </span>
          <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-primary">
            {q.moneyness}
          </span>
        </SheetTitle>
      </SheetHeader>
      <div className="mb-4 flex items-baseline gap-2">
        <span className="font-mono text-3xl font-bold tabular-nums">{num(q.ltp)}</span>
        {q.changePct !== null && (
          <span className={cn('font-mono text-sm font-semibold', q.changePct >= 0 ? 'text-gain' : 'text-loss')}>
            {pct(q.changePct)}
          </span>
        )}
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Metric label="IV" value={`${(q.iv * 100).toFixed(1)}%`} />
        <Metric label="Delta" value={q.delta.toFixed(2)} />
        <Metric label="Theta" value={q.theta.toFixed(2)} />
        {live && <Metric label="OI" value={compact(q.oi)} />}
        {live && <Metric label="Volume" value={compact(q.volume)} />}
        <Metric label="Moneyness" value={q.moneyness} />
      </div>
      <button
        type="button"
        onClick={onTrade}
        className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-primary text-sm font-bold text-primary-foreground active:scale-[0.98] transition-transform"
      >
        Trade {side} {row.strike}
      </button>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-card/60 p-2.5">
      <p className="text-[9px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-foreground">{value}</p>
    </div>
  );
}

export default memo(FnoMobileChain);
