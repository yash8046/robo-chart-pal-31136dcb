import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Loader2, Plus } from 'lucide-react';
import { AdminError, AdminPageHeader, RefreshButton } from '@/components/admin/AdminPage';
import { useConfirm } from '@/components/admin/useConfirm';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { errorMessage, savedRows } from '@/lib/adminRequests';
import { fromLocalInput, toLocalInput } from '@/lib/localDateTime';
import { cn } from '@/lib/utils';

type Platform = 'android' | 'ios' | 'web';
type UpdateType = 'optional' | 'recommended' | 'mandatory';
type Release = {
  id: string; platform: Platform; version: string; build_number: number; update_type: UpdateType; force_update: boolean;
  minimum_supported_build: number; release_notes: string; activation_date: string; active: boolean; store_url: string;
};
type Draft = { id: string | null; platform: Platform; version: string; build: string; type: UpdateType; minimum: string; notes: string; starts: string; active: boolean; url: string };

const PLATFORMS: [Platform, string][] = [['android', 'Android'], ['ios', 'iOS'], ['web', 'Website']];
const TYPES: Record<UpdateType, [label: string, hint: string]> = {
  optional: ['Optional', 'Users can skip the notice.'],
  recommended: ['Recommended', 'Users can skip it, and it comes back.'],
  mandatory: ['Required', 'Every older version is locked until it is updated.'],
};
const STORE: Record<Platform, string> = { android: 'https://play.google.com/store/apps/details?id=com.algo.insight', ios: '', web: 'https://www.algoinsight.in' };
// The app treats the force_update column exactly like the type "mandatory", so this screen shows one choice.
const typeOf = (r: Release): UpdateType => (r.force_update ? 'mandatory' : r.update_type);
const label = (r: Pick<Release, 'version' | 'build_number'>) => `version ${r.version} (build ${r.build_number})`;
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

// An unfinished form survives a WebView restart.
const DRAFT_KEY = 'algoinsight.admin.app_releases.draft.v2';
const readDraft = (): Draft | null => { try { return JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? 'null'); } catch { return null; } };
const writeDraft = (draft: Draft | null) => { try { if (draft) sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); else sessionStorage.removeItem(DRAFT_KEY); } catch { /* storage is off */ } };

export default function AdminUpdatesPage() {
  const { confirm, dialog } = useConfirm();
  const [rows, setRows] = useState<Release[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [platform, setPlatform] = useState<Platform>('android');
  const [draft, setDraft] = useState<Draft | null>(readDraft);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => writeDraft(draft), [draft]);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error: failed } = await supabase.from('app_releases').select('*').order('build_number', { ascending: false });
    if (failed) setError(errorMessage(failed)); else { setRows(data as Release[]); setError(null); }
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const visible = rows?.filter((r) => r.platform === platform) ?? [];
  const started = (iso: string) => Date.parse(iso) <= Date.now();
  const live = visible.find((r) => r.active && started(r.activation_date));

  const lockWarning = (type: UpdateType, build: number, minimum: number) => type === 'mandatory' ? `Every ${PLATFORMS.find(([p]) => p === platform)![1]} user below build ${build} is locked out until they update. Make sure this version is already in the store.`
    : minimum > 1 ? `Users below build ${minimum} are locked out until they update. Make sure this version is already in the store.` : null;

  const problem = !draft ? null
    : !/^\d+(\.\d+){0,3}$/.test(draft.version.trim()) ? 'The version looks like 6.01 or 5.0.1.'
    : !/^[1-9]\d*$/.test(draft.build) ? 'The build number must be a whole number above 0.'
    : !/^[1-9]\d*$/.test(draft.minimum) ? 'The oldest allowed build must be a whole number above 0.'
    : Number(draft.minimum) > Number(draft.build) ? 'The oldest allowed build cannot be newer than this release.'
    : !fromLocalInput(draft.starts) ? 'Pick a date and time.'
    : draft.url.trim() && !/^https:\/\/\S+$/.test(draft.url.trim()) ? 'The link must start with https://'
    : draft.active && !draft.url.trim() ? 'Add the link people use to update.' : null;

  const save = async () => {
    if (!draft || problem) return;
    const build = Number(draft.build); const minimum = Number(draft.minimum); const starts = fromLocalInput(draft.starts)!;
    const warning = draft.active ? lockWarning(draft.type, build, minimum) : null;
    if (warning && await confirm({ title: 'Lock out older versions?', description: warning, confirmLabel: 'Save and lock them out', destructive: true }) === null) return;
    setBusy('save');
    try {
      const row = { platform: draft.platform, version: draft.version.trim(), build_number: build, update_type: draft.type, force_update: draft.type === 'mandatory', minimum_supported_build: minimum, release_notes: draft.notes.trim(), activation_date: starts, active: draft.active, store_url: draft.url.trim() };
      await savedRows(draft.id ? supabase.from('app_releases').update(row).eq('id', draft.id).select('id') : supabase.from('app_releases').insert(row).select('id'));
      toast({ title: 'Release saved', description: !draft.active ? 'It is off.' : started(starts) ? 'The app shows it within two minutes.' : `Starts on ${when(starts)}.` });
      setDraft(null);
      await load();
    } catch (e) { toast({ title: 'Release not saved', description: errorMessage(e), variant: 'destructive' }); }
    setBusy(null);
  };

  const change = async (r: Release, work: () => PromiseLike<unknown>, done: string) => {
    setBusy(r.id);
    try { await work(); toast({ title: done, description: label(r) }); await load(); }
    catch (e) { toast({ title: 'Not changed', description: errorMessage(e), variant: 'destructive' }); }
    setBusy(null);
  };
  const setActive = async (r: Release, on: boolean) => {
    const warning = on ? lockWarning(typeOf(r), r.build_number, r.minimum_supported_build) : null;
    if (warning && await confirm({ title: 'Lock out older versions?', description: warning, confirmLabel: 'Turn on and lock them out', destructive: true }) === null) return;
    void change(r, () => savedRows(supabase.from('app_releases').update({ active: on }).eq('id', r.id).select('id')), on ? 'Release is on' : 'Release is off');
  };
  const remove = async (r: Release) => {
    if (await confirm({ title: `Delete ${label(r)}?`, description: r.active ? 'Its notice disappears from the app.' : 'It is off, so users notice nothing.', confirmLabel: 'Delete release', destructive: true }) === null) return;
    void change(r, () => savedRows(supabase.from('app_releases').delete().eq('id', r.id).select('id')), 'Release deleted');
  };

  const set = (patch: Partial<Draft>) => setDraft((d) => d && { ...d, ...patch });
  const edit = (r: Release) => setDraft({ id: r.id, platform: r.platform, version: r.version, build: String(r.build_number), type: typeOf(r), minimum: String(r.minimum_supported_build), notes: r.release_notes ?? '', starts: toLocalInput(r.activation_date), active: r.active, url: r.store_url ?? '' });
  const create = () => setDraft({ id: null, platform, version: '', build: '', type: 'optional', minimum: '1', notes: '', starts: toLocalInput(new Date().toISOString()), active: true, url: STORE[platform] });

  return (
    <div className="space-y-4">
      <AdminPageHeader title="App updates" description="Tells users of older versions that an update is in the store, or makes them update.">
        <RefreshButton onClick={load} loading={loading} />
        <Button size="sm" onClick={create}><Plus className="h-4 w-4" /> New release</Button>
      </AdminPageHeader>
      <AdminError message={error} onRetry={load} />
      <Tabs value={platform} onValueChange={(v) => setPlatform(v as Platform)}><TabsList>{PLATFORMS.map(([p, name]) => <TabsTrigger key={p} value={p}>{name}</TabsTrigger>)}</TabsList></Tabs>
      {rows && <p className="text-sm text-muted-foreground">{live ? <>Now shown to older versions: <span className="font-medium text-foreground">{label(live)}</span></> : 'No update notice is shown now.'}</p>}

      <Card className="border-border/50 bg-muted/30">
        {visible.length === 0 ? <p className="p-10 text-center text-sm text-muted-foreground">{loading ? 'Loading…' : error ? 'Could not load the releases.' : 'No releases yet.'}</p> : (
          <ul className="divide-y divide-border/50">
            {visible.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-sm font-medium">{r.version}<span className="font-normal text-muted-foreground">build {r.build_number}</span>
                    <Badge variant="outline" className={cn('font-normal', typeOf(r) === 'mandatory' && 'border-destructive/40 text-destructive')}>{TYPES[typeOf(r)][0]}</Badge></div>
                  <p className="text-xs text-muted-foreground">{!r.active ? 'Off' : started(r.activation_date) ? `On since ${when(r.activation_date)}` : `Starts on ${when(r.activation_date)}`}{r.minimum_supported_build > 1 && `, builds below ${r.minimum_supported_build} are locked out`}</p>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => edit(r)}>Edit</Button>
                  <Button size="sm" variant="ghost" disabled={!!busy} className="text-destructive" onClick={() => remove(r)}>Delete</Button>
                  <Switch checked={r.active} disabled={!!busy} onCheckedChange={(on) => setActive(r, on)} aria-label={`${label(r)} on`} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Dialog open={!!draft} onOpenChange={(open) => { if (!open && busy !== 'save') setDraft(null); }}>
        <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto">
          <DialogHeader><DialogTitle>{draft?.id ? 'Edit release' : 'New release'}</DialogTitle><DialogDescription>For {PLATFORMS.find(([p]) => p === draft?.platform)?.[1]}. Turning it on replaces the release that is on now.</DialogDescription></DialogHeader>
          {draft && <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Field id="rel-version" label="Version"><Input id="rel-version" value={draft.version} onChange={(e) => set({ version: e.target.value })} placeholder="6.01" /></Field>
              <Field id="rel-build" label="Build number"><Input id="rel-build" inputMode="numeric" value={draft.build} onChange={(e) => set({ build: e.target.value.trim() })} placeholder="601" /></Field>
            </div>
            <Field id="rel-type" label="Notice" hint={TYPES[draft.type][1]}>
              <Select value={draft.type} onValueChange={(v) => set({ type: v as UpdateType })}><SelectTrigger id="rel-type"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(TYPES).map(([value, [name]]) => <SelectItem key={value} value={value}>{name}</SelectItem>)}</SelectContent></Select>
            </Field>
            <Field id="rel-min" label="Oldest allowed build" hint="Older builds are locked until they are updated. 1 allows all."><Input id="rel-min" inputMode="numeric" value={draft.minimum} onChange={(e) => set({ minimum: e.target.value.trim() })} /></Field>
            <Field id="rel-start" label="Starts" hint="Your local time."><Input id="rel-start" type="datetime-local" value={draft.starts} onChange={(e) => set({ starts: e.target.value })} /></Field>
            <Field id="rel-url" label="Update link"><Input id="rel-url" type="url" value={draft.url} onChange={(e) => set({ url: e.target.value })} placeholder={draft.platform === 'ios' ? 'https://apps.apple.com/app/id…' : STORE[draft.platform]} /></Field>
            <Field id="rel-notes" label="What is new"><Textarea id="rel-notes" rows={4} value={draft.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
            <div className="flex items-center justify-between gap-3"><Label htmlFor="rel-active">On</Label><Switch id="rel-active" checked={draft.active} onCheckedChange={(active) => set({ active })} /></div>
            {problem && <p role="status" className="text-xs text-warning">{problem}</p>}
          </div>}
          <DialogFooter>
            <Button variant="outline" disabled={busy === 'save'} onClick={() => setDraft(null)}>Cancel</Button>
            <Button disabled={!!problem || !!busy} onClick={save}>{busy === 'save' && <Loader2 className="h-4 w-4 animate-spin" />} Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {dialog}
    </div>
  );
}

function Field({ id, label: text, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return <div className="space-y-1.5"><Label htmlFor={id}>{text}</Label>{children}{hint && <p className="text-xs text-muted-foreground">{hint}</p>}</div>;
}
