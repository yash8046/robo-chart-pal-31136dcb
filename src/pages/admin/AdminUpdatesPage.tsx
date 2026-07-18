// Admin → App Updates
//
// CRUD for the `app_releases` table. Activating a row auto-deactivates other
// rows for the same platform (handled by DB trigger). Toggling force_update,
// changing minimum_supported_build, or promoting update_type from optional →
// recommended → mandatory takes effect within ~60s for all clients (edge
// function cache TTL) without any code change.
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Plus, Pencil, Trash2, ShieldAlert, ShieldCheck, ArrowUpCircle, Smartphone, Apple, Globe, Power } from 'lucide-react';

type Platform = 'android' | 'ios' | 'web';
type UpdateType = 'optional' | 'recommended' | 'mandatory';

interface AppRelease {
  id: string;
  platform: Platform;
  version: string;
  build_number: number;
  update_type: UpdateType;
  force_update: boolean;
  minimum_supported_build: number;
  release_notes: string;
  activation_date: string;
  active: boolean;
  store_url: string;
  created_at: string;
  updated_at: string;
}

const PLATFORM_META: Record<Platform, { label: string; icon: any }> = {
  android: { label: 'Android', icon: Smartphone },
  ios: { label: 'iOS', icon: Apple },
  web: { label: 'Web', icon: Globe },
};

const EMPTY: Partial<AppRelease> = {
  platform: 'android',
  version: '',
  build_number: 0,
  update_type: 'optional',
  force_update: false,
  minimum_supported_build: 1,
  release_notes: '',
  activation_date: new Date().toISOString(),
  active: true,
  store_url: '',
};

const DRAFT_STORAGE_KEY = 'algoinsight.admin.app_releases.draft.v1';

function loadDraft(): Partial<AppRelease> | null {
  try {
    const raw = sessionStorage.getItem(DRAFT_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Partial<AppRelease>) : null;
  } catch { return null; }
}

function saveDraft(d: Partial<AppRelease> | null) {
  try {
    if (d) sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(d));
    else sessionStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch { /* quota / private mode — ignore */ }
}

export default function AdminUpdatesPage() {
  const [rows, setRows] = useState<AppRelease[]>([]);
  const [loading, setLoading] = useState(true);
  const [platform, setPlatform] = useState<Platform>('android');
  // Restore in-progress edit so tab switches / Android WebView backgrounding
  // / accidental refreshes don't blow away unsaved work.
  const [editing, setEditing] = useState<Partial<AppRelease> | null>(() => loadDraft());

  const load = async () => {
    setLoading(true);
    const { data, error } = await (supabase as any)
      .from('app_releases')
      .select('*')
      .order('platform', { ascending: true })
      .order('build_number', { ascending: false });
    if (error) toast({ title: 'Failed to load releases', description: error.message, variant: 'destructive' });
    setRows((data || []) as AppRelease[]);
    setLoading(false);
  };

  useEffect(() => { void load(); }, []);

  // Persist editing state on every change so any context loss preserves draft.
  useEffect(() => { saveDraft(editing); }, [editing]);

  const visible = useMemo(() => rows.filter((r) => r.platform === platform), [rows, platform]);
  const active = useMemo(() => visible.find((r) => r.active) || null, [visible]);

  const save = async () => {
    if (!editing) return;
    const payload: any = {
      platform: editing.platform,
      version: (editing.version || '').trim(),
      build_number: Number(editing.build_number) || 0,
      update_type: editing.update_type || 'optional',
      force_update: !!editing.force_update,
      minimum_supported_build: Number(editing.minimum_supported_build) || 1,
      release_notes: editing.release_notes || '',
      activation_date: editing.activation_date || new Date().toISOString(),
      active: !!editing.active,
      store_url: editing.store_url || '',
    };
    if (!payload.version || !payload.build_number) {
      toast({ title: 'Version and build number are required', variant: 'destructive' });
      return;
    }

    const { error } = editing.id
      ? await (supabase as any).from('app_releases').update(payload).eq('id', editing.id)
      : await (supabase as any).from('app_releases').insert(payload);

    if (error) {
      toast({ title: 'Save failed', description: error.message, variant: 'destructive' });
      return;
    }
    toast({ title: editing.id ? 'Release updated' : 'Release created' });
    setEditing(null);
    await load();
  };

  const toggleActive = async (row: AppRelease, next: boolean) => {
    const { error } = await (supabase as any).from('app_releases').update({ active: next }).eq('id', row.id);
    if (error) { toast({ title: 'Toggle failed', description: error.message, variant: 'destructive' }); return; }
    toast({ title: next ? `v${row.version} is now active for ${PLATFORM_META[row.platform].label}` : 'Release disabled' });
    await load();
  };

  const remove = async (row: AppRelease) => {
    if (!confirm(`Delete release v${row.version} (build ${row.build_number})?`)) return;
    const { error } = await (supabase as any).from('app_releases').delete().eq('id', row.id);
    if (error) { toast({ title: 'Delete failed', description: error.message, variant: 'destructive' }); return; }
    toast({ title: 'Release deleted' });
    await load();
  };

  return (
    <div className="space-y-4 p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-bold">App Updates</h1>
        </div>
        <Button onClick={() => setEditing({ ...EMPTY, platform })} size="sm" className="h-9">
          <Plus className="mr-1.5 h-4 w-4" /> New release
        </Button>
      </div>

      <Tabs value={platform} onValueChange={(v) => setPlatform(v as Platform)}>
        <TabsList className="w-full sm:w-auto">
          {(['android', 'ios', 'web'] as Platform[]).map((p) => {
            const meta = PLATFORM_META[p];
            const Icon = meta.icon;
            return (
              <TabsTrigger key={p} value={p} className="flex-1 sm:flex-none">
                <Icon className="mr-1.5 h-3.5 w-3.5" /> {meta.label}
              </TabsTrigger>
            );
          })}
        </TabsList>
      </Tabs>

      {active && (
        <Card className="border-primary/40 bg-primary/5 p-3 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <ShieldCheck className="h-5 w-5 text-primary flex-shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-semibold truncate">
                  Active: v{active.version} · build {active.build_number}
                </div>
                <div className="text-[11px] text-muted-foreground">
                  Min: {active.minimum_supported_build} · Force: {active.force_update ? 'on' : 'off'} · {active.update_type}
                </div>
              </div>
            </div>
            <Badge variant="secondary" className="font-mono text-[10px]">
              {PLATFORM_META[active.platform].label}
            </Badge>
          </div>
        </Card>
      )}

      {/* Mobile: stacked cards */}
      <div className="space-y-2 sm:hidden">
        {loading ? (
          <div className="rounded-xl border border-border px-3 py-6 text-center text-sm text-muted-foreground">Loading…</div>
        ) : visible.length === 0 ? (
          <div className="rounded-xl border border-border px-3 py-6 text-center text-sm text-muted-foreground">No releases yet for this platform.</div>
        ) : (
          visible.map((r) => (
            <Card key={r.id} className="p-3 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-sm truncate">v{r.version} · build {r.build_number}</div>
                  <div className="text-[11px] text-muted-foreground">
                    {new Date(r.activation_date).toLocaleDateString('en-GB')} · min {r.minimum_supported_build}
                  </div>
                </div>
                <Badge variant={r.update_type === 'mandatory' ? 'destructive' : r.update_type === 'recommended' ? 'default' : 'secondary'} className="capitalize text-[10px]">
                  {r.update_type}
                </Badge>
              </div>
              <div className="flex items-center justify-between border-t border-border/40 pt-2">
                <label className="flex items-center gap-2 text-[12px]">
                  <Switch checked={r.active} onCheckedChange={(v) => toggleActive(r, v)} />
                  <span>Active</span>
                </label>
                <div className="flex items-center gap-2">
                  {r.force_update && <span title="Force update on"><ShieldAlert className="h-4 w-4 text-destructive" /></span>}
                  <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => setEditing(r)}><Pencil className="h-4 w-4" /></Button>
                  <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => remove(r)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                </div>
              </div>
            </Card>
          ))
        )}
      </div>

      {/* Desktop: grid table */}
      <div className="hidden sm:block rounded-xl border border-border">
        <div className="grid grid-cols-12 gap-2 border-b border-border bg-muted/40 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          <div className="col-span-2">Version</div>
          <div className="col-span-1">Build</div>
          <div className="col-span-2">Type</div>
          <div className="col-span-1">Min</div>
          <div className="col-span-1">Force</div>
          <div className="col-span-2">Activation</div>
          <div className="col-span-1">Active</div>
          <div className="col-span-2 text-right">Actions</div>
        </div>
        {loading ? (
          <div className="px-3 py-6 text-center text-sm text-muted-foreground">Loading…</div>
        ) : visible.length === 0 ? (
          <div className="px-3 py-6 text-center text-sm text-muted-foreground">No releases yet for this platform.</div>
        ) : (
          visible.map((r) => (
            <div key={r.id} className="grid grid-cols-12 items-center gap-2 border-t border-border px-3 py-2 text-sm">
              <div className="col-span-2 truncate font-medium">v{r.version}</div>
              <div className="col-span-1">{r.build_number}</div>
              <div className="col-span-2">
                <Badge variant={r.update_type === 'mandatory' ? 'destructive' : r.update_type === 'recommended' ? 'default' : 'secondary'} className="capitalize">
                  {r.update_type}
                </Badge>
              </div>
              <div className="col-span-1">{r.minimum_supported_build}</div>
              <div className="col-span-1">
                {r.force_update ? <ShieldAlert className="h-4 w-4 text-destructive" /> : <span className="text-muted-foreground">—</span>}
              </div>
              <div className="col-span-2 truncate text-xs text-muted-foreground">
                {new Date(r.activation_date).toLocaleString('en-GB')}
              </div>
              <div className="col-span-1">
                <Switch checked={r.active} onCheckedChange={(v) => toggleActive(r, v)} />
              </div>
              <div className="col-span-2 flex justify-end gap-1">
                <Button size="icon" variant="ghost" onClick={() => setEditing(r)}><Pencil className="h-4 w-4" /></Button>
                <Button size="icon" variant="ghost" onClick={() => remove(r)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
              </div>
            </div>
          ))
        )}
      </div>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-w-lg max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing?.id ? 'Edit release' : 'New release'}</DialogTitle>
          </DialogHeader>

          {editing && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Platform</Label>
                  <Select value={editing.platform} onValueChange={(v) => setEditing({ ...editing, platform: v as Platform })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="android">Android</SelectItem>
                      <SelectItem value="ios">iOS</SelectItem>
                      <SelectItem value="web">Web</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Update type</Label>
                  <Select value={editing.update_type} onValueChange={(v) => setEditing({ ...editing, update_type: v as UpdateType })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="optional">Optional</SelectItem>
                      <SelectItem value="recommended">Recommended</SelectItem>
                      <SelectItem value="mandatory">Mandatory</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Version (e.g. 5.0.1)</Label>
                  <Input value={editing.version || ''} onChange={(e) => setEditing({ ...editing, version: e.target.value })} />
                </div>
                <div>
                  <Label>Build number</Label>
                  <Input type="number" inputMode="numeric" value={editing.build_number ?? ''} onChange={(e) => setEditing({ ...editing, build_number: Number(e.target.value) })} />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Minimum supported build</Label>
                  <Input type="number" inputMode="numeric" value={editing.minimum_supported_build ?? 1} onChange={(e) => setEditing({ ...editing, minimum_supported_build: Number(e.target.value) })} />
                  <p className="mt-1 text-[11px] text-muted-foreground">Clients with a lower build are blocked server-side.</p>
                </div>
                <div>
                  <Label>Activation date</Label>
                  <Input
                    type="datetime-local"
                    value={editing.activation_date ? new Date(editing.activation_date).toISOString().slice(0, 16) : ''}
                    onChange={(e) => setEditing({ ...editing, activation_date: new Date(e.target.value).toISOString() })}
                  />
                </div>
              </div>

              <div>
                <Label>Store URL</Label>
                <Input value={editing.store_url || ''} placeholder="https://play.google.com/store/apps/details?id=…" onChange={(e) => setEditing({ ...editing, store_url: e.target.value })} />
              </div>

              <div>
                <Label>Release notes</Label>
                <Textarea rows={4} value={editing.release_notes || ''} onChange={(e) => setEditing({ ...editing, release_notes: e.target.value })} />
              </div>

              <div className="flex items-center justify-between rounded-lg border border-border bg-muted/30 px-3 py-2">
                <div>
                  <div className="text-sm font-medium">Force update</div>
                  <div className="text-[11px] text-muted-foreground">Block all clients below the latest build, even if min-build is older.</div>
                </div>
                <Switch checked={!!editing.force_update} onCheckedChange={(v) => setEditing({ ...editing, force_update: v })} />
              </div>

              <div className="flex items-center justify-between rounded-lg border border-border bg-muted/30 px-3 py-2">
                <div>
                  <div className="text-sm font-medium flex items-center gap-1"><Power className="h-3.5 w-3.5" /> Active</div>
                  <div className="text-[11px] text-muted-foreground">Activating this row will deactivate other releases for the same platform.</div>
                </div>
                <Switch checked={!!editing.active} onCheckedChange={(v) => setEditing({ ...editing, active: v })} />
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
            <Button onClick={save}>
              <ArrowUpCircle className="mr-2 h-4 w-4" /> {editing?.id ? 'Save changes' : 'Create release'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
