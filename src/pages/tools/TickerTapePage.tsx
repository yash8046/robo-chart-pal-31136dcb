// Settings of the ticker tape (components/MarketIndices). Every change shows in the strip at the top at once.
import { useState, type KeyboardEvent } from 'react';
import { Reorder, useDragControls } from 'framer-motion';
import { Check, GripVertical, Plus, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import MarketIndices, { resolveHomeRegion } from '@/components/MarketIndices';
import { SwitchRow } from '@/components/settings/NotificationsMarketsSection';
import TickerSymbolSheet, { SymbolLogo } from '@/components/tools/TickerSymbolSheet';
import ToolLayout from '@/components/tools/ToolLayout';
import ToolSlider from '@/components/tools/ToolSlider';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/segmented';
import { useSubscription } from '@/hooks/useSubscription';
import { useOwnTickerItems, type TickerItem } from '@/hooks/useTickerItems';
import { changeTone, signedPct } from '@/lib/change';
import {
  DEFAULT_TICKER, MAX_OWN_SYMBOLS, ownKey, ownSymbolsAllowed, setTicker, TICKER_SPEEDS, tickerIndices, toggleOwnSymbol, toggleTickerIndex, useTickerTape,
  type OwnSymbol,
} from '@/lib/tickerTape';
import { cn } from '@/lib/utils';
import { useTradingStore } from '@/stores/tradingStore';

const SIZES = [{ key: 'small', label: 'Small' }, { key: 'medium', label: 'Medium' }, { key: 'large', label: 'Large' }] as const;
const SPEED_NAMES = ['Slowest', 'Slow', 'Normal', 'Fast', 'Fastest'];
const PANEL = 'rounded-2xl border border-border/60 bg-card';

export default function TickerTapePage() {
  const prefs = useTickerTape();
  const { plan } = useSubscription();
  const [adding, setAdding] = useState(false);
  const region = resolveHomeRegion(useTradingStore(s => s.marketRegion));
  const indices = tickerIndices(region);
  const paid = ownSymbolsAllowed(plan);
  const empty = !prefs.includeWatchlist && !(paid && prefs.own.length) && !indices.some(i => prefs.indices.includes(i.symbol));
  const { own, ...look } = prefs;
  const changed = JSON.stringify(look) !== JSON.stringify({ ...DEFAULT_TICKER, own: undefined });

  return (
    <ToolLayout title="Ticker tape">
      <div className="max-w-xl space-y-6 pb-4">
        <div className={PANEL}>
          {prefs.enabled && (
            <div className="overflow-hidden border-b border-border/60 px-4 py-1.5">
              {empty ? <p className="py-2 text-sm text-muted-foreground">Nothing is selected. Pick an index below.</p> : <MarketIndices preview />}
            </div>
          )}
          <div className="divide-y divide-border/60 px-4">
            <SwitchRow label="Show ticker tape" text="Above Stocks and F&O" checked={prefs.enabled} onChange={enabled => setTicker({ enabled })} />
            {prefs.enabled && <>
              <SwitchRow label="Auto-scroll" text="Off: you swipe it yourself" checked={prefs.autoScroll} onChange={autoScroll => setTicker({ autoScroll })} />
              {prefs.autoScroll && (
                <div className="pb-3 pt-3">
                  <p className="text-sm font-medium">Speed</p>
                  <ToolSlider label="Speed" value={prefs.speed} valueText={SPEED_NAMES[prefs.speed - 1]} min={1} max={TICKER_SPEEDS.length} low="Slow" high="Fast" onChange={speed => setTicker({ speed })} />
                </div>
              )}
              <div className="flex items-center justify-between gap-4 py-2.5">
                <p className="text-sm font-medium">Size</p>
                <Segmented options={SIZES} value={prefs.size} onChange={size => setTicker({ size })} label="Size" className="max-w-[240px]" />
              </div>
            </>}
          </div>
        </div>

        {prefs.enabled && <>
          <section aria-labelledby="own-title">
            <div className="flex items-baseline justify-between px-1 pb-2">
              <h2 id="own-title" className="text-base font-semibold">Your symbols</h2>
              {paid && <span className="text-sm tabular-nums text-muted-foreground" aria-label={`${own.length} of ${MAX_OWN_SYMBOLS} used`}>{own.length}/{MAX_OWN_SYMBOLS}</span>}
            </div>
            {paid ? (
              <div className={cn(PANEL, 'overflow-hidden')}>
                {own.length > 0 && <OwnList own={own} onRemove={item => toggleOwnSymbol(plan, item)} />}
                {own.length < MAX_OWN_SYMBOLS && (
                  <button type="button" onClick={() => setAdding(true)} className={cn('flex min-h-14 w-full items-center gap-3 px-4 text-left text-sm font-medium text-primary active:bg-foreground/5', own.length > 0 && 'border-t border-border/60')}>
                    <Plus className="h-5 w-5" aria-hidden />{own.length ? 'Add symbol' : 'Add stocks and coins'}
                  </button>
                )}
              </div>
            ) : (
              <div className={cn(PANEL, 'flex items-center justify-between gap-4 p-4')}>
                <p className="text-sm text-muted-foreground">Add up to {MAX_OWN_SYMBOLS} stocks and coins of your choice. Included in Pro and Elite.</p>
                <Button asChild className="shrink-0 rounded-full"><Link to="/credits">See plans</Link></Button>
              </div>
            )}
          </section>

          <section aria-labelledby="indices-title">
            <h2 id="indices-title" className="px-1 pb-2 text-base font-semibold">Indices and metals</h2>
            <div className="flex flex-wrap gap-2">
              {indices.map(i => {
                const on = prefs.indices.includes(i.symbol);
                return (
                  <button key={i.symbol} type="button" aria-pressed={on} onClick={() => toggleTickerIndex(i.symbol)}
                    className={cn('inline-flex items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-medium transition-colors', on ? 'border-primary/30 bg-primary/10 text-foreground' : 'border-border/60 text-muted-foreground')}>
                    {on && <Check className="h-3.5 w-3.5 text-primary" aria-hidden />}{i.name}
                  </button>
                );
              })}
            </div>
            {region === 'US' && <p className="px-1 pt-2 text-xs text-muted-foreground">F&amp;O always shows the Indian indices.</p>}
          </section>

          <div className={cn(PANEL, 'px-4')}>
            <SwitchRow label="Add my watchlist" text="At the end of the strip" checked={prefs.includeWatchlist} onChange={includeWatchlist => setTicker({ includeWatchlist })} />
          </div>
          {changed && <Button variant="ghost" className="-ml-3 text-muted-foreground" onClick={() => setTicker({ ...DEFAULT_TICKER, own })}>Use the default settings</Button>}
        </>}
      </div>
      <TickerSymbolSheet open={adding} onOpenChange={setAdding} plan={plan} region={region} />
    </ToolLayout>
  );
}

function OwnList({ own, onRemove }: { own: OwnSymbol[]; onRemove: (item: OwnSymbol) => void }) {
  const items = useOwnTickerItems(own);
  const move = (from: number, to: number) => {
    if (to < 0 || to >= own.length) return;
    const next = [...own];
    next.splice(to, 0, ...next.splice(from, 1));
    setTicker({ own: next });
  };
  return (
    <Reorder.Group axis="y" values={own.map(ownKey)} onReorder={keys => setTicker({ own: keys.flatMap(key => own.find(o => ownKey(o) === key) ?? []) })} className="divide-y divide-border/60">
      {own.map((o, i) => <OwnRow key={ownKey(o)} own={o} item={items[i]} movable={own.length > 1} onMove={by => move(i, i + by)} onRemove={() => onRemove(o)} />)}
    </Reorder.Group>
  );
}

function OwnRow({ own, item, movable, onMove, onRemove }: { own: OwnSymbol; item: TickerItem; movable: boolean; onMove: (by: number) => void; onRemove: () => void }) {
  const controls = useDragControls();
  const onKeyDown = (e: KeyboardEvent) => {
    const by = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (by) { e.preventDefault(); onMove(by); }
  };
  return (
    <Reorder.Item value={ownKey(own)} dragListener={false} dragControls={controls} whileDrag={{ zIndex: 1, boxShadow: '0 8px 24px rgb(0 0 0 / 0.35)' }} className="relative flex min-h-16 items-center gap-3 bg-card pl-1 pr-1">
      <button type="button" aria-label={`Move ${item.name}. Drag it, or use the up and down arrow keys.`} disabled={!movable} onKeyDown={onKeyDown} onPointerDown={e => controls.start(e)}
        className={cn('-mr-2 grid w-9 shrink-0 cursor-grab touch-none place-items-center text-muted-foreground active:cursor-grabbing', !movable && 'invisible')}><GripVertical className="h-4 w-4" /></button>
      <SymbolLogo item={own} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-medium">{item.name}</p>
        <p className="truncate text-xs text-muted-foreground">{own.market === 'crypto' ? 'Crypto' : own.name}</p>
      </div>
      <div className="shrink-0 text-right tabular-nums">
        <p className="text-sm font-medium">{item.price === null ? '—' : item.format(item.price)}</p>
        {item.price !== null && item.changePct !== null && <p className={cn('text-xs', changeTone(item.changePct))}>{signedPct(item.changePct)}</p>}
      </div>
      <button type="button" aria-label={`Remove ${item.name}`} onClick={onRemove} className="grid w-10 shrink-0 place-items-center text-muted-foreground active:text-loss"><X className="h-4 w-4" /></button>
    </Reorder.Item>
  );
}
