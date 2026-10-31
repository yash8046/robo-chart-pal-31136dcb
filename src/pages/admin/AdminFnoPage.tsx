import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertOctagon, CalendarPlus, Loader2, Save, Trash2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { flagStore, useAllFlags, type FeatureFlag } from '@/lib/featureFlags';
import { Card } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { clampMarginPct, clampPollSeconds } from '../../../supabase/functions/_shared/options/settings';
import type { Database } from '@/integrations/supabase/types';

type Spec = Database['public']['Tables']['fno_instrument_specs']['Row'];
type Holiday = Database['public']['Tables']['trading_holidays']['Row'];

const SWITCHES = [
  { key: 'fno_enabled', title: 'F&O section', hint: 'Show or hide the whole F&O area in the app.' },
  { key: 'fno_trading_kill', title: 'Trading kill switch', hint: 'ON blocks new F&O practice orders; chain and positions stay visible.', danger: true },
  { key: 'fno_ai_enabled', title: 'F&O AI Insight', hint: 'Explain chain / strategy and the view generator.' },
] as const;
const WEEKDAYS = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

async function updateFlag(flag: FeatureFlag, patch: Partial<Pick<FeatureFlag, 'enabled' | 'value'>>) {
  const next = { ...flag, ...patch, updated_at: new Date().toISOString() };
  flagStore.upsertLocal(next);
  const { error } = await supabase.from('feature_flags').update(patch).eq('key', flag.key);
  if (error) { flagStore.upsertLocal(flag); toast({ title: 'Save failed', description: error.message, variant: 'destructive' }); return false; }
  toast({ title: `${flag.name} updated` });
  return true;
}

function Switches() {
  const flags = useAllFlags();
  const poll = flags['fno_chain_poll_seconds'], margin = flags['fno_margin_pct'];
  const [pollV, setPollV] = useState(''), [marginV, setMarginV] = useState('');
  useEffect(() => { if (poll) setPollV(String(clampPollSeconds(poll.value))); }, [poll?.value]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (margin) setMarginV(String(Math.round(clampMarginPct(margin.value) * 1000) / 10)); }, [margin?.value]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Card className="space-y-3 border-border/50 bg-muted/30 p-4">
      <h2 className="font-semibold">Switches</h2>
      {SWITCHES.map(s => {
        const f = flags[s.key];
        return (
          <div key={s.key} className={cn('flex items-center justify-between gap-3 rounded-md border px-3 py-3', 'danger' in s && f?.enabled ? 'border-destructive/30 bg-destructive/5' : 'border-border bg-muted/30')}>
            <div className="min-w-0"><p className="flex items-center gap-2 text-sm font-semibold">{'danger' in s && <AlertOctagon className="h-3.5 w-3.5 text-destructive" />}{s.title}</p><p className="text-xs text-muted-foreground">{s.hint}</p></div>
            {f ? <Switch checked={f.enabled} onCheckedChange={v => updateFlag(f, { enabled: v })} aria-label={s.title} /> : <span className="text-xs text-muted-foreground">missing</span>}
          </div>
        );
      })}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 rounded-md border border-border bg-muted/30 p-3 text-sm"><span className="font-semibold">Chain refresh (seconds)</span><span className="block text-xs text-muted-foreground">During market hours, 3–120.</span>
          <div className="flex gap-2"><Input inputMode="numeric" value={pollV} onChange={e => setPollV(e.target.value)} className="bg-transparent font-mono" /><Button size="sm" className="h-10" disabled={!poll} onClick={() => poll && updateFlag(poll, { value: clampPollSeconds(pollV) })}><Save className="h-3.5 w-3.5" />Save</Button></div>
        </label>
        <label className="space-y-1 rounded-md border border-border bg-muted/30 p-3 text-sm"><span className="font-semibold">Margin %</span><span className="block text-xs text-muted-foreground">Short options / futures estimate, 3–50%.</span>
          <div className="flex gap-2"><Input inputMode="decimal" value={marginV} onChange={e => setMarginV(e.target.value)} className="bg-transparent font-mono" /><Button size="sm" className="h-10" disabled={!margin} onClick={() => margin && updateFlag(margin, { value: Math.round(clampMarginPct(marginV) * 1000) / 10 })}><Save className="h-3.5 w-3.5" />Save</Button></div>
        </label>
      </div>
      <p className="text-xs text-muted-foreground">Changes reach open apps within seconds and the backend within a minute. No release needed.</p>
      <div className="grid gap-3 sm:grid-cols-2">{[
        ['free_chain_poll_seconds', 'Free chain refresh (seconds)'],
        ['pro_chain_poll_seconds', 'Pro / Elite chain refresh (seconds)'],
        ['fno_degraded_poll_seconds', 'Degraded refresh (seconds)'],
        ['fno_free_replay_dates', 'Free replay dates'],
      ].map(([key, label]) => <NumericFlag key={key} flag={flags[key]} label={label} dates={key === 'fno_free_replay_dates'} />)}</div>
    </Card>
  );
}

function NumericFlag({ flag, label, dates }: { flag?: FeatureFlag; label: string; dates: boolean }) {
  const [value, setValue] = useState(String(flag?.value ?? ''));
  useEffect(() => setValue(String(flag?.value ?? '')), [flag?.value]);
  return <label className="space-y-1 text-sm"><span>{label}</span><div className="flex gap-2"><Input aria-label={label} type="number" min={dates ? 1 : 3} max={dates ? 100 : 120} value={value} onChange={e => setValue(e.target.value)} /><Button size="icon" aria-label={`Save ${label}`} disabled={!flag} onClick={() => flag && updateFlag(flag, { value: dates ? Math.min(100, Math.max(1, Math.round(Number(value) || 2))) : clampPollSeconds(value) })}><Save className="h-4 w-4" /></Button></div></label>;
}

function SpecRow({ spec }: { spec: Spec }) {
  const qc = useQueryClient();
  const [d, setD] = useState(spec);
  useEffect(() => setD(spec), [spec]);
  const dirty = JSON.stringify(d) !== JSON.stringify(spec);
  const save = useMutation({
    mutationFn: async () => {
      const { data: { user } } = await supabase.auth.getUser();
      const { error } = await supabase.from('fno_instrument_specs').update({
        lot_size: Number(d.lot_size), strike_step: Number(d.strike_step), tick_size: Number(d.tick_size), expiry_weekday: Number(d.expiry_weekday),
        weekly_expiry: d.weekly_expiry, is_active: d.is_active, review_due: d.review_due || null, notes: d.notes, updated_at: new Date().toISOString(), updated_by: user?.id ?? null,
        contract_months: d.contract_months,
      }).eq('symbol', spec.symbol);
      if (error) throw error;
    },
    onSuccess: () => { toast({ title: `${spec.symbol} saved` }); void qc.invalidateQueries({ queryKey: ['admin-fno-specs'] }); void qc.invalidateQueries({ queryKey: ['fno-runtime-config'] }); },
    onError: (e: Error) => toast({ title: 'Save failed', description: e.message, variant: 'destructive' }),
  });
  const overdue = !!d.review_due && d.review_due < today();
  const num = (k: 'lot_size' | 'strike_step' | 'tick_size') => <Input inputMode="decimal" value={String(d[k])} onChange={e => setD({ ...d, [k]: e.target.value as unknown as number })} className="h-9 w-20 bg-transparent px-2 font-mono text-xs" aria-label={`${spec.symbol} ${k}`} />;
  return (
    <tr className="border-t border-border/50 align-middle">
      <td className="py-2 pr-2"><p className="font-mono text-xs font-semibold">{spec.symbol}</p><p className="text-[10px] text-muted-foreground">{spec.exchange} · {spec.name}</p>{spec.kind === 'stock' && <textarea aria-label={`${spec.symbol} contract months`} className="mt-1 h-20 w-64 rounded-md border border-border bg-background p-1 font-mono text-xs" defaultValue={JSON.stringify(d.contract_months)} onBlur={e => { try { const months = JSON.parse(e.target.value); if (months && typeof months === 'object' && !Array.isArray(months)) setD({ ...d, contract_months: months }); } catch { toast({ title: 'Invalid contract month values', variant: 'destructive' }); } }} />}{spec.source_url && <a href={spec.source_url} target="_blank" rel="noreferrer" className="block text-xs text-primary">NSE source</a>}</td>
      <td className="pr-2">{num('lot_size')}</td>
      <td className="pr-2">{num('strike_step')}</td>
      <td className="pr-2">{num('tick_size')}</td>
      <td className="pr-2"><select value={d.expiry_weekday} onChange={e => setD({ ...d, expiry_weekday: Number(e.target.value) })} className="h-9 rounded-md border border-border bg-transparent px-1 text-xs" aria-label={`${spec.symbol} expiry weekday`}>{[1, 2, 3, 4, 5].map(w => <option key={w} value={w}>{WEEKDAYS[w]}</option>)}</select></td>
      <td className="pr-2"><Switch checked={d.weekly_expiry} onCheckedChange={v => setD({ ...d, weekly_expiry: v })} aria-label={`${spec.symbol} weekly expiry`} /></td>
      <td className="pr-2"><Switch checked={d.is_active} onCheckedChange={v => setD({ ...d, is_active: v })} aria-label={`${spec.symbol} active`} /></td>
      <td className="pr-2"><Input type="date" value={d.review_due ?? ''} onChange={e => setD({ ...d, review_due: e.target.value })} className={cn('h-9 w-36 bg-transparent px-2 text-xs', overdue && 'border-warning text-warning')} aria-label={`${spec.symbol} review due`} /></td>
      <td><Button size="sm" className="h-9" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>{save.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}Save</Button></td>
    </tr>
  );
}

function Instruments() {
  const { data, isLoading, error } = useQuery({ queryKey: ['admin-fno-specs'], queryFn: async () => { const { data, error } = await supabase.from('fno_instrument_specs').select('*').order('sort_order'); if (error) throw error; return data as Spec[]; } });
  const overdue = (data ?? []).filter(s => s.review_due && s.review_due < today()).length;
  return (
    <Card className="space-y-3 border-border/50 bg-muted/30 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Instruments & lot sizes</h2>{overdue > 0 && <Badge className="bg-warning/20 text-warning">{overdue} due for review against the latest exchange circular</Badge>}</div>
      {isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {error && <p className="text-sm text-destructive">{(error as Error).message}</p>}
      {data && <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-xs">
        <thead className="text-[10px] uppercase text-muted-foreground"><tr><th className="py-1">Instrument</th><th>Lot</th><th>Strike step</th><th>Tick</th><th>Expiry day</th><th>Weekly</th><th>Active</th><th>Review due</th><th /></tr></thead>
        <tbody>{data.map(s => <SpecRow key={s.symbol} spec={s} />)}</tbody>
      </table></div>}
      <p className="text-xs text-muted-foreground">Lot-size changes apply to new orders; open positions keep the lot size they were opened with.</p>
    </Card>
  );
}

function Holidays() {
  const qc = useQueryClient();
  const [form, setForm] = useState({ date: '', exchange: 'NSE', name: '' });
  const { data } = useQuery({ queryKey: ['admin-holidays'], queryFn: async () => { const { data, error } = await supabase.from('trading_holidays').select('*').gte('holiday_date', `${new Date().getFullYear() - 1}-01-01`).order('holiday_date'); if (error) throw error; return data as Holiday[]; } });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['admin-holidays'] }); void qc.invalidateQueries({ queryKey: ['fno-runtime-config'] }); };
  const add = useMutation({
    mutationFn: async () => {
      const { data: { user } } = await supabase.auth.getUser();
      const { error } = await supabase.from('trading_holidays').insert({ holiday_date: form.date, exchange: form.exchange, name: form.name.trim(), updated_by: user?.id ?? null });
      if (error) throw error;
    },
    onSuccess: () => { toast({ title: 'Holiday added' }); setForm(f => ({ ...f, date: '', name: '' })); refresh(); },
    onError: (e: Error) => toast({ title: 'Add failed', description: e.message, variant: 'destructive' }),
  });
  const remove = useMutation({
    mutationFn: async (h: Holiday) => { const { error } = await supabase.from('trading_holidays').delete().eq('holiday_date', h.holiday_date).eq('exchange', h.exchange); if (error) throw error; },
    onSuccess: () => { toast({ title: 'Holiday removed' }); refresh(); },
    onError: (e: Error) => toast({ title: 'Remove failed', description: e.message, variant: 'destructive' }),
  });
  const t = today();
  const upcoming = (data ?? []).filter(h => h.holiday_date >= t);
  return (
    <Card className="space-y-3 border-border/50 bg-muted/30 p-4">
      <h2 className="font-semibold">Trading holidays</h2>
      <div className="grid gap-2 sm:grid-cols-[160px_100px_minmax(0,1fr)_auto]">
        <Input type="date" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} className="bg-transparent" aria-label="Holiday date" />
        <select value={form.exchange} onChange={e => setForm({ ...form, exchange: e.target.value })} className="h-10 rounded-md border border-border bg-transparent px-2 text-sm" aria-label="Exchange">{['NSE', 'BSE', 'NYSE'].map(x => <option key={x}>{x}</option>)}</select>
        <Input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="Holiday name" maxLength={80} className="bg-transparent" aria-label="Holiday name" />
        <Button disabled={!form.date || !form.name.trim() || add.isPending} onClick={() => add.mutate()}><CalendarPlus className="h-4 w-4" />Add</Button>
      </div>
      <p className="text-xs text-muted-foreground">NSE full-day holidays drive F&O sessions, expiry shifts (e.g. a Tuesday holiday moves expiry to Monday) and settlement.</p>
      <ul className="divide-y divide-border/50 text-sm">
        {upcoming.map(h => (
          <li key={`${h.holiday_date}-${h.exchange}`} className="flex items-center justify-between gap-2 py-2">
            <span className="min-w-0"><span className="font-mono text-xs">{h.holiday_date}</span> <Badge variant="outline" className="ml-1 h-5 px-1.5 text-[10px]">{h.exchange}</Badge> <span className="ml-1">{h.name}</span></span>
            <Button variant="ghost" size="icon" className="h-9 w-9" aria-label={`Remove ${h.name}`} onClick={() => remove.mutate(h)}><Trash2 className="h-4 w-4" /></Button>
          </li>
        ))}
        {upcoming.length === 0 && <li className="py-2 text-muted-foreground">No upcoming holidays recorded.</li>}
      </ul>
    </Card>
  );
}

export default function AdminFnoPage() {
  return (
    <div className="space-y-4">
      <div><h1 className="text-2xl font-semibold tracking-tight">F&O Controls</h1><p className="mt-1 text-sm text-muted-foreground">Switches, contract specs and the holiday calendar — live without an app release.</p></div>
      <Switches />
      <Instruments />
      <Holidays />
    </div>
  );
}
