import { useState, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import ToolBottomSheet from '@/components/ToolBottomSheet';
import { Segmented } from '@/components/ui/segmented';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import {
  BACKGROUNDS, DEFAULT_CHART_SETTINGS, PALETTES, setChartSettings, useChartSettings,
  type ChartBackground, type ChartPalette, type ChartSettings,
} from '@/lib/chartSettings';

const TABS = [{ key: 'candles', label: 'Candles' }, { key: 'labels', label: 'Labels' }, { key: 'scale', label: 'Scale' }, { key: 'canvas', label: 'Canvas' }] as const;
type Tab = typeof TABS[number]['key'];
type Toggle = { [K in keyof ChartSettings]: ChartSettings[K] extends boolean ? K : never }[keyof ChartSettings];

/** Settings for every chart in the app. A change shows on the chart behind the sheet at once. */
export default function ChartSettingsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>('candles');
  const s = useChartSettings();
  const changed = JSON.stringify(s) !== JSON.stringify(DEFAULT_CHART_SETTINGS);
  const toggle = (key: Toggle, label: string, hint?: string) => (
    <Row label={label} hint={hint}><Switch checked={s[key]} onCheckedChange={on => setChartSettings({ [key]: on })} aria-label={label} /></Row>
  );
  return (
    <ToolBottomSheet open={open} onClose={onClose} title="Chart settings" bottomOffset={0} heightPct={58} clearBackdrop>
      <div className="mx-auto max-w-xl px-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
        <Segmented options={TABS} value={tab} onChange={setTab} label="Chart settings" compact />
        <div className="mt-2 divide-y divide-border/60">
          {tab === 'candles' && <>
            <div role="group" aria-label="Colours" className="py-3">
              <p className="mb-2 text-sm font-medium text-foreground">Colours</p>
              <div className="flex flex-wrap gap-2">
                {(Object.entries(PALETTES) as [Exclude<ChartPalette, 'custom'>, { label: string; up: string; down: string }][]).map(([key, p]) => (
                  <Choice key={key} selected={s.palette === key} onClick={() => setChartSettings({ palette: key })} label={p.label}><Candles up={p.up} down={p.down} /></Choice>
                ))}
                <Choice selected={s.palette === 'custom'} onClick={() => setChartSettings({ palette: 'custom' })} label="Own colours"><Candles up={s.up} down={s.down} /></Choice>
              </div>
              {s.palette === 'custom' && (
                <div className="mt-3 flex gap-3">
                  <ColorField label="Rising" value={s.up} onChange={up => setChartSettings({ up })} />
                  <ColorField label="Falling" value={s.down} onChange={down => setChartSettings({ down })} />
                </div>
              )}
            </div>
            {toggle('borders', 'Outline')}
            {toggle('wicks', 'Wicks', 'The thin lines to the highest and lowest price')}
          </>}
          {tab === 'labels' && <>
            {toggle('readout', 'Candle prices', 'Open, high, low and close of the candle you touch')}
            {toggle('volume', 'Volume')}
            {toggle('priceLine', 'Last price line')}
            {toggle('priceLabel', 'Last price on the axis')}
            {toggle('countdown', 'Time left in the candle', 'While the market is open')}
            {toggle('highLow', 'Highest and lowest price', 'Of the candles on screen')}
          </>}
          {tab === 'scale' && <>
            <Pick label="Price scale" value={s.scale} onChange={scale => setChartSettings({ scale })} options={[['linear', 'Normal'], ['log', 'Log'], ['percent', 'Percent']]} />
            <Pick label="Clock" value={s.clock} onChange={clock => setChartSettings({ clock })} options={[['24', '15:30'], ['12', '3:30 pm']]} />
            <Pick label="Text on the axes" value={s.textSize} onChange={textSize => setChartSettings({ textSize })} options={[['small', 'Small'], ['normal', 'Normal'], ['large', 'Large']]} />
          </>}
          {tab === 'canvas' && <>
            <div role="group" aria-label="Background" className="py-3">
              <p className="mb-2 text-sm font-medium text-foreground">Background</p>
              <div className="flex flex-wrap gap-2">
                {(Object.entries(BACKGROUNDS) as [ChartBackground, { label: string; tokens: Record<string, string> }][]).map(([key, b]) => (
                  <Choice key={key} selected={s.background === key} onClick={() => setChartSettings({ background: key })} label={b.label}>
                    <span className="h-5 w-5 rounded-full border border-foreground/25" style={{ background: `hsl(${b.tokens['--chart-bg'] ?? 'var(--chart-bg)'})` }} />
                  </Choice>
                ))}
              </div>
            </div>
            <Pick label="Crosshair" value={s.crosshair} onChange={crosshair => setChartSettings({ crosshair })} options={[['free', 'Free'], ['snap', 'Snaps to candles']]} />
            {toggle('gridH', 'Horizontal grid lines')}
            {toggle('gridV', 'Vertical grid lines')}
            {toggle('dayBreaks', 'Line between days', 'On charts under one day')}
            {toggle('keepTool', 'Keep the drawing tool', 'Draw several lines without choosing the tool again')}
          </>}
        </div>
        {changed && (
          <button type="button" onClick={() => setChartSettings(DEFAULT_CHART_SETTINGS)} className="mt-2 min-h-11 w-full rounded-xl text-sm font-medium text-muted-foreground active:bg-muted/60">
            Reset all chart settings
          </button>
        )}
      </div>
    </ToolBottomSheet>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-14 items-center justify-between gap-4 py-2">
      <div className="min-w-0"><p className="text-sm font-medium text-foreground">{label}</p>{hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}</div>
      {children}
    </div>
  );
}

function Pick<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (value: T) => void }) {
  return (
    <div className="space-y-2 py-3">
      <p className="text-sm font-medium text-foreground">{label}</p>
      <Segmented options={options.map(([key, text]) => ({ key, label: text }))} value={value} onChange={onChange} label={label} compact />
    </div>
  );
}

function Choice({ selected, onClick, label, children }: { selected: boolean; onClick: () => void; label: string; children: ReactNode }) {
  return (
    <button
      type="button" aria-pressed={selected} onClick={onClick}
      className={cn('flex min-h-11 items-center gap-2 rounded-xl border px-3 text-[13px] text-foreground transition-colors active:bg-muted', selected ? 'border-primary bg-primary/10' : 'border-border')}
    >
      {children}{label}{selected && <Check aria-hidden className="h-3.5 w-3.5 text-primary" />}
    </button>
  );
}

function Candles({ up, down }: { up: string; down: string }) {
  return (
    <svg aria-hidden width="20" height="20" viewBox="0 0 20 20">
      <path d="M6 2v16" stroke={up} /><rect x="3" y="6" width="6" height="8" rx="1" fill={up} />
      <path d="M14 2v16" stroke={down} /><rect x="11" y="4" width="6" height="9" rx="1" fill={down} />
    </svg>
  );
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="flex min-h-11 flex-1 items-center justify-between gap-3 rounded-xl border border-border px-3 text-[13px] text-foreground">
      {label}
      <input type="color" value={value} onChange={e => onChange(e.target.value)} className="h-7 w-10 cursor-pointer rounded border-0 bg-transparent p-0" />
    </label>
  );
}
