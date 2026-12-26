import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Search, Trash2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';
import { needsConfirm, saveFlag } from '@/components/admin/adminFlags';
import { AdminError, AdminPageHeader } from '@/components/admin/AdminPage';
import { useConfirm } from '@/components/admin/useConfirm';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { toast } from '@/hooks/use-toast';
import { errorMessage, savedRows } from '@/lib/adminRequests';
import { useAllFlags, type FeatureFlag } from '@/lib/featureFlags';
import { cn } from '@/lib/utils';
import { parseContractMonths } from '../../../supabase/functions/_shared/options/instruments';
import type { Segment, SpecialSession } from '../../../supabase/functions/_shared/tradingCalendar';

type Spec = Database['public']['Tables']['fno_instrument_specs']['Row'];
type Holiday = Database['public']['Tables']['trading_holidays']['Row'];
type Months = ReturnType<typeof parseContractMonths>;

const SWITCHES = [
  { key: 'fno_enabled', title: 'F&O section', hint: 'Shows the F&O area in the app.' },
  { key: 'fno_trading_kill', title: 'Stop new orders', hint: 'While on, nobody can place a new F&O practice order. The chain and open positions stay visible.' },
  { key: 'fno_ai_enabled', title: 'F&O AI Insight', hint: 'Explains the chain and strategies.' },
];
// min and max are what the server accepts; it moves anything else to the nearest limit.
const NUMBERS = [
  { key: 'free_chain_poll_seconds', title: 'Chain refresh, Free and Basic', unit: 'seconds', min: 0.1, max: 120 },
  { key: 'pro_chain_poll_seconds', title: 'Chain refresh, Pro and Elite', unit: 'seconds', min: 0.1, max: 120 },
  { key: 'fno_chain_poll_seconds', title: 'Fastest refresh for anyone', unit: 'seconds', min: 0.1, max: 120 },
  { key: 'fno_degraded_poll_seconds', title: 'Refresh when closed or data is delayed', unit: 'seconds', min: 0.1, max: 120 },
  { key: 'fno_margin_pct', title: 'Margin for futures and sold options', unit: '%', min: 3, max: 50 },
  { key: 'fno_free_replay_dates', title: 'Replay days on Free', unit: 'days', min: 1, max: 100, whole: true },
];
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const indiaToday = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const failed = (title: string, e: unknown) => toast({ title, description: errorMessage(e), variant: 'destructive' });

export default function AdminFnoPage() {
  return (
    <div className="space-y-4">
      <AdminPageHeader title="F&O controls" description="Switches, contract details and market holidays. Open apps follow within seconds, the server within a minute." />
      <Switches />
      <Instruments />
      <Holidays />
      <SpecialSessions />
    </div>
  );
}

function Switches() {
  const flags = useAllFlags();
  const { confirm, dialog } = useConfirm();
  const [busy, setBusy] = useState(false);
  const toggle = async (flag: FeatureFlag, title: string, hint: string, enabled: boolean) => {
    if (needsConfirm(flag, enabled) && await confirm({ title: `Turn ${enabled ? 'on' : 'off'} "${title}"?`, description: `${hint} This changes every open app within seconds.`, confirmLabel: enabled ? 'Turn on' : 'Turn off', destructive: true }) === null) return;
    setBusy(true);
    try { await saveFlag(flag, { enabled }); toast({ title: `${title} is ${enabled ? 'on' : 'off'}` }); } catch (e) { failed('Not changed', e); }
    setBusy(false);
  };
  return (
    <Card className="border-border/50 bg-muted/30 p-4">
      <h2 className="font-semibold">Switches</h2>
      <ul className="mt-2 divide-y divide-border/50">
        {SWITCHES.map(({ key, title, hint }) => {
          const flag = flags[key];
          return (
            <li key={key} className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0"><p className={cn('text-sm font-medium', key === 'fno_trading_kill' && flag?.enabled && 'text-destructive')}>{title}</p><p className="text-xs text-muted-foreground">{hint}</p></div>
              {flag ? <Switch checked={flag.enabled} disabled={busy} onCheckedChange={(v) => toggle(flag, title, hint, v)} aria-label={title} /> : <span className="text-xs text-muted-foreground">Not set up</span>}
            </li>
          );
        })}
        {NUMBERS.map((n) => <NumberSetting key={n.key} setting={n} flag={flags[n.key]} />)}
      </ul>
      {dialog}
    </Card>
  );
}

function NumberSetting({ setting: s, flag }: { setting: typeof NUMBERS[number]; flag?: FeatureFlag }) {
  const saved = flag?.value == null ? '' : String(flag.value);
  const [text, setText] = useState(saved);
  const [saving, setSaving] = useState(false);
  useEffect(() => setText(saved), [saved]);
  const value = Number(text);
  const valid = text.trim() !== '' && Number.isFinite(value) && value >= s.min && value <= s.max && (!s.whole || Number.isInteger(value));
  const save = async () => {
    if (!flag) return;
    setSaving(true);
    try { await saveFlag(flag, { value }); toast({ title: 'Saved', description: `${s.title}: ${value} ${s.unit}` }); } catch (e) { failed('Not saved', e); }
    setSaving(false);
  };
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="min-w-[11rem] flex-1">
        <Label htmlFor={s.key} className="text-sm font-medium">{s.title}</Label>
        <p className={cn('text-xs', flag && !valid && text !== saved ? 'text-destructive' : 'text-muted-foreground')}>{flag ? `${s.min} to ${s.max} ${s.unit}` : 'Not set up'}</p>
      </div>
      <div className="flex gap-2">
        <Input id={s.key} type="number" inputMode="decimal" min={s.min} max={s.max} step="any" disabled={!flag} value={text} aria-invalid={!valid} onChange={(e) => setText(e.target.value)} className="w-24 tabular-nums" />
        <Button size="sm" variant="outline" className="h-10" disabled={!flag || !valid || text === saved || saving} onClick={save}>{saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Save</Button>
      </div>
    </li>
  );
}

function Instruments() {
  const [search, setSearch] = useState('');
  const [onlyDue, setOnlyDue] = useState(false);
  const [limit, setLimit] = useState(30);
  const [editing, setEditing] = useState<Spec | null>(null);
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-fno-specs'],
    queryFn: async () => { const { data, error } = await supabase.from('fno_instrument_specs').select('*').order('sort_order'); if (error) throw error; return data as Spec[]; },
  });
  const today = indiaToday();
  const isDue = (s: Spec) => !!s.review_due && s.review_due < today;
  const dueCount = (data ?? []).filter(isDue).length;
  const q = search.trim().toLowerCase();
  const list = (data ?? []).filter((s) => (!onlyDue || isDue(s)) && (!q || s.symbol.toLowerCase().includes(q) || s.name.toLowerCase().includes(q)));
  return (
    <Card className="border-border/50 bg-muted/30 p-4">
      <h2 className="font-semibold">Contracts and lot sizes</h2>
      <p className="mb-3 mt-1 text-xs text-muted-foreground">A new lot size applies to new orders. Open positions keep the lot size they were opened with.</p>
      <AdminError message={error ? errorMessage(error) : null} onRetry={() => void refetch()} />
      {isLoading && <p className="py-6 text-center text-sm text-muted-foreground">Loading…</p>}
      {data && <>
        <div className="mb-2 flex flex-wrap gap-2">
          <div className="relative min-w-[12rem] flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" value={search} onChange={(e) => { setSearch(e.target.value); setLimit(30); }} placeholder={`Search ${data.length} contracts`} aria-label="Search contracts" className="pl-9" />
          </div>
          <Button variant={onlyDue ? 'secondary' : 'outline'} aria-pressed={onlyDue} onClick={() => { setOnlyDue(!onlyDue); setLimit(30); }}>Due for a check ({dueCount})</Button>
        </div>
        <ul className="divide-y divide-border/50">
          {list.slice(0, limit).map((s) => (
            <li key={s.symbol} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <div className="text-sm font-medium">{s.symbol} <span className="text-xs font-normal text-muted-foreground">{s.exchange}</span>{!s.is_active && <Badge variant="outline" className="ml-2 text-[10px] font-normal">Hidden</Badge>}</div>
                <p className="text-xs text-muted-foreground">Lot {s.lot_size}, strikes every {s.strike_step}, expires {WEEKDAYS[s.expiry_weekday - 1]}{s.weekly_expiry ? ' each week' : ' each month'}</p>
                {isDue(s) && <p className="text-xs text-warning">Check was due {day(s.review_due!)}</p>}
              </div>
              <Button size="sm" variant="outline" onClick={() => setEditing(s)} aria-label={`Edit ${s.symbol}`}>Edit</Button>
            </li>
          ))}
          {list.length === 0 && <li className="py-6 text-center text-sm text-muted-foreground">No contract matches.</li>}
        </ul>
        {list.length > limit && <Button variant="outline" className="mt-3 w-full" onClick={() => setLimit(limit + 60)}>Show more ({list.length - limit} left)</Button>}
      </>}
      {editing && <SpecEditor spec={editing} onClose={() => setEditing(null)} />}
    </Card>
  );
}

const positive = (text: string) => text.trim() !== '' && Number.isFinite(Number(text)) && Number(text) > 0;
const validLot = (text: string) => positive(text) && Number.isInteger(Number(text)) && Number(text) <= 100_000;
const steps = (text: string) => text.split(/[\s,]+/).filter(Boolean).map(Number);

function SpecEditor({ spec, onClose }: { spec: Spec; onClose: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ lot_size: String(spec.lot_size), strike_step: String(spec.strike_step), tick_size: String(spec.tick_size), expiry_weekday: spec.expiry_weekday, weekly_expiry: spec.weekly_expiry, is_active: spec.is_active, review_due: spec.review_due ?? '' });
  const savedMonths = useMemo<Months>(() => parseContractMonths(spec.contract_months), [spec]);
  const [months, setMonths] = useState(() => Object.entries(savedMonths).sort().map(([month, m]) => ({ month, lot: String(m.lot_size), steps: (m.strike_steps?.length ? m.strike_steps : [m.strike_step]).join(', ') })));
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const monthValid = (m: typeof months[number]) => validLot(m.lot) && steps(m.steps).length > 0 && steps(m.steps).every((n) => Number.isFinite(n) && n > 0);
  const valid = validLot(form.lot_size) && positive(form.strike_step) && positive(form.tick_size) && months.every(monthValid);

  const save = async () => {
    setSaving(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const contract_months = Object.fromEntries(months.map((m) => { const all = steps(m.steps); return [m.month, { lot_size: Number(m.lot), strike_step: Math.min(...all), strike_steps: all }]; }));
      await savedRows(supabase.from('fno_instrument_specs').update({
        lot_size: Number(form.lot_size), strike_step: Number(form.strike_step), tick_size: Number(form.tick_size), expiry_weekday: form.expiry_weekday,
        weekly_expiry: form.weekly_expiry, is_active: form.is_active, review_due: form.review_due || null, updated_at: new Date().toISOString(), updated_by: user?.id ?? null,
        ...(months.length && { contract_months }),
      }).eq('symbol', spec.symbol).select('symbol'));
      toast({ title: `${spec.symbol} saved` });
      void qc.invalidateQueries({ queryKey: ['admin-fno-specs'] });
      void qc.invalidateQueries({ queryKey: ['fno-runtime-config'] });
      onClose();
    } catch (e) { failed('Contract not saved', e); setSaving(false); }
  };
  const numberField = (key: 'lot_size' | 'strike_step' | 'tick_size', label: string, ok: boolean) => (
    <div className="space-y-1.5"><Label htmlFor={`spec-${key}`}>{label}</Label><Input id={`spec-${key}`} type="number" inputMode="decimal" min={0} step="any" value={form[key]} aria-invalid={!ok} onChange={(e) => set({ [key]: e.target.value })} className={cn(!ok && '!border-destructive')} /></div>
  );
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>{spec.symbol}</DialogTitle><DialogDescription>{spec.name}, {spec.exchange}{spec.source_url && /^https:\/\//.test(spec.source_url) && <>. <a href={spec.source_url} target="_blank" rel="noreferrer" className="text-primary underline underline-offset-2">Exchange file</a></>}</DialogDescription></DialogHeader>
        <div className="grid grid-cols-3 gap-3">
          {numberField('lot_size', 'Lot size', validLot(form.lot_size))}
          {numberField('strike_step', 'Strike step', positive(form.strike_step))}
          {numberField('tick_size', 'Price step', positive(form.tick_size))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5"><Label htmlFor="spec-expiry">Expiry day</Label><select id="spec-expiry" value={form.expiry_weekday} onChange={(e) => set({ expiry_weekday: Number(e.target.value) })} className="h-10 w-full rounded-md border border-border bg-background px-3 text-sm">{WEEKDAYS.map((w, i) => <option key={w} value={i + 1}>{w}</option>)}</select></div>
          <div className="space-y-1.5"><Label htmlFor="spec-review">Check again on</Label><Input id="spec-review" type="date" value={form.review_due} onChange={(e) => set({ review_due: e.target.value })} /></div>
        </div>
        <label className="flex items-center justify-between gap-3 text-sm">Has weekly expiries<Switch checked={form.weekly_expiry} onCheckedChange={(v) => set({ weekly_expiry: v })} /></label>
        <label className="flex items-center justify-between gap-3 text-sm">Shown in the app<Switch checked={form.is_active} onCheckedChange={(v) => set({ is_active: v })} /></label>
        {months.length > 0 && (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">By contract month</legend>
            <p className="text-xs text-muted-foreground">These win over the values above for that month. Separate several strike steps with commas.</p>
            {months.map((m, i) => (
              <div key={m.month} className="grid grid-cols-[5rem_1fr_1.4fr] items-center gap-2 text-sm">
                <span className="tabular-nums">{m.month}</span>
                <Input inputMode="numeric" aria-label={`Lot size in ${m.month}`} value={m.lot} aria-invalid={!validLot(m.lot)} onChange={(e) => setMonths(months.map((x, j) => (j === i ? { ...x, lot: e.target.value } : x)))} className={cn(!validLot(m.lot) && '!border-destructive')} />
                <Input aria-label={`Strike steps in ${m.month}`} value={m.steps} aria-invalid={!monthValid(m)} onChange={(e) => setMonths(months.map((x, j) => (j === i ? { ...x, steps: e.target.value } : x)))} className={cn(!monthValid(m) && '!border-destructive')} />
              </div>
            ))}
          </fieldset>
        )}
        <DialogFooter className="gap-2"><Button variant="outline" size="sm" disabled={saving} onClick={onClose}>Cancel</Button><Button size="sm" disabled={!valid || saving} onClick={save}>{saving && <Loader2 className="h-4 w-4 animate-spin" />} Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const SEGMENTS: { label: string; segments: Segment[] }[] = [
  { label: 'Shares and F&O (NSE, BSE)', segments: ['IN', 'FNO'] },
  { label: 'Shares, F&O and commodities', segments: ['IN', 'FNO', 'MCX'] },
  { label: 'Commodities (MCX)', segments: ['MCX'] },
  { label: 'US shares', segments: ['US'] },
];
const SEGMENT_NAME: Record<Segment, string> = { IN: 'Shares', FNO: 'F&O', MCX: 'Commodities', US: 'US shares' };
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the generated types are older than this table
const specialTable = () => (supabase as any).from('special_sessions');

/** Muhurat trading and other days with their own hours. App, orders and messages follow this list. */
function SpecialSessions() {
  const qc = useQueryClient();
  const { confirm, dialog } = useConfirm();
  const [form, setForm] = useState({ date: '', name: 'Muhurat trading', opens: '', closes: '', group: 0 });
  const [busy, setBusy] = useState(false);
  const today = indiaToday();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-special-sessions'],
    queryFn: async () => {
      const { data, error } = await specialTable().select('*').gte('session_date', indiaToday()).order('session_date');
      if (error) throw error;
      return data as SpecialSession[];
    },
  });
  const change = async (done: string, action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
      toast({ title: done });
      for (const key of ['admin-special-sessions', 'fno-runtime-config', 'trading-holidays']) void qc.invalidateQueries({ queryKey: [key] });
      return true;
    } catch (e) { failed('Special session not changed', e); return false; } finally { setBusy(false); }
  };
  const add = async () => {
    const ok = await change('Special session added', async () => {
      const { data: { user } } = await supabase.auth.getUser();
      const rows = SEGMENTS[form.group].segments.map((segment) => ({ segment, session_date: form.date, opens: form.opens, closes: form.closes, name: form.name.trim(), updated_by: user?.id ?? null }));
      await savedRows(specialTable().upsert(rows, { onConflict: 'segment,session_date' }).select('segment'));
    });
    if (ok) setForm((f) => ({ ...f, date: '', opens: '', closes: '' }));
  };
  const remove = async (s: SpecialSession) => {
    if (await confirm({ title: `Remove ${s.name}?`, description: `${SEGMENT_NAME[s.segment]} then follow their usual hours on ${day(s.session_date)}.`, confirmLabel: 'Remove session', destructive: true }) === null) return;
    await change('Special session removed', () => savedRows(specialTable().delete().eq('segment', s.segment).eq('session_date', s.session_date).select('segment')));
  };
  const valid = form.date >= today && form.name.trim() && form.opens && form.closes && form.opens < form.closes;
  return (
    <Card className="border-border/50 bg-muted/30 p-4">
      <h2 className="font-semibold">Special sessions</h2>
      <p className="mb-3 mt-1 text-xs text-muted-foreground">For Muhurat trading, half days and other days with their own hours, in the local time of the exchange. The market then counts as open, on a holiday or weekend too, and users with market messages hear about it an hour before, at the start and at the end.</p>
      <form className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[150px_minmax(0,1fr)_110px_110px_220px_auto]" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <Input type="date" min={today} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} aria-label="Date of the session" />
        <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Name, such as Muhurat trading" maxLength={60} aria-label="Name of the session" />
        <Input type="time" value={form.opens} onChange={(e) => setForm({ ...form, opens: e.target.value })} aria-label="Opens at" />
        <Input type="time" value={form.closes} onChange={(e) => setForm({ ...form, closes: e.target.value })} aria-label="Closes at" />
        <select value={form.group} onChange={(e) => setForm({ ...form, group: Number(e.target.value) })} className="h-10 rounded-md border border-border bg-background px-2 text-sm" aria-label="Markets">{SEGMENTS.map((g, i) => <option key={g.label} value={i}>{g.label}</option>)}</select>
        <Button type="submit" disabled={!valid || busy}>Add</Button>
      </form>
      {!!form.opens && !!form.closes && form.opens >= form.closes && <p className="mt-2 text-xs text-warning">The session has to end after it starts, on the same day.</p>}
      <div className="mt-3"><AdminError message={error ? errorMessage(error) : null} onRetry={() => void refetch()} /></div>
      <ul className="divide-y divide-border/50 text-sm">
        {data?.map((s) => (
          <li key={`${s.segment}-${s.session_date}`} className="flex items-center justify-between gap-2 py-1.5">
            <span className="min-w-0"><span className="font-medium">{s.name}</span><span className="block text-xs text-muted-foreground">{day(s.session_date)}, {s.opens.slice(0, 5)} to {s.closes.slice(0, 5)}, {SEGMENT_NAME[s.segment]}</span></span>
            <Button variant="ghost" size="icon" disabled={busy} aria-label={`Remove ${s.name} for ${SEGMENT_NAME[s.segment]} on ${day(s.session_date)}`} onClick={() => remove(s)}><Trash2 className="h-4 w-4" /></Button>
          </li>
        ))}
        {!error && !data?.length && <li className="py-4 text-center text-muted-foreground">{isLoading ? 'Loading…' : 'None entered. New York half days and commodity evenings of 2027 are built in.'}</li>}
      </ul>
      {dialog}
    </Card>
  );
}

function Holidays() {
  const qc = useQueryClient();
  const { confirm, dialog } = useConfirm();
  const [form, setForm] = useState({ date: '', exchange: 'NSE', name: '' });
  const [busy, setBusy] = useState(false);
  const today = indiaToday();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-holidays'],
    queryFn: async () => { const { data, error } = await supabase.from('trading_holidays').select('*').gte('holiday_date', indiaToday()).order('holiday_date'); if (error) throw error; return data as Holiday[]; },
  });
  const change = async (done: string, action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
      toast({ title: done });
      void qc.invalidateQueries({ queryKey: ['admin-holidays'] });
      void qc.invalidateQueries({ queryKey: ['fno-runtime-config'] });
      return true;
    } catch (e) { failed('Holiday not changed', e); return false; } finally { setBusy(false); }
  };
  const duplicate = data?.some((h) => h.holiday_date === form.date && h.exchange === form.exchange);
  const weekend = !!form.date && [0, 6].includes(new Date(`${form.date}T00:00:00Z`).getUTCDay());
  const add = async () => {
    const ok = await change('Holiday added', async () => {
      const { data: { user } } = await supabase.auth.getUser();
      await savedRows(supabase.from('trading_holidays').insert({ holiday_date: form.date, exchange: form.exchange, name: form.name.trim(), updated_by: user?.id ?? null }).select('holiday_date'));
    });
    if (ok) setForm((f) => ({ ...f, date: '', name: '' }));
  };
  const remove = async (h: Holiday) => {
    if (await confirm({ title: `Remove ${h.name}?`, description: `${h.exchange} is then treated as open on ${day(h.holiday_date)}, and expiry dates around it can move.`, confirmLabel: 'Remove holiday', destructive: true }) === null) return;
    await change('Holiday removed', () => savedRows(supabase.from('trading_holidays').delete().eq('holiday_date', h.holiday_date).eq('exchange', h.exchange).select('holiday_date')));
  };
  return (
    <Card className="border-border/50 bg-muted/30 p-4">
      <h2 className="font-semibold">Market holidays</h2>
      <p className="mb-3 mt-1 text-xs text-muted-foreground">NSE holidays close F&O for the day and move expiries that fall on them to the trading day before.</p>
      <form className="grid gap-2 sm:grid-cols-[160px_100px_minmax(0,1fr)_auto]" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <Input type="date" min={today} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} aria-label="Holiday date" />
        <select value={form.exchange} onChange={(e) => setForm({ ...form, exchange: e.target.value })} className="h-10 rounded-md border border-border bg-background px-2 text-sm" aria-label="Exchange">{['NSE', 'BSE', 'NYSE'].map((x) => <option key={x}>{x}</option>)}</select>
        <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Name of the holiday" maxLength={80} aria-label="Name of the holiday" />
        <Button type="submit" disabled={!form.date || form.date < today || !form.name.trim() || duplicate || busy}>Add</Button>
      </form>
      {(duplicate || weekend) && <p className="mt-2 text-xs text-warning">{duplicate ? 'This day is in the list already.' : 'This is a weekend, so the market is closed anyway.'}</p>}
      <div className="mt-3"><AdminError message={error ? errorMessage(error) : null} onRetry={() => void refetch()} /></div>
      <ul className="divide-y divide-border/50 text-sm">
        {data?.map((h) => (
          <li key={`${h.holiday_date}-${h.exchange}`} className="flex items-center justify-between gap-2 py-1.5">
            <span className="min-w-0"><span className="font-medium">{h.name}</span><span className="block text-xs text-muted-foreground">{day(h.holiday_date)}, {h.exchange}</span></span>
            <Button variant="ghost" size="icon" disabled={busy} aria-label={`Remove ${h.name} on ${day(h.holiday_date)}`} onClick={() => remove(h)}><Trash2 className="h-4 w-4" /></Button>
          </li>
        ))}
        {!error && !data?.length && <li className="py-4 text-center text-muted-foreground">{isLoading ? 'Loading…' : 'No holidays ahead. Add the next exchange calendar.'}</li>}
      </ul>
      {dialog}
    </Card>
  );
}
