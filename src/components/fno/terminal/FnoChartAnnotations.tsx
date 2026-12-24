// Everything drawn on top of the F&O terminal candles: candle countdown,
// high/low markers, day dividers, the open position and the limit-order lines.
// Positions are recomputed whenever the chart itself redraws, via a no-op
// series primitive, so labels stay glued to their price while panning/zooming.

import { useEffect, useMemo, useRef, useState } from 'react';
import { GripVertical, X } from 'lucide-react';
import { LineStyle, type IChartApi, type IPriceLine, type ISeriesApi, type Time } from 'lightweight-charts';
import { cn } from '@/lib/utils';
import { roundToTick } from '../../../../supabase/functions/_shared/options/orders';
import { CHART_DOWN, CHART_UP, secondsToBarClose } from '@/lib/fno/terminalFormat';

export interface LimitOrderLine {
  id: string;
  side: 'buy' | 'sell';
  price: number;
  lots: number;
  isAmo?: boolean;
}

export interface ChartPositionLine {
  netLots: number;
  avgPrice: number;
  pnlLabel: string;
  profit: boolean;
  onExit?: () => void;
  exiting?: boolean;
}

interface Bar { time: number; open: number; high: number; low: number; close: number }

interface Props {
  chart: IChartApi;
  series: ISeriesApi<'Candlestick'>;
  bars: Bar[];
  intervalMinutes: number;
  marketOpen: boolean;
  tickSize: number;
  orders?: LimitOrderLine[];
  onModifyLimit?: (id: string, price: number) => void;
  onCancelLimit?: (id: string) => void;
  /** Price of a limit order being prepared in the ticket; drag it to set the price. */
  draftLimit?: number | null;
  onDraftLimitChange?: (price: number) => void;
  position?: ChartPositionLine | null;
}

const DRAFT = '__draft';
const IST_OFFSET = 19_800;
const istDay = (t: number) => Math.floor((t + IST_OFFSET) / 86_400);

export default function FnoChartAnnotations({
  chart, series, bars, intervalMinutes, marketOpen, tickSize, orders, onModifyLimit, onCancelLimit,
  draftLimit, onDraftLimitChange, position,
}: Props) {
  const root = useRef<HTMLDivElement>(null);
  const [, redraw] = useState(0);
  const [drag, setDrag] = useState<{ id: string; price: number } | null>(null);
  const [edit, setEdit] = useState<{ id: string; price: number } | null>(null);
  const [exitOpen, setExitOpen] = useState(false);

  useEffect(() => {
    let frame = 0;
    const primitive = {
      updateAllViews: () => {
        if (!frame) frame = requestAnimationFrame(() => { frame = 0; redraw(x => x + 1); });
      },
    };
    series.attachPrimitive(primitive);
    return () => {
      cancelAnimationFrame(frame);
      try { series.detachPrimitive(primitive); } catch { /* chart already removed */ }
    };
  }, [series]);

  // Candle countdown.
  const intervalSec = intervalMinutes * 60;
  const showCountdown = marketOpen && intervalMinutes < 1440 && bars.length > 0;
  useEffect(() => {
    if (!showCountdown) return;
    const id = window.setInterval(() => { if (!document.hidden) redraw(x => x + 1); }, 1000);
    return () => window.clearInterval(id);
  }, [showCountdown]);

  // Drop a pending edit once the order moved, filled or was cancelled.
  useEffect(() => {
    setEdit(e => (e && orders?.some(o => o.id === e.id && o.price !== e.price) ? e : null));
  }, [orders]);

  const priceOf = (id: string, saved: number) => (drag?.id === id ? drag.price : edit?.id === id ? edit.price : saved);

  // The lines themselves are native price lines, so the axis tag comes for free.
  const lines = useMemo(() => {
    const out: Array<{ id: string; price: number; color: string }> = (orders ?? []).map(o => ({
      id: o.id, price: priceOf(o.id, o.price), color: o.side === 'buy' ? CHART_UP : CHART_DOWN,
    }));
    if (draftLimit != null && draftLimit > 0) out.push({ id: DRAFT, price: priceOf(DRAFT, draftLimit), color: '#3B9EFF' });
    if (position) out.push({ id: '__position', price: position.avgPrice, color: position.profit ? CHART_UP : CHART_DOWN });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders, draftLimit, position, drag, edit]);

  const handles = useRef(new Map<string, IPriceLine>());
  useEffect(() => {
    const seen = new Set<string>();
    for (const l of lines) {
      seen.add(l.id);
      const existing = handles.current.get(l.id);
      if (existing) existing.applyOptions({ price: l.price, color: l.color });
      else handles.current.set(l.id, series.createPriceLine({ price: l.price, color: l.color, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: '' }));
    }
    for (const [id, h] of handles.current) {
      if (!seen.has(id)) { series.removePriceLine(h); handles.current.delete(id); }
    }
  }, [lines, series]);
  useEffect(() => {
    const map = handles.current;
    return () => {
      for (const h of map.values()) { try { series.removePriceLine(h); } catch { /* chart already removed */ } }
      map.clear();
    };
  }, [series]);

  const startDrag = (id: string, price: number) => (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ id, price });
  };
  const moveDrag = (e: React.PointerEvent) => {
    if (!drag || !root.current) return;
    const raw = series.coordinateToPrice(e.clientY - root.current.getBoundingClientRect().top);
    if (raw == null || !Number.isFinite(raw as number)) return;
    const price = Math.max(tickSize, roundToTick(raw as number, tickSize));
    if (price === drag.price) return;
    setDrag({ id: drag.id, price });
    if (drag.id === DRAFT) onDraftLimitChange?.(price);
  };
  const endDrag = (saved: number) => () => {
    if (drag && drag.id !== DRAFT && drag.price !== saved) setEdit(drag);
    setDrag(null);
  };
  const dragProps = (id: string, saved: number) => ({
    onPointerDown: startDrag(id, priceOf(id, saved)),
    onPointerMove: moveDrag,
    onPointerUp: endDrag(saved),
    onPointerCancel: () => setDrag(null),
    style: { touchAction: 'none' as const },
  });

  const width = chart.timeScale().width();
  const height = chart.panes()[0]?.getHeight() ?? 0;
  const axisWidth = chart.priceScale('right').width();
  if (!width || !height) return <div ref={root} className="pointer-events-none absolute inset-0" />;

  /** Keeps a pill reachable when its price is outside the visible range. */
  const place = (price: number) => {
    const y = series.priceToCoordinate(price);
    if (y == null) return null;
    // Above the range: park just under the chart header.
    const top = y < 0 ? 84 : Math.min(height - 28, Math.max(4, y - 13));
    return { top, off: y < 0 ? '↑ ' : y > height ? '↓ ' : '' };
  };

  // High / low of the candles on screen.
  const range = chart.timeScale().getVisibleLogicalRange();
  const from = Math.max(0, Math.ceil(range?.from ?? 0));
  const to = Math.min(bars.length - 1, Math.floor(range?.to ?? -1));
  let hi = -1, lo = -1;
  const dividers: number[] = [];
  for (let i = from; i <= to; i++) {
    if (hi < 0 || bars[i].high > bars[hi].high) hi = i;
    if (lo < 0 || bars[i].low < bars[lo].low) lo = i;
    if (intervalMinutes < 1440 && i > 0 && istDay(bars[i].time) !== istDay(bars[i - 1].time)) dividers.push(bars[i].time);
  }
  const marker = (i: number, price: number, key: string) => {
    const x = chart.timeScale().timeToCoordinate(bars[i].time as Time);
    const y = series.priceToCoordinate(price);
    if (x == null || y == null) return null;
    const left = x > width - 84;
    return (
      <div
        key={key}
        className={cn('absolute flex -translate-y-1/2 items-center text-[11px] font-medium tabular-nums text-foreground', left && 'flex-row-reverse')}
        style={left ? { right: width - x, top: y } : { left: x, top: y }}
      >
        <span className="h-px w-4 bg-foreground/60" />
        <span className="h-1.5 w-1.5 rounded-full bg-foreground" />
        <span className="px-1.5">{price.toFixed(2)}</span>
      </div>
    );
  };

  const last = bars[bars.length - 1];
  const lastY = last ? series.priceToCoordinate(last.close) : null;
  const left = showCountdown && last ? secondsToBarClose(last.time, intervalSec, Date.now() / 1000) : 0;
  const clock = left >= 3600
    ? `${Math.floor(left / 3600)}:${String(Math.floor((left % 3600) / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`
    : `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`;

  const pill = 'pointer-events-auto flex h-[26px] items-center text-[11px] font-semibold tabular-nums text-white';
  const pos = position ? place(position.avgPrice) : null;
  const draft = draftLimit != null && draftLimit > 0 ? place(priceOf(DRAFT, draftLimit)) : null;

  return (
    <div ref={root} className="pointer-events-none absolute inset-0 z-20 select-none overflow-hidden">
      <div className="absolute left-0 top-0 overflow-hidden" style={{ width, height }}>
        {dividers.length <= 6 && dividers.map(t => {
          const x = chart.timeScale().timeToCoordinate(t as Time);
          return x == null ? null : <div key={t} className="absolute inset-y-0 border-l border-dashed border-[#3B9EFF]/45" style={{ left: x }} />;
        })}
        {lo >= 0 && marker(lo, bars[lo].low, 'low')}
        {hi >= 0 && hi !== lo && marker(hi, bars[hi].high, 'high')}

        {position && pos && (
          <div className="absolute left-[16%] flex items-center gap-1.5" style={{ top: pos.top }}>
            <button
              type="button"
              onClick={() => setExitOpen(o => !o)}
              aria-expanded={exitOpen}
              aria-label={`Open position ${position.netLots} lots, profit and loss ${position.pnlLabel}`}
              className={pill}
            >
              <span className={cn('flex h-full items-center rounded-l-full px-2.5', position.netLots > 0 ? 'bg-[#089981]' : 'bg-[#F23645]')}>
                {pos.off}{position.netLots > 0 ? '+' : ''}{position.netLots} lot{Math.abs(position.netLots) === 1 ? '' : 's'}
              </span>
              <span className={cn('ml-px flex h-full items-center rounded-r-full px-2.5', position.profit ? 'bg-[#089981]' : 'bg-[#F23645]')}>{position.pnlLabel}</span>
            </button>
            {exitOpen && position.onExit && (
              <button
                type="button"
                disabled={!marketOpen || position.exiting}
                onClick={() => { setExitOpen(false); position.onExit?.(); }}
                className="pointer-events-auto h-[26px] rounded-full bg-white px-3 text-[11px] font-semibold text-black disabled:opacity-60"
              >
                {marketOpen ? 'Exit at Mkt' : 'Market closed'}
              </button>
            )}
          </div>
        )}

        {(orders ?? []).map(o => {
          const price = priceOf(o.id, o.price);
          const at = place(price);
          if (!at) return null;
          const buy = o.side === 'buy';
          const editing = edit?.id === o.id && drag?.id !== o.id;
          return (
            <div key={o.id} className="absolute left-[8%] flex items-center gap-1.5" style={{ top: at.top }}>
              <div className={cn('flex h-[26px] overflow-hidden rounded-full', buy ? 'bg-[#089981]' : 'bg-[#F23645]')}>
                <button
                  type="button"
                  {...dragProps(o.id, o.price)}
                  aria-label={`${buy ? 'Buy' : 'Sell'} limit ${o.lots} lot at ${price.toFixed(2)}. Drag to change the price`}
                  className={cn(pill, 'cursor-ns-resize gap-1 pl-2.5 pr-1.5')}
                >
                  {at.off}{buy ? 'Buy' : 'Sell'} {o.lots}{o.isAmo ? ' AMO' : ''}
                  <GripVertical className="h-3 w-3 opacity-80" aria-hidden />
                  {price.toFixed(2)}
                </button>
                {!editing && onCancelLimit && (
                  <button
                    type="button"
                    onClick={() => onCancelLimit(o.id)}
                    aria-label={`Cancel ${buy ? 'buy' : 'sell'} limit at ${o.price.toFixed(2)}`}
                    className={cn(pill, 'w-8 justify-center border-l border-black/25')}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              {editing && edit && (
                <>
                  <button
                    type="button"
                    onClick={() => onModifyLimit?.(o.id, edit.price)}
                    className="pointer-events-auto h-[26px] rounded-full bg-white px-3 text-[11px] font-semibold text-black"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setEdit(null)}
                    aria-label="Keep the old price"
                    className="pointer-events-auto flex h-[26px] w-[26px] items-center justify-center rounded-full bg-card text-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
            </div>
          );
        })}

        {draft && draftLimit != null && (
          <button
            type="button"
            {...dragProps(DRAFT, draftLimit)}
            aria-label={`Limit price ${draftLimit.toFixed(2)}. Drag to change`}
            className={cn(pill, 'absolute left-[34%] cursor-ns-resize gap-1 rounded-full bg-[#1D6FD1] px-2.5')}
            style={{ touchAction: 'none', top: draft.top }}
          >
            {draft.off}Limit
            <GripVertical className="h-3 w-3 opacity-80" aria-hidden />
            {priceOf(DRAFT, draftLimit).toFixed(2)}
          </button>
        )}
      </div>

      {showCountdown && lastY != null && lastY > 0 && lastY < height - 20 && (
        <div
          className="absolute px-1 text-[10px] font-medium leading-[14px] tabular-nums text-white"
          style={{ left: width, width: axisWidth, top: lastY + 8, paddingLeft: 9, background: last.close >= last.open ? CHART_UP : CHART_DOWN }}
          aria-hidden
        >
          {clock}
        </div>
      )}
    </div>
  );
}
