// Option-chain settings — ZeroStake parity.
//   Layout tab: Greeks toggle · Strikes slider · Zoom slider · Expiry label.
//   Columns tab: per-column on/off, L/Cr unit picker on OI/Volume, Reset.
// All state lives in chainPrefsStore so every open OptionChainTable stays
// in sync without a prop drill.

import { useState } from 'react';
import { Sigma } from 'lucide-react';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import { Slider } from '@/components/ui/slider';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  CHAIN_COLUMN_CATALOG,
  chainPrefsStore,
  useChainPrefs,
  type ChainColumnId,
} from '@/lib/fno/chainPrefs';
import { fmtExpiry } from '@/lib/fno/api';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** ISO expiry (YYYY-MM-DD) shown under the Expiry line. */
  expiry?: string;
  /** Opens the expiry picker when the user taps the expiry row. */
  onPickExpiry?: () => void;
}

type Tab = 'layout' | 'columns';

export default function FnoChainSettingsSheet({ open, onOpenChange, expiry, onPickExpiry }: Props) {
  const [tab, setTab] = useState<Tab>('layout');
  const [prefs, setPrefs] = useChainPrefs();

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="z-[220] flex max-h-[85vh] flex-col rounded-t-[28px] border-t border-white/5 bg-background/95 px-0 pb-4 backdrop-blur-2xl backdrop-saturate-150"
      >
        <SheetHeader className="px-5 pb-2 pt-4">
          <SheetTitle className="text-left text-base">Option chain</SheetTitle>
        </SheetHeader>

        <div className="px-5 pb-3">
          <div className="flex gap-1 rounded-full bg-muted/40 p-0.5">
            {(['layout', 'columns'] as const).map(t => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                aria-pressed={tab === t}
                className={cn(
                  'min-h-9 flex-1 rounded-full text-[12px] font-semibold capitalize transition-colors',
                  tab === t ? 'bg-background text-foreground shadow' : 'text-muted-foreground',
                )}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 pb-6">
          {tab === 'layout' ? (
            <div className="space-y-4">
              <section>
                <h3 className="px-1 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Greeks</h3>
                <div className="flex items-center justify-between rounded-2xl border border-border/40 bg-card/40 px-4 py-3">
                  <div className="flex items-center gap-3">
                    <Sigma className="h-4 w-4 text-rose-400" />
                    <span className="text-sm font-semibold">Greeks</span>
                  </div>
                  <Switch
                    checked={prefs.greeks}
                    onCheckedChange={v => setPrefs({ greeks: v })}
                    aria-label="Toggle Greeks row"
                  />
                </div>
              </section>

              <section>
                <div className="flex items-baseline justify-between px-1 pb-1">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Strikes</h3>
                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {prefs.strikes * 2 + 1} rows · ±{prefs.strikes}
                  </span>
                </div>
                <div className="flex items-center gap-3 px-1">
                  <Slider
                    min={5} max={40} step={1}
                    value={[prefs.strikes]}
                    onValueChange={([v]) => typeof v === 'number' && setPrefs({ strikes: v })}
                    aria-label="Strikes range"
                    className="flex-1"
                  />
                  <button
                    type="button"
                    onClick={() => setPrefs({ strikes: 40 })}
                    className={cn(
                      'rounded-full border border-border/50 px-3 py-1 text-[10px] font-semibold',
                      prefs.strikes >= 40 ? 'border-primary/40 bg-primary/10 text-primary' : 'text-muted-foreground',
                    )}
                  >
                    Max
                  </button>
                </div>
              </section>

              <section>
                <div className="flex items-baseline justify-between px-1 pb-1">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Zoom</h3>
                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">{prefs.zoom}%</span>
                </div>
                <div className="flex items-center gap-3 px-1">
                  <Slider
                    min={80} max={130} step={5}
                    value={[prefs.zoom]}
                    onValueChange={([v]) => typeof v === 'number' && setPrefs({ zoom: v })}
                    aria-label="Chain zoom"
                    className="flex-1"
                  />
                  <button
                    type="button"
                    onClick={() => setPrefs({ zoom: 100 })}
                    className="rounded-full border border-border/50 px-3 py-1 text-[10px] font-semibold text-muted-foreground"
                  >
                    100%
                  </button>
                </div>
              </section>

              <section>
                <h3 className="px-1 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Expiry</h3>
                <button
                  type="button"
                  onClick={() => { onPickExpiry?.(); onOpenChange(false); }}
                  className="flex min-h-11 w-full items-center justify-between rounded-2xl border border-border/40 bg-card/40 px-4 text-left"
                >
                  <span className="text-sm font-semibold">{expiry ? fmtExpiry(expiry) : 'Select expiry'}</span>
                  <span className="text-[11px] text-muted-foreground">Change</span>
                </button>
              </section>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between px-1 pb-1">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Columns</h3>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-[11px] text-muted-foreground"
                  onClick={() => chainPrefsStore.reset()}
                >
                  Reset
                </Button>
              </div>
              {CHAIN_COLUMN_CATALOG.map(col => (
                <ColumnRow
                  key={col.id}
                  id={col.id}
                  label={col.label}
                  active={prefs.columns.includes(col.id)}
                  onToggle={() => chainPrefsStore.toggleColumn(col.id)}
                  showUnit={col.id === 'oi' || col.id === 'oi_chg' || col.id === 'volume'}
                  unit={prefs.oiUnit}
                  onUnitChange={u => setPrefs({ oiUnit: u })}
                />
              ))}
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function ColumnRow({
  id, label, active, onToggle, showUnit, unit, onUnitChange,
}: {
  id: ChainColumnId;
  label: string;
  active: boolean;
  onToggle: () => void;
  showUnit: boolean;
  unit: 'L' | 'Cr';
  onUnitChange: (u: 'L' | 'Cr') => void;
}) {
  void id;
  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl border border-border/40 bg-card/40 px-4 py-2.5">
      <span className={cn('min-w-0 flex-1 text-sm font-semibold', !active && 'text-muted-foreground')}>{label}</span>
      {showUnit && active && (
        <div className="flex rounded-full bg-background/60 p-0.5" role="group" aria-label={`${label} display unit`}>
          {(['L', 'Cr'] as const).map(u => (
            <button
              key={u}
              type="button"
              onClick={() => onUnitChange(u)}
              aria-pressed={unit === u}
              className={cn(
                'min-h-7 rounded-full px-2.5 text-[10px] font-bold uppercase transition-colors',
                unit === u ? 'bg-primary/20 text-primary' : 'text-muted-foreground/70',
              )}
            >
              {u}
            </button>
          ))}
        </div>
      )}
      <Switch checked={active} onCheckedChange={onToggle} aria-label={`${label} ${active ? 'on' : 'off'}`} />
    </div>
  );
}
