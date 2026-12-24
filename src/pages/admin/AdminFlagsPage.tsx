import { useEffect, useState, type ReactNode } from 'react';
import { AlertOctagon, Flag, Loader2, Plus, Search } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { FLAG_KEY, isBlocking, isUnused, needsConfirm, saveFlag, stopsWhenOn } from '@/components/admin/adminFlags';
import { AdminError, AdminPageHeader } from '@/components/admin/AdminPage';
import { useConfirm } from '@/components/admin/useConfirm';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/hooks/use-toast';
import { useAdminRole } from '@/hooks/useAdminRole';
import { errorMessage, savedRows } from '@/lib/adminRequests';
import { flagStore, useAllFlags, type FeatureFlag } from '@/lib/featureFlags';
import { cn } from '@/lib/utils';

const CATEGORY: Record<string, string> = { ads: 'Ads', ai: 'AI', trading: 'Trading', fno: 'F&O', monetization: 'Monetization', auth: 'Sign-in', notifications: 'Notifications', ui: 'Interface', general: 'General' };
const categoryLabel = (key: string) => CATEGORY[key] ?? key;

export default function AdminFlagsPage() {
  const flags = useAllFlags();
  const { has } = useAdminRole();
  const { confirm, dialog } = useConfirm();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [editing, setEditing] = useState<FeatureFlag | 'new' | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => flagStore.load(true).then(() => setError(null), (e) => setError(errorMessage(e)));
  useEffect(() => { void load(); }, []);

  const all = Object.values(flags);
  const categories = ['all', ...new Set(all.map((f) => f.category))].sort((a, b) => (a === 'all' ? -1 : b === 'all' ? 1 : categoryLabel(a).localeCompare(categoryLabel(b))));
  const q = search.trim().toLowerCase();
  const list = all
    .filter((f) => (category === 'all' || f.category === category) && (!q || f.key.includes(q) || f.name.toLowerCase().includes(q)))
    .sort((a, b) => Number(isBlocking(b)) - Number(isBlocking(a)) || Number(b.is_kill_switch) - Number(a.is_kill_switch) || a.name.localeCompare(b.name));

  const toggle = async (flag: FeatureFlag, enabled: boolean) => {
    if (needsConfirm(flag, enabled) && await confirm({
      title: `Turn ${enabled ? 'on' : 'off'} "${flag.name}"?`, confirmLabel: enabled ? 'Turn on' : 'Turn off', destructive: true,
      description: `${flag.description ? `${flag.description} ` : ''}${stopsWhenOn(flag.key) ? 'While it is on, the feature stops for everyone.' : 'This turns it off for everyone.'} Open apps change within seconds.`,
    }) === null) return;
    setBusy(flag.key);
    try { await saveFlag(flag, { enabled }); toast({ title: `${flag.name} is ${enabled ? 'on' : 'off'}` }); }
    catch (e) { toast({ title: 'Not changed', description: errorMessage(e), variant: 'destructive' }); }
    setBusy(null);
  };

  return (
    <div className="space-y-4">
      <AdminPageHeader title="Feature flags" description="Switches that change the app at once, without a release.">
        <Button onClick={() => setEditing('new')} size="sm"><Plus className="h-4 w-4" /> New flag</Button>
      </AdminPageHeader>
      <AdminError message={error} onRetry={load} />

      <Card className="space-y-3 border-border/50 bg-muted/30 p-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" placeholder="Search by name or key" aria-label="Search flags" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by area">
          {categories.map((c) => <Button key={c} size="sm" variant={category === c ? 'secondary' : 'outline'} aria-pressed={category === c} onClick={() => setCategory(c)}>{c === 'all' ? 'All' : categoryLabel(c)}</Button>)}
        </div>
      </Card>

      <Card className="overflow-hidden border-border/50 bg-muted/30">
        {list.length === 0 ? <p className="p-10 text-center text-sm text-muted-foreground">{all.length ? 'No flag matches.' : error ? 'Could not load the flags.' : 'Loading…'}</p> : (
          <ul className="divide-y divide-border/50">
            {list.map((f) => {
              const blocking = isBlocking(f);
              const Icon = f.is_kill_switch || stopsWhenOn(f.key) ? AlertOctagon : Flag;
              return (
                <li key={f.key} className={cn('flex items-start gap-3 px-4 py-3', blocking && 'bg-destructive/5')}>
                  <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', blocking ? 'text-destructive' : f.enabled && !stopsWhenOn(f.key) ? 'text-gain' : 'text-muted-foreground')} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{f.name}</span>
                      <Badge variant="outline" className="text-[10px] font-normal">{categoryLabel(f.category)}</Badge>
                      {blocking && <Badge className="bg-destructive/20 text-[10px] text-destructive">Stopping this now</Badge>}
                      {isUnused(f.key) && <Badge variant="secondary" className="text-[10px] font-normal">Not used</Badge>}
                    </div>
                    {(f.description || isUnused(f.key)) && <p className="mt-0.5 text-xs text-muted-foreground">{isUnused(f.key) ? 'Nothing in the app reads this flag, so switching it has no effect.' : f.description}</p>}
                    <p className="mt-0.5 break-all font-mono text-[11px] text-muted-foreground">{f.key}{f.value != null && `: ${JSON.stringify(f.value)}`}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Button size="sm" variant="ghost" onClick={() => setEditing(f)} aria-label={`Edit ${f.name}`}>Edit</Button>
                    <Switch checked={f.enabled} disabled={busy === f.key || isUnused(f.key)} onCheckedChange={(v) => toggle(f, v)} aria-label={f.name} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {editing && <FlagEditor flag={editing === 'new' ? null : editing} canDelete={has('super_admin')} onClose={() => setEditing(null)} />}
      {dialog}
    </div>
  );
}

function FlagEditor({ flag, canDelete, onClose }: { flag: FeatureFlag | null; canDelete: boolean; onClose: () => void }) {
  const { confirm, dialog } = useConfirm();
  const [form, setForm] = useState({
    key: flag?.key ?? '', name: flag?.name ?? '', description: flag?.description ?? '', category: flag?.category ?? 'general',
    enabled: flag?.enabled ?? false, value: flag?.value == null ? '' : JSON.stringify(flag.value), is_kill_switch: flag?.is_kill_switch ?? false,
  });
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  const key = form.key.trim();
  const keyError = flag || !key ? null : !FLAG_KEY.test(key) ? 'Use small letters, numbers and _, starting with a letter.' : flagStore.get(key) ? 'A flag with this key exists already.' : null;
  let value: FeatureFlag['value'] = null;
  let valueError: string | null = null;
  try { value = form.value.trim() ? JSON.parse(form.value) : null; } catch { valueError = 'Not valid JSON. Put text in "double quotes".'; }

  const save = async () => {
    if ((flag ? flag.enabled !== form.enabled : false) && needsConfirm({ key, is_kill_switch: form.is_kill_switch }, form.enabled)
      && await confirm({ title: `Turn ${form.enabled ? 'on' : 'off'} "${form.name}"?`, description: 'Every open app changes within seconds.', confirmLabel: 'Save', destructive: true }) === null) return;
    setSaving(true);
    try {
      const row = { name: form.name.trim(), description: form.description.trim() || null, category: form.category, enabled: form.enabled, value, is_kill_switch: form.is_kill_switch };
      await savedRows(flag ? supabase.from('feature_flags').update(row).eq('key', flag.key).select('key') : supabase.from('feature_flags').insert({ key, ...row }).select('key'));
      await flagStore.load(true).catch(() => undefined); // open apps also get the change through realtime
      toast({ title: flag ? 'Flag saved' : 'Flag created', description: row.name });
      onClose();
    } catch (e) { toast({ title: 'Flag not saved', description: errorMessage(e), variant: 'destructive' }); setSaving(false); }
  };
  const remove = async () => {
    if (!flag || await confirm({ title: `Delete "${flag.name}"?`, description: 'The app then uses its built-in default for this feature.', confirmLabel: 'Delete flag', destructive: true, typeToConfirm: flag.key }) === null) return;
    setSaving(true);
    try {
      await savedRows(supabase.from('feature_flags').delete().eq('key', flag.key).select('key'));
      await flagStore.load(true).catch(() => undefined);
      toast({ title: 'Flag deleted', description: flag.name });
      onClose();
    } catch (e) { toast({ title: 'Flag not deleted', description: errorMessage(e), variant: 'destructive' }); setSaving(false); }
  };

  const categories = [...new Set([...Object.keys(CATEGORY), form.category])];
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>{flag ? `Edit ${flag.name}` : 'New flag'}</DialogTitle><DialogDescription>{flag ? <span className="font-mono text-xs">{flag.key}</span> : 'A flag does nothing until the app or server reads its key.'}</DialogDescription></DialogHeader>
        <div className="space-y-4">
          {!flag && <Field id="flag-key" label="Key" error={keyError}><Input id="flag-key" value={form.key} onChange={(e) => set({ key: e.target.value })} aria-invalid={!!keyError} placeholder="new_feature_enabled" className="font-mono" autoCapitalize="none" /></Field>}
          <Field id="flag-name" label="Name"><Input id="flag-name" value={form.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} /></Field>
          <Field id="flag-description" label="What it does"><Textarea id="flag-description" value={form.description} maxLength={300} rows={2} onChange={(e) => set({ description: e.target.value })} /></Field>
          <Field id="flag-category" label="Area">
            <select id="flag-category" value={form.category} onChange={(e) => set({ category: e.target.value })} className="h-10 w-full rounded-md border border-border bg-background px-3 text-sm">
              {categories.map((c) => <option key={c} value={c}>{categoryLabel(c)}</option>)}
            </select>
          </Field>
          <Field id="flag-value" label="Value in JSON (optional)" error={valueError}><Input id="flag-value" value={form.value} onChange={(e) => set({ value: e.target.value })} aria-invalid={!!valueError} placeholder='For example 42, true or "normal"' className="font-mono" /></Field>
          <Row title="On" checked={form.enabled} onChange={(enabled) => set({ enabled })} />
          <Row title="Mark as emergency switch" hint="Listed first and highlighted while it stops something." checked={form.is_kill_switch} onChange={(is_kill_switch) => set({ is_kill_switch })} />
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          {flag && canDelete ? <Button variant="ghost" size="sm" disabled={saving} onClick={remove} className="text-destructive">Delete</Button> : <span />}
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" disabled={saving} onClick={onClose}>Cancel</Button>
            <Button size="sm" onClick={save} disabled={saving || !key || !form.name.trim() || !!keyError || !!valueError}>{saving && <Loader2 className="h-4 w-4 animate-spin" />} Save</Button>
          </div>
        </DialogFooter>
        {dialog}
      </DialogContent>
    </Dialog>
  );
}

function Field({ id, label, error, children }: { id: string; label: string; error?: string | null; children: ReactNode }) {
  return <div className="space-y-1.5"><Label htmlFor={id}>{label}</Label>{children}{error && <p role="alert" className="text-xs text-destructive">{error}</p>}</div>;
}
function Row({ title, hint, checked, onChange }: { title: string; hint?: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 rounded-md border border-border px-3 py-2">
      <span><span className="block text-sm font-medium">{title}</span>{hint && <span className="block text-xs text-muted-foreground">{hint}</span>}</span>
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  );
}
