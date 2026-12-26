// Your own leverage, interest and margin for new practice orders. Saved on the server, which applies them
// (lib/tools/customMargin.ts has the rules). The costs for Replay stay on this device.
import { useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { SwitchRow } from '@/components/settings/NotificationsMarketsSection';
import ToolLayout from '@/components/tools/ToolLayout';
import ToolSlider from '@/components/tools/ToolSlider';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/segmented';
import { Skeleton } from '@/components/ui/skeleton';
import { useCustomMargin } from '@/hooks/useCustomMargin';
import { haptics } from '@/lib/haptics';
import { DEFAULT_REPLAY_OVERRIDES, readReplayOverrides, writeReplayOverrides, type ReplayOverrides } from '@/lib/replay/settings';
import {
  fieldText, leveragedBuy, MARGIN_DEFAULTS, MARGIN_FIELDS, readField,
  type MarginField, type MarginKey, type MarginMarket, type MarginSettings,
} from '@/lib/tools/customMargin';
import { cn } from '@/lib/utils';
import { useTradingStore } from '@/stores/tradingStore';

const TABS = [{ key: 'IN', label: 'India' }, { key: 'US', label: 'US' }, { key: 'fno', label: 'F&O' }, { key: 'crypto', label: 'Crypto' }] as const;
const PANEL = 'rounded-2xl border border-border/60 bg-card';
/** Where the slider starts when F&O gets a margin of its own. */
const FNO_START = '15';
const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const usd = (n: number) => `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

export default function MarginPage() {
  const region = useTradingStore(s => s.marketRegion);
  const [market, setMarket] = useState<MarginMarket>(region);
  const margin = useCustomMargin();
  // Only what the user typed. A refresh from the server changes the values behind it, never the text.
  const [draft, setDraft] = useState<Partial<Record<MarginKey, string>>>({});
  const [fnoSwitch, setFnoSwitch] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const saved = margin.settings ?? MARGIN_DEFAULTS;
  const ownFno = fnoSwitch ?? saved.fno_margin_pct !== null;

  const { changes, broken } = useMemo(() => {
    const changes: Partial<MarginSettings> = {};
    const broken = new Set<MarginMarket>();
    for (const [name, fields] of Object.entries(MARGIN_FIELDS) as [MarginMarket, MarginField[]][]) {
      for (const field of fields) {
        const text = draft[field.key];
        if (text === undefined) continue;
        const read = readField(field.optional && ownFno ? { ...field, optional: false } : field, text);
        if (read.error !== undefined) broken.add(name);
        else if (read.value !== saved[field.key]) Object.assign(changes, { [field.key]: read.value });
      }
    }
    return { changes, broken };
  }, [draft, saved, ownFno]);
  const shown: MarginSettings = { ...saved, ...changes };
  const dirty = Object.keys(changes).length > 0 || broken.size > 0;
  const fields = MARGIN_FIELDS[market];
  const isDefault = fields.every(f => (draft[f.key] ?? fieldText(f, saved)) === fieldText(f, MARGIN_DEFAULTS));

  const type = (key: MarginKey) => (text: string) => setDraft(d => ({ ...d, [key]: text }));
  const switchFno = (on: boolean) => {
    setFnoSwitch(on);
    type('fno_margin_pct')(on ? fieldText(MARGIN_FIELDS.fno[0], saved) || FNO_START : '');
  };
  const discard = () => { setDraft({}); setFnoSwitch(null); };
  const useDefaults = () => {
    if (market === 'fno') { switchFno(false); return; }
    setDraft(d => ({ ...d, ...Object.fromEntries(fields.map(f => [f.key, fieldText(f, MARGIN_DEFAULTS)])) }));
  };
  const save = async () => {
    const wrong = TABS.find(t => broken.has(t.key));
    if (wrong) { setMarket(wrong.key); haptics.error(); return; }
    setSaving(true);
    try {
      await margin.save(changes);
      discard();
      haptics.success();
      toast.success('Margin saved. It applies to new orders.');
    } catch (e) {
      haptics.error();
      toast.error((e as { message?: string }).message || 'Not saved. Check your connection and try again.');
    } finally { setSaving(false); }
  };

  const disabled = !margin.enabled || saving;
  const rows = fields.filter(f => !f.optional || ownFno).map(f => (
    <FieldRow key={f.key} field={f.optional ? { ...f, optional: false } : f} disabled={disabled} text={draft[f.key] ?? fieldText(f, saved)} onChange={type(f.key)} />
  ));

  return (
    <ToolLayout title="Custom margin">
      <div className="max-w-xl space-y-5 pb-4">
        <Segmented options={TABS} value={market} onChange={setMarket} label="Market" />

        {!margin.allowed ? <Offer /> : margin.loading ? (
          <div className="space-y-5" aria-busy="true" aria-label="Loading your settings"><Skeleton className="h-36 w-full rounded-2xl" /><Skeleton className="h-72 w-full rounded-2xl" /></div>
        ) : (
          <>
            {!margin.enabled && <p role="status" className="text-sm text-warning">Custom margin is switched off at the moment. Orders use the normal margin; your saved values are kept.</p>}
            {margin.error && (
              <p role="alert" className="flex items-center justify-between gap-3 text-sm text-loss">
                Your latest settings could not be loaded.
                <Button variant="outline" size="sm" onClick={() => { void margin.refetch(); }}>Try again</Button>
              </p>
            )}
            <Example market={market} settings={shown} />
            <div className={cn(PANEL, 'divide-y divide-border/60')}>
              {market === 'fno' && <div className="px-4 py-1"><SwitchRow label="Set my own margin" text="Off: the usual margin of each contract" checked={ownFno} disabled={disabled} onChange={switchFno} /></div>}
              {rows}
            </div>
            <div className="flex items-start justify-between gap-4 px-1">
              <p className="text-xs leading-relaxed text-muted-foreground">Changes apply to new orders. Positions you hold keep their terms.</p>
              {margin.enabled && !isDefault && <button type="button" disabled={saving} onClick={useDefaults} className="-my-3 shrink-0 text-xs font-medium text-primary">Use defaults</button>}
            </div>
          </>
        )}

        {market === 'fno' && <ReplayCosts />}
      </div>

      {dirty && (
        // The shadow covers the page down to the bottom bar, or values would show through between the two.
        <div className="sticky bottom-0 z-10 flex max-w-xl gap-2 bg-background py-3 shadow-[0_50px_0_hsl(var(--background)),0_100px_0_hsl(var(--background))] before:absolute before:inset-x-0 before:-top-6 before:h-6 before:bg-gradient-to-t before:from-background before:to-transparent">
          <Button variant="outline" className="flex-1 rounded-full" disabled={saving} onClick={discard}>Discard</Button>
          <Button className="flex-1 rounded-full" disabled={saving} onClick={() => { void save(); }}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save changes</Button>
        </div>
      )}
    </ToolLayout>
  );
}

/** One value: what it is, the number to type, and a slider where a rough setting is enough. */
function FieldRow({ field, text, onChange, disabled, id = `margin-${field.key}` }: { field: MarginField; text: string; onChange: (text: string) => void; disabled?: boolean; id?: string }) {
  const read = readField(field, text);
  const unit = (n: number) => (field.unit === '₹' ? `₹${n}` : `${n}${field.unit}`);
  return (
    <div className="px-4 py-3.5">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <label htmlFor={id} className="block text-sm font-medium">{field.label}</label>
          <p id={`${id}-hint`} className={cn('mt-0.5 text-xs leading-relaxed', read.error ? 'text-loss' : 'text-muted-foreground')}>{read.error ?? field.hint}</p>
        </div>
        <div className={cn('flex w-[104px] shrink-0 items-center gap-0.5 rounded-xl bg-foreground/[0.06] px-3 ring-1 ring-inset focus-within:ring-2', read.error ? 'ring-loss' : 'ring-transparent focus-within:ring-ring', disabled && 'opacity-50')}>
          {field.unit === '₹' && <span aria-hidden className="text-muted-foreground">₹</span>}
          <input
            id={id} inputMode="decimal" autoComplete="off" value={text} disabled={disabled} onChange={e => onChange(e.target.value)}
            aria-invalid={!!read.error} aria-describedby={`${id}-hint`} className="w-full min-w-0 bg-transparent text-right text-base font-semibold tabular-nums outline-none"
          />
          {field.unit !== '₹' && <span aria-hidden className="text-muted-foreground">{field.unit}</span>}
        </div>
      </div>
      {field.step && (
        <ToolSlider
          className="mt-1" label={`${field.label}, slider`} disabled={disabled} min={field.min} max={field.max} step={field.step} low={unit(field.min)} high={unit(field.max)}
          value={read.value == null ? field.min : read.value * (field.scale ?? 1)} valueText={unit(Number(text) || field.min)} onChange={n => onChange(String(n))}
        />
      )}
    </div>
  );
}

/** One order as a bar: the part you pay and the part that is borrowed. */
function Split({ title, own, ownLabel, rest, restLabel, notes = [], format }: { title: string; own: number; ownLabel: string; rest: number; restLabel: string; notes?: [string, string][]; format: (n: number) => string }) {
  return (
    <section className={cn(PANEL, 'p-4')} aria-live="polite">
      <p className="text-sm text-muted-foreground">{title}</p>
      <div aria-hidden className="mt-3 flex h-2.5 gap-[3px] overflow-hidden rounded-full">
        <span style={{ width: `${(own / (own + rest)) * 100}%` }} className="rounded-full bg-primary transition-[width] duration-200 ease-out motion-reduce:transition-none" />
        {rest > 0 && <span className="min-w-0 flex-1 rounded-full bg-foreground/15" />}
      </div>
      <dl className="mt-3 flex justify-between gap-4 tabular-nums">
        <div><dt className="flex items-center gap-1.5 text-xs text-muted-foreground"><span aria-hidden className="h-2 w-2 rounded-full bg-primary" />{ownLabel}</dt><dd className="mt-0.5 text-xl font-semibold tracking-tight">{format(own)}</dd></div>
        <div className="text-right"><dt className="flex items-center justify-end gap-1.5 text-xs text-muted-foreground"><span aria-hidden className="h-2 w-2 rounded-full bg-foreground/25" />{restLabel}</dt><dd className="mt-0.5 text-xl font-semibold tracking-tight">{format(rest)}</dd></div>
      </dl>
      {notes.length > 0 && (
        <dl className="mt-3 space-y-1 border-t border-border/60 pt-3 text-xs tabular-nums">
          {notes.map(([name, amount]) => <div key={name} className="flex justify-between gap-3"><dt className="text-muted-foreground">{name}</dt><dd className="font-medium">{amount}</dd></div>)}
        </dl>
      )}
    </section>
  );
}

/** What the values mean for one order. */
function Example({ market, settings }: { market: MarginMarket; settings: MarginSettings }) {
  if (market === 'fno') {
    if (settings.fno_margin_pct === null) return null;
    const worth = 1_500_000;
    const blocked = worth * settings.fno_margin_pct;
    return <Split title={`Example: selling a contract worth ${inr(worth)}`} own={blocked} ownLabel="Blocked" rest={worth - blocked} restLabel="Not blocked" format={inr} />;
  }
  const money = market === 'IN' ? inr : usd;
  const value = market === 'IN' ? 100_000 : 1_000;
  const [multiple, rate] = market === 'IN' ? [settings.stock_leverage, settings.stock_interest_pct] : market === 'US' ? [settings.us_stock_leverage, settings.us_stock_interest_pct] : [settings.crypto_leverage, 0];
  const buy = leveragedBuy(value, multiple, rate);
  const notes: [string, string][] = [];
  if (buy.interestPerDay > 0) notes.push(['Interest a day', money(buy.interestPerDay)]);
  if (market === 'IN' && multiple > 1 && settings.pledge_charge + settings.unpledge_charge > 0) notes.push(['Pledge and unpledge', inr(settings.pledge_charge + settings.unpledge_charge)]);
  return <Split title={`Example: buying for ${money(value)}`} own={buy.own} ownLabel="You pay" rest={buy.borrowed} restLabel="Borrowed" notes={notes} format={money} />;
}

/** Free and Basic see what it does before the plans. */
function Offer() {
  return (
    <div className="space-y-4">
      <Example market="IN" settings={{ ...MARGIN_DEFAULTS, stock_leverage: 4, stock_interest_pct: 12 }} />
      <div className="px-1">
        <p className="text-sm text-muted-foreground">This is a buy at 4× and 12% interest a year. Set your own leverage, interest and margin for each market with Pro or Elite.</p>
        <Button asChild className="mt-4 rounded-full px-6"><Link to="/credits">See plans</Link></Button>
      </div>
    </div>
  );
}

const FEE: MarginField = { key: 'pledge_charge', label: 'Brokerage per order', hint: 'Many brokers charge ₹20.', min: 0, max: 5000, unit: '₹' };
const REPLAY_MARGIN: MarginField = { key: 'fno_margin_pct', label: 'Margin per lot', hint: 'Part of the contract value that is blocked.', min: 1, max: 100, step: 1, unit: '%', scale: 100 };
const replayText = (c: ReplayOverrides) => ({ fee: String(c.feePerOrder), margin: String(Math.round(c.marginPct * 1000) / 10) });

/** Costs for replaying past days. Kept on this device and free for every plan; a valid value is saved at once. */
function ReplayCosts() {
  const [costs, setCosts] = useState(readReplayOverrides);
  const [typed, setTyped] = useState(() => replayText(costs));
  const store = (next: ReplayOverrides) => { setCosts(next); writeReplayOverrides(next); };
  const type = (key: 'fee' | 'margin', field: MarginField) => (value: string) => {
    setTyped(t => ({ ...t, [key]: value }));
    const read = readField(field, value);
    if (read.error === undefined && read.value !== null) store({ ...costs, [key === 'fee' ? 'feePerOrder' : 'marginPct']: read.value });
  };
  const standard = JSON.stringify(costs) === JSON.stringify(DEFAULT_REPLAY_OVERRIDES);
  return (
    <section aria-labelledby="replay-title" className="pt-2">
      <div className="flex items-end justify-between gap-4 px-1 pb-2">
        <div>
          <h2 id="replay-title" className="text-base font-semibold">Replay</h2>
          <p className="text-xs text-muted-foreground">For past days you replay. Saved on this device as you type.</p>
        </div>
        {!standard && <button type="button" onClick={() => { store(DEFAULT_REPLAY_OVERRIDES); setTyped(replayText(DEFAULT_REPLAY_OVERRIDES)); }} className="-my-3 shrink-0 text-xs font-medium text-primary">Use defaults</button>}
      </div>
      <div className={cn(PANEL, 'divide-y divide-border/60')}>
        <FieldRow id="replay-fee" field={FEE} text={typed.fee} onChange={type('fee', FEE)} />
        <div className="px-4 py-1"><SwitchRow label="Trade on margin" text="Off: the full contract value is blocked" checked={costs.preferMarginCollateral} onChange={on => store({ ...costs, preferMarginCollateral: on })} /></div>
        {costs.preferMarginCollateral && <FieldRow id="replay-margin" field={REPLAY_MARGIN} text={typed.margin} onChange={type('margin', REPLAY_MARGIN)} />}
      </div>
    </section>
  );
}
