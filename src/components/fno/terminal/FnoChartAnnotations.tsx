// What can be touched on the F&O chart: the open position and the limit-order lines.
// Marks that belong to the candles (high, low, days, countdown) are drawn by useChartAnnotations.
// Positions are recomputed whenever the chart itself redraws, via a no-op
// series primitive, so labels stay glued to their price while panning/zooming.

import { useEffect, useMemo, useRef, useState } from 'react';
import { GripVertical, X } from 'lucide-react';
import { LineStyle, type IChartApi, type IPriceLine, type ISeriesApi } from 'lightweight-charts';
import { cn } from '@/lib/utils';
import { roundToTick } from '../../../../supabase/functions/_shared/options/orders';
import { CHART_DOWN, CHART_UP } from '@/lib/fno/terminalFormat';

export interface LimitOrderLine {
  id: string;
  side: 'buy' | 'sell';
  price: number;
  lots: number;
  isAmo?: boolean;
  /** Stop-loss or target of a position instead of an order, e.g. "SL". */
  label?: string;
}

export interface ChartPositionLine {
  netLots: number;
  avgPrice: number;
  pnlLabel: string;
  profit: boolean;
  onExit?: () => void;
  exiting?: boolean;
}

interface Props {
  chart: IChartApi;
  series: ISeriesApi<'Candlestick'>;
  tickSize: number;
  orders?: LimitOrderLine[];
  onModifyLimit?: (id: string, price: number) => void;
  onCancelLimit?: (id: string) => void;
  /** Price of a limit order being prepared in the ticket; drag it to set the price. */
  draftLimit?: number | null;
  onDraftLimitChange?: (price: number) => void;
  position?: ChartPositionLine | null;
  marketOpen: boolean;
}

const DRAFT = '__draft';

export default function FnoChartAnnotations({
  chart, series, tickSize, orders, onModifyLimit, onCancelLimit,
  draftLimit, onDraftLimitChange, position, marketOpen,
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
  if (!width || !height) return <div ref={root} className="pointer-events-none absolute inset-0" />;

  /** Keeps a pill reachable when its price is outside the visible range. */
  const place = (price: number) => {
    const y = series.priceToCoordinate(price);
    if (y == null) return null;
    // Above the range: park just under the chart header.
    const top = y < 0 ? 84 : Math.min(height - 28, Math.max(4, y - 13));
    return { top, off: y < 0 ? '↑ ' : y > height ? '↓ ' : '' };
  };

  const pill = 'pointer-events-auto flex h-[26px] items-center text-[11px] font-semibold tabular-nums text-white';
  const pos = position ? place(position.avgPrice) : null;
  const draft = draftLimit != null && draftLimit > 0 ? place(priceOf(DRAFT, draftLimit)) : null;

  return (
    <div ref={root} className="pointer-events-none absolute inset-0 z-20 select-none overflow-hidden">
      <div className="absolute left-0 top-0 overflow-hidden" style={{ width, height }}>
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
                  aria-label={`${o.label ?? `${buy ? 'Buy' : 'Sell'} limit ${o.lots} lot`} at ${price.toFixed(2)}. Drag to change the price`}
                  className={cn(pill, 'cursor-ns-resize gap-1 pl-2.5 pr-1.5')}
                >
                  {at.off}{o.label ?? `${buy ? 'Buy' : 'Sell'} ${o.lots}${o.isAmo ? ' AMO' : ''}`}
                  <GripVertical className="h-3 w-3 opacity-80" aria-hidden />
                  {price.toFixed(2)}
                </button>
                {!editing && onCancelLimit && (
                  <button
                    type="button"
                    onClick={() => onCancelLimit(o.id)}
                    aria-label={o.label ? `Remove ${o.label}` : `Cancel ${buy ? 'buy' : 'sell'} limit at ${o.price.toFixed(2)}`}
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

    </div>
  );
}
