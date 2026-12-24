import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Loader2, Plus, X } from 'lucide-react';
import { AdminError, AdminPageHeader, RefreshButton } from '@/components/admin/AdminPage';
import { useAdminList } from '@/components/admin/useAdminList';
import { useConfirm } from '@/components/admin/useConfirm';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/hooks/use-toast';
import { useAdminRole } from '@/hooks/useAdminRole';
import { adminRpc, errorMessage } from '@/lib/adminRequests';
import { cn } from '@/lib/utils';

type Status = 'draft' | 'running' | 'paused' | 'completed';
type Experiment = {
  id: string; key: string; name: string; description: string | null; hypothesis: string | null; status: Status;
  traffic_percentage: number; primary_metric: string | null; start_at: string | null; end_at: string | null;
};
type Row = Experiment & { variant_count: number; assigned_count: number; conversion_count: number };
type Variant = { id: string; key: string; name: string; weight: number; is_control: boolean; payload: unknown; assigned: number; exposures: number; conversions: number; conversion_rate: number | null; lift_pct: number | null };
type Results = { experiment: Experiment; variants: Variant[] };
type Draft = { key: string; name: string; weight: string; is_control: boolean; payload: string; saved: boolean; assigned: number };

const STATUS: Record<Status, { label: string; className: string }> = {
  draft: { label: 'Draft', className: 'text-muted-foreground' },
  running: { label: 'Running', className: 'border-gain/40 text-gain' },
  paused: { label: 'Paused', className: 'border-warning/40 text-warning' },
  completed: { label: 'Finished', className: 'border-primary/40 text-primary' },
};
const StatusBadge = ({ status }: { status: Status }) => <Badge variant="outline" className={cn('font-normal', STATUS[status].className)}>{STATUS[status].label}</Badge>;
const percent = (rate: number | null) => (rate == null ? '—' : `${(rate * 100).toFixed(1)}%`);

export default function AdminExperimentsPage() {
  const { data, loading, error, load } = useAdminList<Row[]>('admin_list_experiments');
  const [editing, setEditing] = useState<Results | 'new' | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <AdminPageHeader title="Experiments" description="Show different versions to different users and compare what they do.">
        <RefreshButton onClick={load} loading={loading} />
        <Button size="sm" onClick={() => setEditing('new')}><Plus className="h-4 w-4" /> New experiment</Button>
      </AdminPageHeader>
      <AdminError message={error} onRetry={load} />
      <Card className="overflow-hidden border-border/50 bg-muted/30">
        {!data?.length ? <p className="p-10 text-center text-sm text-muted-foreground">{loading ? 'Loading…' : error ? 'Could not load the experiments.' : 'No experiments yet.'}</p> : (
          <ul className="divide-y divide-border/50">
            {data.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => setOpenId(r.id)} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-muted/40">
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2 text-sm font-medium">{r.name}<StatusBadge status={r.status} /></span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{r.variant_count} versions, {r.traffic_percentage}% of users</span>
                  </span>
                  <span className="shrink-0 text-right text-xs tabular-nums text-muted-foreground"><span className="block text-sm font-medium text-foreground">{percent(r.assigned_count ? r.conversion_count / r.assigned_count : null)}</span>of {r.assigned_count.toLocaleString('en-IN')} users</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {openId && <Detail id={openId} onClose={() => setOpenId(null)} onChanged={load} onEdit={(results) => { setOpenId(null); setEditing(results); }} />}
      {editing && <Editor initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load(); }} />}
    </div>
  );
}

function Editor({ initial, onClose, onSaved }: { initial: Results | null; onClose: () => void; onSaved: () => void }) {
  const exp = initial?.experiment;
  const [form, setForm] = useState({
    key: exp?.key ?? '', name: exp?.name ?? '', description: exp?.description ?? '', hypothesis: exp?.hypothesis ?? '',
    traffic: String(exp?.traffic_percentage ?? 100), metric: exp?.primary_metric ?? '',
  });
  const [variants, setVariants] = useState<Draft[]>(() => initial
    ? initial.variants.map((v) => ({ key: v.key, name: v.name, weight: String(v.weight), is_control: v.is_control, payload: v.payload && Object.keys(v.payload).length ? JSON.stringify(v.payload) : '', saved: true, assigned: v.assigned }))
    : [['control', 'Current version', true], ['treatment', 'New version', false]].map(([key, name, control]) => ({ key: key as string, name: name as string, weight: '50', is_control: control as boolean, payload: '', saved: false, assigned: 0 })));
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const change = (i: number, patch: Partial<Draft>) => setVariants((all) => all.map((v, j) => (j === i ? { ...v, ...patch } : v)));

  const traffic = Number(form.traffic);
  const parse = (text: string) => { try { return { value: text.trim() ? JSON.parse(text) : {} }; } catch { return null; } };
  const keys = variants.map((v) => v.key);
  const problem = !/^[a-z0-9_]{2,64}$/.test(form.key) ? 'The key needs 2 to 64 small letters, numbers or _.'
    : form.traffic.trim() === '' || !Number.isInteger(traffic) || traffic < 0 || traffic > 100 ? 'The share of users must be a whole number from 0 to 100.'
    : variants.length < 2 ? 'An experiment needs at least two versions.'
    : keys.some((k) => !/^[a-z0-9_]{1,32}$/.test(k)) ? 'Each version key needs 1 to 32 small letters, numbers or _.'
    : new Set(keys).size !== keys.length ? 'Two versions have the same key.'
    : variants.filter((v) => v.is_control).length !== 1 ? 'Mark one version as the one to compare with.'
    : variants.some((v) => v.weight.trim() === '' || !Number.isInteger(Number(v.weight)) || Number(v.weight) < 0) || !variants.some((v) => Number(v.weight) > 0) ? 'Shares must be whole numbers, and at least one above 0.'
    : variants.some((v) => !parse(v.payload)) ? 'The extra data of a version is not valid JSON.' : null;

  const save = async () => {
    setSaving(true);
    try {
      await adminRpc('admin_upsert_experiment', {
        _payload: {
          id: exp?.id ?? null, key: form.key, name: form.name.trim() || form.key, description: form.description.trim() || null, hypothesis: form.hypothesis.trim() || null,
          // The server writes both dates from this payload, so leaving them out would erase them.
          start_at: exp?.start_at ?? null, end_at: exp?.end_at ?? null,
          traffic_percentage: traffic, primary_metric: form.metric.trim() || null,
          variants: variants.map((v) => ({ key: v.key, name: v.name.trim() || v.key, weight: Number(v.weight), is_control: v.is_control, payload: parse(v.payload)!.value })),
        },
      });
      toast({ title: exp ? 'Experiment saved' : 'Experiment created', description: exp ? undefined : 'It is a draft. Start it when the app is ready for it.' });
      onSaved();
    } catch (e) { toast({ title: 'Experiment not saved', description: errorMessage(e), variant: 'destructive' }); setSaving(false); }
  };

  return (
    <Sheet open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      <SheetContent side="right" className="w-full overflow-y-auto border-border/50 sm:max-w-xl">
        <SheetHeader><SheetTitle className="text-left">{exp ? `Edit ${exp.name}` : 'New experiment'}</SheetTitle><SheetDescription className="text-left">{exp?.status === 'running' ? 'It is running. Users who already have a version keep it.' : 'Users keep the version they first get.'}</SheetDescription></SheetHeader>
        <div className="mt-4 space-y-4">
          <Field id="exp-key" label="Key used in the code"><Input id="exp-key" value={form.key} disabled={!!exp} onChange={(e) => set({ key: e.target.value })} placeholder="onboarding_v2" className="font-mono" autoCapitalize="none" /></Field>
          <Field id="exp-name" label="Name"><Input id="exp-name" value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder="Shorter onboarding" /></Field>
          <Field id="exp-description" label="What is different"><Textarea id="exp-description" rows={2} value={form.description} onChange={(e) => set({ description: e.target.value })} /></Field>
          <Field id="exp-hypothesis" label="What you expect"><Textarea id="exp-hypothesis" rows={2} value={form.hypothesis} onChange={(e) => set({ hypothesis: e.target.value })} /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="exp-traffic" label="Share of users in %"><Input id="exp-traffic" type="number" inputMode="numeric" min={0} max={100} value={form.traffic} onChange={(e) => set({ traffic: e.target.value })} /></Field>
            <Field id="exp-metric" label="Goal event"><Input id="exp-metric" value={form.metric} onChange={(e) => set({ metric: e.target.value })} placeholder="signup_completed" className="font-mono" autoCapitalize="none" /></Field>
          </div>
          <fieldset className="space-y-3">
            <legend className="mb-2 text-sm font-semibold">Versions</legend>
            {variants.map((v, i) => (
              <div key={i} className="space-y-2 rounded-md border border-border/50 p-3">
                <div className="grid grid-cols-[1fr_1fr_4.5rem] gap-2">
                  <Input aria-label="Version key" value={v.key} disabled={v.saved} onChange={(e) => change(i, { key: e.target.value })} className="font-mono text-xs" />
                  <Input aria-label="Version name" value={v.name} onChange={(e) => change(i, { name: e.target.value })} />
                  <Input aria-label="Share" type="number" inputMode="numeric" min={0} value={v.weight} onChange={(e) => change(i, { weight: e.target.value })} />
                </div>
                <Input aria-label="Extra data in JSON" value={v.payload} onChange={(e) => change(i, { payload: e.target.value })} placeholder='Extra data, for example {"steps":3}' className="font-mono text-xs" />
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs"><input type="radio" name="control" checked={v.is_control} onChange={() => setVariants((all) => all.map((x, j) => ({ ...x, is_control: j === i })))} /> Compare the others with this one</label>
                  {v.assigned > 0 ? <span className="text-xs text-muted-foreground">Has {v.assigned} users</span> : <Button size="sm" variant="ghost" onClick={() => setVariants((all) => all.filter((_, j) => j !== i))} aria-label={`Remove ${v.name}`}><X className="h-4 w-4" /> Remove</Button>}
                </div>
              </div>
            ))}
            <Button size="sm" variant="outline" onClick={() => setVariants((all) => [...all, { key: `v${all.length + 1}`, name: `Version ${all.length + 1}`, weight: '50', is_control: false, payload: '', saved: false, assigned: 0 }])}><Plus className="h-4 w-4" /> Add version</Button>
          </fieldset>
          {problem && <p role="status" className="text-xs text-warning">{problem}</p>}
          <div className="sticky bottom-0 -mx-6 flex gap-2 border-t border-border/50 bg-background px-6 py-3">
            <Button variant="outline" disabled={saving} onClick={onClose} className="flex-1">Cancel</Button>
            <Button onClick={save} disabled={saving || !!problem} className="flex-1">{saving && <Loader2 className="h-4 w-4 animate-spin" />} Save</Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function Detail({ id, onClose, onChanged, onEdit }: { id: string; onClose: () => void; onChanged: () => void; onEdit: (results: Results) => void }) {
  const { isSuperAdmin } = useAdminRole();
  const { confirm, dialog } = useConfirm();
  const [results, setResults] = useState<Results | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { setResults(await adminRpc<Results>('admin_experiment_results', { _id: id })); setError(null); } catch (e) { setError(errorMessage(e)); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  const exp = results?.experiment;
  const setStatus = async (status: Status, title: string, description: string) => {
    if (!exp || await confirm({ title, description, confirmLabel: status === 'running' ? 'Start' : status === 'paused' ? 'Pause' : status === 'completed' ? 'Finish' : 'Back to draft' }) === null) return;
    setBusy(true);
    try { await adminRpc('admin_set_experiment_status', { _id: id, _status: status }); toast({ title: `${exp.name}: ${STATUS[status].label.toLowerCase()}` }); await load(); onChanged(); }
    catch (e) { toast({ title: 'Not changed', description: errorMessage(e), variant: 'destructive' }); }
    setBusy(false);
  };
  const remove = async () => {
    if (!exp || await confirm({ title: `Delete ${exp.name}?`, description: 'Its versions, the users in it and all results are deleted. This cannot be undone.', confirmLabel: 'Delete experiment', destructive: true, typeToConfirm: exp.key }) === null) return;
    setBusy(true);
    try { await adminRpc('admin_delete_experiment', { _id: id }); toast({ title: 'Experiment deleted', description: exp.name }); onChanged(); onClose(); }
    catch (e) { toast({ title: 'Experiment not deleted', description: errorMessage(e), variant: 'destructive' }); setBusy(false); }
  };

  return (
    <Sheet open onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent side="right" className="w-full overflow-y-auto border-border/50 sm:max-w-xl">
        <SheetHeader><SheetTitle className="text-left">{exp?.name ?? 'Experiment'}</SheetTitle><SheetDescription className="text-left font-mono text-xs">{exp?.key}</SheetDescription></SheetHeader>
        <div className="mt-4 space-y-4">
          <AdminError message={error} onRetry={load} />
          {!exp ? !error && <Loader2 className="mx-auto my-10 h-5 w-5 animate-spin text-muted-foreground" aria-label="Loading" /> : <>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><StatusBadge status={exp.status} />{exp.traffic_percentage}% of users{exp.primary_metric && `, goal: ${exp.primary_metric}`}</div>
            {exp.description && <p className="text-sm">{exp.description}</p>}
            {exp.hypothesis && <p className="text-sm text-muted-foreground">Expected: {exp.hypothesis}</p>}
            <div className="flex flex-wrap gap-2">
              {exp.status !== 'running' && <Button size="sm" disabled={busy} onClick={() => setStatus('running', 'Start this experiment?', `${exp.traffic_percentage}% of users can get one of its versions.`)}>Start</Button>}
              {exp.status === 'running' && <Button size="sm" variant="outline" disabled={busy} onClick={() => setStatus('paused', 'Pause this experiment?', 'No new users join and nothing is counted until you start it again.')}>Pause</Button>}
              {(exp.status === 'running' || exp.status === 'paused') && <Button size="sm" variant="outline" disabled={busy} onClick={() => setStatus('completed', 'Finish this experiment?', 'The results stay, and nothing more is counted.')}>Finish</Button>}
              {(exp.status === 'paused' || exp.status === 'completed') && <Button size="sm" variant="outline" disabled={busy} onClick={() => setStatus('draft', 'Move back to draft?', 'The results so far are kept.')}>Back to draft</Button>}
              <Button size="sm" variant="outline" disabled={busy} onClick={() => onEdit(results!)}>Edit</Button>
              {isSuperAdmin && <Button size="sm" variant="ghost" className="text-destructive" disabled={busy} onClick={remove}>Delete</Button>}
            </div>
            <Card className="border-border/50 bg-muted/30">
              <ul className="divide-y divide-border/50">
                {results!.variants.map((v) => (
                  <li key={v.id} className="flex items-start justify-between gap-3 px-4 py-3">
                    <div className="min-w-0"><p className="text-sm font-medium">{v.name}</p><p className="text-xs text-muted-foreground"><span className="font-mono">{v.key}</span>, share {v.weight}{v.is_control && ', others compare with this'}</p></div>
                    <div className="shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                      <p className="text-sm font-medium text-foreground">{percent(v.conversion_rate)}{v.lift_pct != null && <span className={cn('ml-2', v.lift_pct >= 0 ? 'text-gain' : 'text-loss')}>{v.lift_pct > 0 ? '+' : ''}{v.lift_pct}%</span>}</p>
                      <p>{v.conversions} goals, {v.assigned} users, {v.exposures} saw it</p>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
            <details className="text-xs text-muted-foreground">
              <summary className="cursor-pointer text-primary">Code for developers</summary>
              <pre className="mt-2 overflow-x-auto rounded-md bg-muted/40 p-3 font-mono text-[11px] leading-relaxed">{`import { useExperiment, trackExperimentConversion } from '@/lib/experiments';

const { variant } = useExperiment('${exp.key}');
if (variant?.variant_key === '${results!.variants.find((v) => !v.is_control)?.key ?? 'treatment'}') { /* new version */ }

// When the goal is reached:
trackExperimentConversion('${exp.key}'${exp.primary_metric ? `, '${exp.primary_metric}'` : ''});`}</pre>
            </details>
          </>}
        </div>
        {dialog}
      </SheetContent>
    </Sheet>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return <div className="space-y-1.5"><Label htmlFor={id}>{label}</Label>{children}</div>;
}
