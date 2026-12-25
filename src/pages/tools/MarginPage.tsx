import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import ToolLayout from '@/components/tools/ToolLayout';
import { Segmented } from '@/components/ui/segmented';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { useCustomMargin } from '@/hooks/useCustomMargin';
import { useTradingStore } from '@/stores/tradingStore';
import { haptics } from '@/lib/haptics';
import { cn } from '@/lib/utils';
import {
  fieldText, leveragedBuy, MARGIN_DEFAULTS, MARGIN_FIELDS, readField,
  type MarginField, type MarginKey, type MarginMarket, type MarginSettings,
} from '@/lib/tools/customMargin';
import { DEFAULT_REPLAY_OVERRIDES, readReplayOverrides, writeReplayOverrides } from '@/lib/replay/settings';

const TABS = [{ key: 'IN', label: 'India' }, { key: 'US', label: 'US' }, { key: 'fno', label: 'F&O' }, { key: 'crypto', label: 'Crypto' }] as const;
const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const usd = (n: number) => `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

export default function MarginPage() {
  const region = useTradingStore(s => s.marketRegion);
  const [market, setMarket] = useState<MarginMarket>(region);
  const margin = useCustomMargin();
  // Only what the user typed. A refresh from the server changes the values behind it, never the text.
  const [draft, setDraft] = useState<Partial<Record<MarginKey, string>>>({});
  const [saving, setSaving] = useState(false);
  const saved = margin.settings ?? MARGIN_DEFAULTS;

  const { changes, broken } = useMemo(() => {
    const changes: Partial<MarginSettings> = {};
    const broken = new Set<MarginMarket>();
    for (const [name, fields] of Object.entries(MARGIN_FIELDS) as [MarginMarket, MarginField[]][]) {
      for (const field of fields) {
        const text = draft[field.key];
        if (text === undefined) continue;
        const read = readField(field, text);
        if (read.error !== undefined) broken.add(name);
        else if (read.value !== saved[field.key]) Object.assign(changes, { [field.key]: read.value });
      }
    }
    return { changes, broken };
  }, [draft, saved]);
  const shown: MarginSettings = { ...saved, ...changes };
  const dirty = Object.keys(changes).length > 0 || broken.size > 0;
  const fields = MARGIN_FIELDS[market];
  const isDefault = fields.every(f => (draft[f.key] ?? fieldText(f, saved)) === fieldText(f, MARGIN_DEFAULTS));

  const save = async () => {
    const wrong = TABS.find(t => broken.has(t.key));
    if (wrong) { setMarket(wrong.key); haptics.error(); return; }
    setSaving(true);
    try {
      await margin.save(changes);
      setDraft({});
      haptics.success();
      toast.success('Margin saved. It applies to new orders.');
    } catch (e) {
      haptics.error();
      toast.error((e as { message?: string }).message || 'Not saved. Check your connection and try again.');
    } finally { setSaving(false); }
  };

  return (
    <ToolLayout title="Custom margin">
      <div className="max-w-xl space-y-5">
        <Segmented options={TABS} value={market} onChange={setMarket} label="Market" />

        {!margin.allowed ? (
          <div className="space-y-3 py-2">
            <p className="text-sm text-muted-foreground">Set your own leverage, interest and margin for each market. Included in Pro and Elite.</p>
            <Button asChild><Link to="/credits">See plans</Link></Button>
          </div>
        ) : margin.loading ? (
          <div className="space-y-4" aria-busy="true" aria-label="Loading your settings">{fields.map(f => <Skeleton key={f.key} className="h-[84px] w-full rounded-xl" />)}</div>
        ) : (
          <>
            {!margin.enabled && <p role="status" className="text-sm text-warning">Custom margin is switched off at the moment. Orders use the normal margin; your saved values are kept.</p>}
            {margin.error && (
              <p role="alert" className="flex items-center justify-between gap-3 text-sm text-loss">
                Your latest settings could not be loaded.
                <Button variant="outline" size="sm" onClick={() => { void margin.refetch(); }}>Try again</Button>
              </p>
            )}
            <div className="space-y-4">
              {fields.map(field => (
                <NumberField
                  key={field.key} field={field} disabled={!margin.enabled || saving} text={draft[field.key] ?? fieldText(field, saved)}
                  onChange={text => setDraft(d => ({ ...d, [field.key]: text }))}
                />
              ))}
            </div>
            <Example market={market} settings={shown} />
            {margin.enabled && !isDefault && (
              <Button variant="ghost" size="sm" className="-ml-3 text-muted-foreground" disabled={saving} onClick={() => setDraft(d => ({ ...d, ...Object.fromEntries(fields.map(f => [f.key, fieldText(f, MARGIN_DEFAULTS)])) }))}>
                Use the defaults for {TABS.find(t => t.key === market)?.label}
              </Button>
            )}
          </>
        )}

        {market === 'fno' && <ReplayCosts />}
      </div>

      {dirty && (
        <div className="sticky bottom-0 z-10 -mx-3 flex max-w-xl gap-2 border-t border-border bg-background px-3 py-3 md:mx-0 md:px-0">
          <Button variant="outline" className="flex-1" disabled={saving} onClick={() => setDraft({})}>Discard</Button>
          <Button className="flex-1" disabled={saving} onClick={() => { void save(); }}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save changes</Button>
        </div>
      )}
    </ToolLayout>
  );
}

function NumberField({ field, text, onChange, disabled, id = `margin-${field.key}` }: { field: MarginField; text: string; onChange: (text: string) => void; disabled?: boolean; id?: string }) {
  const error = readField(field, text).error;
  return (
    <div>
      <label htmlFor={id} className="flex items-baseline justify-between gap-3 text-sm font-medium">
        {field.label}<span className="text-xs font-normal text-muted-foreground">{field.min} to {field.max}{field.unit === '₹' ? ' ₹' : field.unit}</span>
      </label>
      <div className={cn('mt-1.5 flex items-center rounded-xl border bg-card px-3 focus-within:ring-2 focus-within:ring-ring', error ? 'border-loss' : 'border-border', disabled && 'opacity-60')}>
        {field.unit === '₹' && <span aria-hidden className="text-muted-foreground">₹</span>}
        <input
          id={id} inputMode="decimal" autoComplete="off" value={text} disabled={disabled} placeholder={field.optional ? 'App margin' : undefined}
          onChange={e => onChange(e.target.value)} aria-invalid={!!error} aria-describedby={`${id}-hint`}
          className="min-w-0 flex-1 bg-transparent px-1 text-base tabular-nums outline-none placeholder:text-muted-foreground"
        />
        {field.unit !== '₹' && <span aria-hidden className="text-muted-foreground">{field.unit}</span>}
      </div>
      <p id={`${id}-hint`} className={cn('mt-1.5 text-xs leading-relaxed', error ? 'text-loss' : 'text-muted-foreground')}>{error ?? field.hint}</p>
    </div>
  );
}

/** What the values mean for one order. */
function Example({ market, settings }: { market: MarginMarket; settings: MarginSettings }) {
  const rows: [string, string][] = [];
  let title: string;
  if (market === 'fno') {
    if (settings.fno_margin_pct === null) return null;
    title = 'Selling a contract worth ₹15,00,000';
    rows.push(['Blocked margin', inr(1_500_000 * settings.fno_margin_pct)]);
  } else {
    const us = market === 'US';
    const money = market === 'IN' ? inr : usd;
    const value = market === 'IN' ? 100_000 : 1_000;
    const multiple = market === 'IN' ? settings.stock_leverage : us ? settings.us_stock_leverage : settings.crypto_leverage;
    const rate = market === 'IN' ? settings.stock_interest_pct : us ? settings.us_stock_interest_pct : 0;
    const buy = leveragedBuy(value, multiple, rate);
    title = `Buying for ${money(value)}`;
    rows.push(['Your cash', money(buy.own)], ['Borrowed', money(buy.borrowed)]);
    if (market !== 'crypto') rows.push(['Interest a day', money(buy.interestPerDay)]);
    if (market === 'IN' && multiple > 1) rows.push(['Pledge and unpledge', inr(settings.pledge_charge + settings.unpledge_charge)]);
  }
  return (
    <div className="rounded-xl bg-muted/40 p-4" aria-live="polite">
      <p className="text-xs text-muted-foreground">Example: {title}</p>
      <dl className="mt-2 space-y-1.5 text-sm">
        {rows.map(([name, amount]) => <div key={name} className="flex justify-between gap-3"><dt className="text-muted-foreground">{name}</dt><dd className="tabular-nums">{amount}</dd></div>)}
      </dl>
    </div>
  );
}

const FEE: MarginField = { key: 'pledge_charge', label: 'Brokerage per order', hint: 'Many brokers charge ₹20.', min: 0, max: 5000, unit: '₹' };
const REPLAY_MARGIN: MarginField = { key: 'fno_margin_pct', label: 'Margin per lot', hint: 'Part of the contract value that is blocked.', min: 1, max: 100, unit: '%', scale: 100 };

/** Costs for replaying past days. Kept on this device and free for every plan; a valid value is saved at once. */
function ReplayCosts() {
  const [costs, setCosts] = useState(readReplayOverrides);
  const text = (c: typeof costs) => ({ fee: String(c.feePerOrder), margin: String(Math.round(c.marginPct * 1000) / 10) });
  const [typed, setTyped] = useState(() => text(costs));
  useEffect(() => writeReplayOverrides(costs), [costs]);
  const type = (key: 'fee' | 'margin', field: MarginField) => (value: string) => {
    setTyped(t => ({ ...t, [key]: value }));
    const read = readField(field, value);
    if (read.error === undefined && read.value !== null) setCosts(c => ({ ...c, [key === 'fee' ? 'feePerOrder' : 'marginPct']: read.value }));
  };
  const standard = JSON.stringify(costs) === JSON.stringify(DEFAULT_REPLAY_OVERRIDES);
  return (
    <section className="space-y-4 border-t border-border pt-5">
      <div>
        <h2 className="text-base font-semibold">Replay</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">For past days you replay. Kept on this device and saved as you type.</p>
      </div>
      <NumberField id="replay-fee" field={FEE} text={typed.fee} onChange={type('fee', FEE)} />
      <label className="flex min-h-11 items-center justify-between gap-4 text-sm font-medium">
        <span>Trade on margin<span className="mt-0.5 block text-xs font-normal text-muted-foreground">Off: the full contract value is blocked.</span></span>
        <Switch checked={costs.preferMarginCollateral} onCheckedChange={on => setCosts(c => ({ ...c, preferMarginCollateral: on }))} />
      </label>
      {costs.preferMarginCollateral && <NumberField id="replay-margin" field={REPLAY_MARGIN} text={typed.margin} onChange={type('margin', REPLAY_MARGIN)} />}
      {!standard && <Button variant="ghost" size="sm" className="-ml-3 text-muted-foreground" onClick={() => { setCosts(DEFAULT_REPLAY_OVERRIDES); setTyped(text(DEFAULT_REPLAY_OVERRIDES)); }}>Use the defaults for replay</Button>}
    </section>
  );
}
