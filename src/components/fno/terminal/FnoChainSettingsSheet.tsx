// Option-chain settings (ZeroStake parity).
//   Layout tab:  Greeks switch, Strikes, Zoom, Expiry.
//   Columns tab: drag to reorder, switch on or off, L / Cr unit, Reset.
// Everything is written to chainPrefsStore, so the chain behind the sheet updates live.

import { useRef, useState, type PointerEvent } from 'react';
import { ChevronDown, GripVertical, Sigma } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import { Slider } from '@/components/ui/slider';
import { cn } from '@/lib/utils';
import {
  CHAIN_COLUMN_CATALOG, STRIKES_MAX, STRIKES_MIN, ZOOM_MAX, ZOOM_MIN,
  chainPrefsStore, moveColumn, useChainPrefs, type ChainColumnId,
} from '@/lib/fno/chainPrefs';
import { fmtExpiry } from '@/lib/fno/api';
import { daysToExpiry } from '@/lib/fno/explore';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** ISO expiry (YYYY-MM-DD) shown on the Expiry row. */
  expiry?: string;
  /** Opens the expiry picker; the row is hidden without it. */
  onPickExpiry?: () => void;
}

type Tab = 'layout' | 'columns';
const ROW_H = 60;
const LABEL = new Map(CHAIN_COLUMN_CATALOG.map(c => [c.id, c]));

export default function FnoChainSettingsSheet({ open, onOpenChange, expiry, onPickExpiry }: Props) {
  const [tab, setTab] = useState<Tab>('layout');
  const [prefs, setPrefs] = useChainPrefs();

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="z-[220] flex h-[54dvh] max-h-[640px] min-h-[min(400px,85dvh)] flex-col gap-0 rounded-t-[28px] border-t border-border/50 bg-background p-0 sm:mx-auto sm:max-w-lg">
        <SheetHeader className="px-5 pb-3 pt-5 text-left">
          <SheetTitle className="text-lg">Option chain settings</SheetTitle>
          <SheetDescription className="sr-only">Choose the layout and the columns of the option chain.</SheetDescription>
        </SheetHeader>

        <div className="px-5 pb-3">
          <div className="flex rounded-full bg-foreground/[0.07] p-1" role="group" aria-label="Settings section">
            {(['layout', 'columns'] as const).map(t => (
              <button key={t} type="button" onClick={() => setTab(t)} aria-pressed={tab === t} className={cn('min-h-10 flex-1 rounded-full text-[13px] font-semibold capitalize transition-colors', tab === t ? 'bg-foreground/15 text-foreground' : 'text-muted-foreground')}>{t}</button>
            ))}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[calc(var(--app-safe-area-inset-bottom)+20px)]">
          {tab === 'layout' ? (
            <div className="space-y-3">
              <label className="flex min-h-14 items-center gap-3 rounded-2xl bg-foreground/[0.05] px-4">
                <Sigma className="h-5 w-5 text-primary" />
                <span className="flex-1 text-sm font-semibold">Greeks<span className="block text-[11px] font-normal text-muted-foreground">Delta, gamma, IV and more</span></span>
                <Switch checked={prefs.greeks} onCheckedChange={greeks => setPrefs({ greeks })} aria-label="Greeks" />
              </label>
              <SliderRow
                label="Strikes" value={prefs.strikes} min={STRIKES_MIN} max={STRIKES_MAX} step={1} shown={`±${prefs.strikes}`}
                onChange={strikes => setPrefs({ strikes })} action="Max" actionValue={STRIKES_MAX}
              />
              <SliderRow
                label="Zoom" value={prefs.zoom} min={ZOOM_MIN} max={ZOOM_MAX} step={5} shown={`${prefs.zoom}%`}
                onChange={zoom => setPrefs({ zoom })} action="100%" actionValue={100}
              />
              {onPickExpiry && (
                <button type="button" onClick={() => { onOpenChange(false); onPickExpiry(); }} className="flex min-h-14 w-full items-center justify-between rounded-2xl bg-foreground/[0.05] px-4 text-left text-sm font-semibold">
                  Expiry
                  <span className="flex items-center gap-1 text-muted-foreground">{expiry ? `${fmtExpiry(expiry)} (${daysToExpiry(expiry)}d)` : 'Choose'}<ChevronDown className="h-4 w-4" /></span>
                </button>
              )}
            </div>
          ) : (
            <Columns />
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function SliderRow({ label, value, min, max, step, shown, onChange, action, actionValue }: {
  label: string; value: number; min: number; max: number; step: number; shown: string; onChange: (v: number) => void; action: string; actionValue: number;
}) {
  return (
    <div className="rounded-2xl bg-foreground/[0.05] px-4 py-3">
      <div className="flex items-baseline justify-between text-sm font-semibold"><span>{label}</span><span className="tabular-nums text-muted-foreground">{shown}</span></div>
      <div className="mt-1 flex items-center gap-4">
        <Slider min={min} max={max} step={step} value={[value]} onValueChange={([v]) => { if (typeof v === 'number') onChange(v); }} aria-label={label} className="flex-1 py-3" />
        <button type="button" onClick={() => onChange(actionValue)} aria-pressed={value === actionValue} className={cn('min-h-9 min-w-14 rounded-full px-3 text-xs font-semibold', value === actionValue ? 'bg-primary/15 text-primary' : 'bg-foreground/[0.08] text-foreground')}>{action}</button>
      </div>
    </div>
  );
}

/** Rows have a fixed height, so the drop position is plain arithmetic on the finger's travel. */
function Columns() {
  const [prefs] = useChainPrefs();
  const [drag, setDrag] = useState<{ id: ChainColumnId; from: number; dy: number } | null>(null);
  const startY = useRef(0);
  const last = prefs.order.length - 1;
  const target = drag ? Math.max(0, Math.min(last, drag.from + Math.round(drag.dy / ROW_H))) : -1;

  const down = (id: ChainColumnId, from: number) => (e: PointerEvent<HTMLButtonElement>) => {
    startY.current = e.clientY;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ id, from, dy: 0 });
  };
  const move = (e: PointerEvent) => { if (drag) setDrag({ ...drag, dy: e.clientY - startY.current }); };
  const drop = () => {
    if (drag && target !== drag.from) chainPrefsStore.set({ order: moveColumn(prefs.order, drag.from, target) });
    setDrag(null);
  };
  const shift = (i: number) => {
    if (!drag) return 0;
    if (i === drag.from) return drag.dy;
    if (i > drag.from && i <= target) return -ROW_H;
    if (i < drag.from && i >= target) return ROW_H;
    return 0;
  };

  return (
    <>
      <div className="flex min-h-10 items-center justify-between">
        <h3 className="text-sm font-semibold">Columns</h3>
        <button type="button" onClick={() => chainPrefsStore.resetColumns()} className="min-h-10 px-2 text-[13px] font-semibold text-primary">Reset</button>
      </div>
      <ul>
        {prefs.order.map((id, i) => {
          const col = LABEL.get(id)!;
          const on = prefs.columns.includes(id);
          const dragging = drag?.id === id;
          return (
            <li
              key={id}
              className={cn('relative flex items-center gap-2 border-b border-border/40 bg-background', dragging ? 'z-10 rounded-xl shadow-lg' : drag && 'transition-transform duration-150')}
              style={{ height: ROW_H, transform: `translateY(${shift(i)}px)` }}
            >
              <button
                type="button"
                aria-label={`Move ${col.label}, position ${i + 1} of ${last + 1}. Use the arrow keys or drag.`}
                className="grid h-11 w-9 shrink-0 cursor-grab touch-none place-items-center text-muted-foreground active:cursor-grabbing"
                onPointerDown={down(id, i)} onPointerMove={move} onPointerUp={drop} onPointerCancel={() => setDrag(null)}
                onKeyDown={e => {
                  const to = e.key === 'ArrowUp' ? i - 1 : e.key === 'ArrowDown' ? i + 1 : -1;
                  if (to < 0 || to > last) return;
                  e.preventDefault();
                  chainPrefsStore.set({ order: moveColumn(prefs.order, i, to) });
                }}
              >
                <GripVertical className="h-5 w-5" />
              </button>
              <span className={cn('min-w-0 flex-1 truncate text-sm font-medium', !on && 'text-muted-foreground')}>
                {col.label}
                {on && col.greek && !prefs.greeks && <span className="block text-[11px] font-normal text-muted-foreground">Hidden until Greeks is on</span>}
              </span>
              {col.unit && on && (
                <span className="flex rounded-full bg-foreground/[0.07] p-0.5" role="group" aria-label={`${col.label} unit`}>
                  {(['L', 'Cr'] as const).map(u => {
                    const active = (prefs.units[id] ?? 'L') === u;
                    return <button key={u} type="button" aria-pressed={active} aria-label={u === 'L' ? 'Lakh' : 'Crore'} onClick={() => chainPrefsStore.setUnit(id, u)} className={cn('min-h-8 min-w-9 rounded-full px-2 text-xs font-semibold', active ? 'bg-foreground/15 text-foreground' : 'text-muted-foreground')}>{u}</button>;
                  })}
                </span>
              )}
              <Switch checked={on} onCheckedChange={() => chainPrefsStore.toggleColumn(id)} aria-label={col.label} />
            </li>
          );
        })}
      </ul>
      <p className="pt-3 text-[11px] leading-snug text-muted-foreground">Bid, ask, high and low are not in the live chain feed. Tap a price to see that contract’s market depth.</p>
    </>
  );
}
