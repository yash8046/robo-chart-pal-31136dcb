import { useMemo, useState } from 'react';
import { useAllFlags, FeatureFlag, flagStore } from '@/lib/featureFlags';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Search, Flag, Zap, Plus, AlertOctagon, Save, X } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Slider } from '@/components/ui/slider';

const CATEGORIES = ['all', 'ai', 'trading', 'monetization', 'auth', 'notifications', 'ui', 'general'];

export default function AdminFlagsPage() {
  const flags = useAllFlags();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [editing, setEditing] = useState<FeatureFlag | null>(null);
  const [creating, setCreating] = useState(false);

  const list = useMemo(() => {
    return Object.values(flags)
      .filter((f) => category === 'all' || f.category === category)
      .filter((f) => !search || f.key.includes(search.toLowerCase()) || f.name.toLowerCase().includes(search.toLowerCase()))
      .sort((a, b) => (b.is_kill_switch ? 1 : 0) - (a.is_kill_switch ? 1 : 0) || a.name.localeCompare(b.name));
  }, [flags, search, category]);

  const toggle = async (flag: FeatureFlag) => {
    const next = { ...flag, enabled: !flag.enabled, updated_at: new Date().toISOString() };
    flagStore.upsertLocal(next);
    const { error } = await supabase.from('feature_flags').update({ enabled: next.enabled }).eq('key', flag.key);
    if (error) { flagStore.upsertLocal(flag); toast({ title: 'Toggle failed', description: error.message, variant: 'destructive' }); }
    else toast({ title: `${flag.name} ${!flag.enabled ? 'enabled' : 'disabled'}` });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Feature Flags</h1>
          <p className="mt-1 text-sm text-muted-foreground">{Object.keys(flags).length} flags · realtime sync to all clients</p>
        </div>
        <Button onClick={() => setCreating(true)} size="sm"><Plus className="h-4 w-4" /> New flag</Button>
      </div>

      <Card className="flex flex-col gap-3 border-white/5 bg-white/[0.02] p-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input placeholder="Search flags…" value={search} onChange={(e) => setSearch(e.target.value)} className="border-white/5 bg-transparent pl-9" />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((c) => (
            <button
              key={c}
              onClick={() => setCategory(c)}
              className={cn(
                'rounded-md px-2.5 py-1 text-xs capitalize transition-colors',
                category === c ? 'bg-primary/20 text-primary' : 'text-muted-foreground hover:bg-white/5',
              )}
            >{c}</button>
          ))}
        </div>
      </Card>

      <div className="grid gap-2">
        {list.length === 0 ? (
          <Card className="border-dashed border-white/10 bg-white/[0.02] p-12 text-center text-sm text-muted-foreground">No flags match.</Card>
        ) : list.map((f) => (
          <Card key={f.key} className="group grid grid-cols-[auto,minmax(0,1fr),auto] items-start gap-3 border-white/5 bg-white/[0.02] p-3 transition-colors hover:bg-white/[0.04]">
            <div className={cn('mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-md',
              f.is_kill_switch ? 'bg-destructive/15 text-destructive' : f.enabled ? 'bg-emerald-500/15 text-emerald-400' : 'bg-white/5 text-muted-foreground')}>
              {f.is_kill_switch ? <AlertOctagon className="h-4 w-4" /> : <Flag className="h-4 w-4" />}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="min-w-0 max-w-full truncate font-medium">{f.name}</span>
                <Badge variant="outline" className="h-5 px-1.5 text-[10px] capitalize">{f.category}</Badge>
                {f.is_kill_switch && <Badge className="h-5 bg-destructive/20 px-1.5 text-[10px] text-destructive">Kill switch</Badge>}
                {f.value !== null && f.value !== undefined && (
                  <code className="max-w-full truncate rounded bg-white/5 px-1.5 py-0.5 text-[10px] text-muted-foreground">value: {JSON.stringify(f.value)}</code>
                )}
              </div>
              <div className="mt-0.5 truncate text-xs text-muted-foreground">{f.description || f.key}</div>
              {f.rollout_percentage < 100 && (
                <div className="mt-2 flex items-center gap-2 text-[10px] text-muted-foreground">
                  <Zap className="h-3 w-3" /> Rollout {f.rollout_percentage}%
                  <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/5">
                    <div className="h-full bg-primary" style={{ width: `${f.rollout_percentage}%` }} />
                  </div>
                </div>
              )}
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1.5">
              <Switch
                checked={f.enabled}
                onCheckedChange={() => toggle(f)}
                className="relative z-10 data-[state=unchecked]:bg-muted-foreground/40"
              />
              <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setEditing(f)}>Edit</Button>
            </div>
          </Card>
        ))}
      </div>

      {editing && <FlagEditor flag={editing} onClose={() => setEditing(null)} />}
      {creating && <FlagEditor flag={null} onClose={() => setCreating(false)} />}
    </div>
  );
}

function FlagEditor({ flag, onClose }: { flag: FeatureFlag | null; onClose: () => void }) {
  const isNew = !flag;
  const [form, setForm] = useState({
    key: flag?.key || '',
    name: flag?.name || '',
    description: flag?.description || '',
    category: flag?.category || 'general',
    enabled: flag?.enabled ?? false,
    rollout_percentage: flag?.rollout_percentage ?? 100,
    value_str: flag?.value !== null && flag?.value !== undefined ? JSON.stringify(flag.value) : 'null',
    is_kill_switch: flag?.is_kill_switch ?? false,
  });
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    let parsedValue: any = null;
    try { parsedValue = JSON.parse(form.value_str); } catch { toast({ title: 'Invalid JSON in value', variant: 'destructive' }); setSaving(false); return; }
    const payload = {
      key: form.key,
      name: form.name,
      description: form.description || null,
      category: form.category,
      enabled: form.enabled,
      rollout_percentage: Math.min(100, Math.max(0, form.rollout_percentage)),
      value: parsedValue,
      is_kill_switch: form.is_kill_switch,
    };
    const { error } = isNew
      ? await supabase.from('feature_flags').insert(payload)
      : await supabase.from('feature_flags').update(payload).eq('key', flag!.key);
    setSaving(false);
    if (error) toast({ title: 'Save failed', description: error.message, variant: 'destructive' });
    else { flagStore.load(true); toast({ title: isNew ? 'Flag created' : 'Flag updated' }); onClose(); }
  };

  const remove = async () => {
    if (!flag) return;
    if (!confirm(`Delete flag "${flag.key}"? Code referencing it will fall back.`)) return;
    const { error } = await supabase.from('feature_flags').delete().eq('key', flag.key);
    if (error) toast({ title: 'Delete failed', description: error.message, variant: 'destructive' });
    else { flagStore.load(true); toast({ title: 'Flag deleted' }); onClose(); }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="flex max-h-[92dvh] w-[calc(100vw-1rem)] flex-col gap-0 overflow-hidden border-border bg-card p-0 text-foreground sm:max-w-xl">
        <DialogHeader className="shrink-0 space-y-0 border-b border-border px-5 py-4 pr-12 text-left">
          <DialogTitle className="flex min-w-0 items-center gap-2 text-base text-foreground">
            <span className={cn('grid h-7 w-7 shrink-0 place-items-center rounded-md',
              form.is_kill_switch ? 'bg-destructive/15 text-destructive' : 'bg-primary/15 text-primary')}>
              {form.is_kill_switch ? <AlertOctagon className="h-3.5 w-3.5" /> : <Flag className="h-3.5 w-3.5" />}
            </span>
            <span className="min-w-0 truncate">{isNew ? 'New Feature Flag' : flag!.name}</span>
            {!isNew && <code className="ml-1 hidden shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground sm:inline">{flag!.key}</code>}
          </DialogTitle>
        </DialogHeader>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <Field label="Key (lowercase, snake_case)">
            <Input value={form.key} disabled={!isNew} onChange={(e) => setForm({ ...form, key: e.target.value })} className="border-border bg-muted/30 font-mono text-xs text-foreground disabled:opacity-60" />
          </Field>
          <Field label="Display name">
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="border-border bg-muted/30 text-foreground" />
          </Field>
          <Field label="Description">
            <Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={2} className="resize-none border-border bg-muted/30 text-sm text-foreground" />
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Category">
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="h-10 w-full rounded-md border border-border bg-muted/30 px-3 text-sm capitalize text-foreground outline-none focus:border-primary/40">
                {CATEGORIES.filter((c) => c !== 'all').map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </Field>
            <Field label={`Rollout — ${form.rollout_percentage}%`}>
              <div className="flex h-10 items-center gap-3 rounded-md border border-border bg-muted/30 px-3">
                <Slider value={[form.rollout_percentage]} min={0} max={100} step={1}
                  onValueChange={([v]) => setForm({ ...form, rollout_percentage: v })} className="flex-1" />
                <span className="w-9 shrink-0 text-right font-mono text-xs text-muted-foreground">{form.rollout_percentage}%</span>
              </div>
            </Field>
          </div>
          <Field label='Value (JSON — null, true, "normal", 42)'>
            <Input value={form.value_str} onChange={(e) => setForm({ ...form, value_str: e.target.value })} className="border-border bg-muted/30 font-mono text-xs text-foreground" />
          </Field>

          <div className="space-y-2 pt-1">
            <ToggleRow
              title="Enabled"
              hint="Master on/off switch"
              checked={form.enabled}
              onChange={(v) => setForm({ ...form, enabled: v })}
            />
            <ToggleRow
              title="Kill switch"
              hint="Mark as critical disable for emergencies"
              checked={form.is_kill_switch}
              onChange={(v) => setForm({ ...form, is_kill_switch: v })}
              danger
            />
          </div>
        </div>

        <DialogFooter className="shrink-0 flex-row items-center justify-between gap-2 border-t border-border bg-muted/20 px-5 py-3 sm:justify-between sm:space-x-0">
          <div>
            {!isNew && (
              <Button variant="ghost" size="sm" onClick={remove} className="text-destructive hover:bg-destructive/10 hover:text-destructive">
                Delete
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
            <Button size="sm" onClick={save} disabled={saving || !form.key || !form.name}>
              <Save className="h-3.5 w-3.5" /> {saving ? 'Saving…' : 'Save'}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ToggleRow({ title, hint, checked, onChange, danger }: { title: string; hint: string; checked: boolean; onChange: (v: boolean) => void; danger?: boolean }) {
  return (
    <div className={cn(
      'flex items-center justify-between gap-3 rounded-md border px-3 py-3 transition-colors',
      danger && checked ? 'border-destructive/30 bg-destructive/5' : 'border-border bg-muted/30',
    )}>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold leading-tight text-foreground">{title}</div>
        <div className="mt-0.5 text-xs leading-tight text-muted-foreground">{hint}</div>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} className="shrink-0" />
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}
