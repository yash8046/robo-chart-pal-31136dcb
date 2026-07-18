import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { toast } from '@/hooks/use-toast';
import { useAdminRole } from '@/hooks/useAdminRole';
import {
  FlaskConical, Loader2, Plus, Play, Pause, CheckCircle2, RotateCcw, Trash2, X,
} from 'lucide-react';
import { cn } from '@/lib/utils';

interface ExperimentRow {
  id: string;
  key: string;
  name: string;
  description: string | null;
  hypothesis: string | null;
  status: 'draft' | 'running' | 'paused' | 'completed';
  traffic_percentage: number;
  primary_metric: string | null;
  start_at: string | null;
  end_at: string | null;
  variant_count: number;
  assigned_count: number;
  exposure_count: number;
  conversion_count: number;
}

interface VariantInput {
  id?: string;
  key: string;
  name: string;
  weight: number;
  is_control: boolean;
  payload: string; // JSON text in form
}

const STATUS_STYLES: Record<ExperimentRow['status'], string> = {
  draft: 'bg-muted text-muted-foreground',
  running: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  paused: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
  completed: 'bg-primary/15 text-primary border-primary/30',
};

export default function AdminExperimentsPage() {
  const { isSuperAdmin } = useAdminRole();
  const [rows, setRows] = useState<ExperimentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Partial<ExperimentRow> | 'new' | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await (supabase as any).rpc('admin_list_experiments');
    if (error) toast({ title: 'Failed to load', description: error.message, variant: 'destructive' });
    else setRows((data ?? []) as ExperimentRow[]);
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold tracking-tight">Experiments &amp; A/B Tests</h1>
          <p className="mt-1 text-sm text-muted-foreground">Variants, rollouts, sticky cohorts, conversion tracking.</p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <Button variant="outline" size="sm" onClick={load} disabled={loading}>
            <RotateCcw className={cn('h-4 w-4', loading && 'animate-spin')} /> Refresh
          </Button>
          <Button size="sm" onClick={() => setEditing('new')}><Plus className="h-4 w-4" /> New</Button>
        </div>
      </div>

      <Card className="overflow-hidden border-border/50 bg-muted/30">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-border/50 bg-muted/30 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-3 text-left font-medium">Experiment</th>
                <th className="px-4 py-3 text-left font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Traffic</th>
                <th className="px-4 py-3 text-right font-medium">Variants</th>
                <th className="px-4 py-3 text-right font-medium">Assigned</th>
                <th className="px-4 py-3 text-right font-medium">Exposures</th>
                <th className="px-4 py-3 text-right font-medium">Conv. rate</th>
              </tr>
            </thead>
            <tbody>
              {loading && rows.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-12 text-center text-muted-foreground">
                  <Loader2 className="mx-auto h-5 w-5 animate-spin" />
                </td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-12 text-center text-muted-foreground">
                  <FlaskConical className="mx-auto mb-2 h-6 w-6 opacity-50" />
                  No experiments yet. Click <span className="font-medium text-foreground">New</span> to create one.
                </td></tr>
              ) : rows.map((r) => {
                const rate = r.assigned_count > 0 ? (r.conversion_count / r.assigned_count) * 100 : null;
                return (
                  <tr key={r.id} onClick={() => setDetailId(r.id)} className="cursor-pointer border-b border-border/50 transition-colors hover:bg-muted/40 last:border-0">
                    <td className="px-4 py-3" data-label="Experiment">
                      <div className="font-medium">{r.name}</div>
                      <div className="font-mono text-[11px] text-muted-foreground">{r.key}</div>
                    </td>
                    <td className="px-4 py-3" data-label="Status"><Badge variant="outline" className={cn('capitalize', STATUS_STYLES[r.status])}>{r.status}</Badge></td>
                    <td className="px-4 py-3 text-right tabular-nums" data-label="Traffic">{r.traffic_percentage}%</td>
                    <td className="px-4 py-3 text-right tabular-nums" data-label="Variants">{r.variant_count}</td>
                    <td className="px-4 py-3 text-right tabular-nums" data-label="Assigned">{r.assigned_count.toLocaleString('en-GB')}</td>
                    <td className="px-4 py-3 text-right tabular-nums" data-label="Exposures">{r.exposure_count.toLocaleString('en-GB')}</td>
                    <td className="px-4 py-3 text-right tabular-nums" data-label="Conv. rate">{rate == null ? '—' : `${rate.toFixed(1)}%`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {editing && (
        <ExperimentEditor
          initial={editing === 'new' ? null : (editing as ExperimentRow)}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
        />
      )}

      {detailId && (
        <ExperimentDetail
          id={detailId}
          onClose={() => setDetailId(null)}
          onChanged={load}
          onEdit={(row) => { setDetailId(null); setEditing(row); }}
          canDelete={isSuperAdmin}
        />
      )}
    </div>
  );
}

// ─── Editor sheet ────────────────────────────────────────────────────────────

function ExperimentEditor({
  initial, onClose, onSaved,
}: { initial: ExperimentRow | null; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({
    id: initial?.id ?? '',
    key: initial?.key ?? '',
    name: initial?.name ?? '',
    description: initial?.description ?? '',
    hypothesis: initial?.hypothesis ?? '',
    traffic_percentage: initial?.traffic_percentage ?? 100,
    primary_metric: initial?.primary_metric ?? '',
  });
  const [variants, setVariants] = useState<VariantInput[]>([
    { key: 'control', name: 'Control', weight: 50, is_control: true, payload: '{}' },
    { key: 'treatment', name: 'Treatment', weight: 50, is_control: false, payload: '{}' },
  ]);
  const [loading, setLoading] = useState(!!initial);
  const [busy, setBusy] = useState(false);

  // Load existing variants if editing
  useEffect(() => {
    if (!initial) return;
    (async () => {
      const { data } = await (supabase as any).rpc('admin_experiment_results', { _id: initial.id });
      const vs = (data?.variants ?? []) as any[];
      if (vs.length) {
        setVariants(vs.map((v) => ({
          id: v.id, key: v.key, name: v.name, weight: v.weight,
          is_control: v.is_control, payload: JSON.stringify(v.payload ?? {}, null, 2),
        })));
      }
      setLoading(false);
    })();
  }, [initial]);

  const updateVariant = (i: number, patch: Partial<VariantInput>) => {
    setVariants((arr) => arr.map((v, idx) => idx === i ? { ...v, ...patch } : v));
  };
  const addVariant = () => setVariants((a) => [...a, { key: `v${a.length}`, name: `Variant ${a.length}`, weight: 10, is_control: false, payload: '{}' }]);
  const removeVariant = (i: number) => setVariants((a) => a.filter((_, idx) => idx !== i));

  const save = async () => {
    if (!/^[a-z0-9_]{2,64}$/.test(form.key)) {
      toast({ title: 'Invalid key', description: 'Use 2–64 chars: a–z, 0–9, _', variant: 'destructive' });
      return;
    }
    if (variants.length === 0) {
      toast({ title: 'Add at least one variant', variant: 'destructive' });
      return;
    }
    if (!variants.some((v) => v.is_control)) {
      toast({ title: 'Mark one variant as control', variant: 'destructive' });
      return;
    }
    let parsedVariants: any[];
    try {
      parsedVariants = variants.map((v) => ({
        key: v.key, name: v.name, weight: Number(v.weight) || 0, is_control: v.is_control,
        payload: v.payload.trim() ? JSON.parse(v.payload) : {},
      }));
    } catch (e: any) {
      toast({ title: 'Invalid variant payload JSON', description: e.message, variant: 'destructive' });
      return;
    }

    setBusy(true);
    const { error } = await (supabase as any).rpc('admin_upsert_experiment', {
      _payload: {
        id: form.id || null,
        key: form.key,
        name: form.name || form.key,
        description: form.description || null,
        hypothesis: form.hypothesis || null,
        traffic_percentage: Number(form.traffic_percentage) || 100,
        primary_metric: form.primary_metric || null,
        variants: parsedVariants,
      },
    });
    setBusy(false);
    if (error) toast({ title: 'Save failed', description: error.message, variant: 'destructive' });
    else { toast({ title: form.id ? 'Experiment updated' : 'Experiment created' }); onSaved(); }
  };

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto border-border/50 bg-background text-foreground sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle className="text-left">{initial ? 'Edit experiment' : 'New experiment'}</SheetTitle>
        </SheetHeader>

        {loading ? (
          <div className="flex h-40 items-center justify-center"><Loader2 className="h-5 w-5 animate-spin" /></div>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Key (immutable id)"><Input value={form.key} disabled={!!form.id} onChange={(e) => setForm({ ...form, key: e.target.value })} placeholder="onboarding_v2" /></Field>
              <Field label="Name"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Onboarding v2" /></Field>
            </div>
            <Field label="Description"><Textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
            <Field label="Hypothesis"><Textarea rows={2} value={form.hypothesis} onChange={(e) => setForm({ ...form, hypothesis: e.target.value })} placeholder="If we shorten onboarding to 3 steps, then signup completion will increase 10%." /></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Traffic %"><Input type="number" min={0} max={100} value={form.traffic_percentage} onChange={(e) => setForm({ ...form, traffic_percentage: Number(e.target.value) })} /></Field>
              <Field label="Primary metric"><Input value={form.primary_metric} onChange={(e) => setForm({ ...form, primary_metric: e.target.value })} placeholder="signup_completed" /></Field>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <Label className="text-sm font-semibold">Variants</Label>
                <Button size="sm" variant="outline" onClick={addVariant}><Plus className="h-3.5 w-3.5" /> Add variant</Button>
              </div>
              <div className="space-y-2">
                {variants.map((v, i) => (
                  <Card key={i} className="border-border/50 bg-muted/30 p-3">
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-12">
                      <Input className="h-9 border-border/50 bg-transparent sm:col-span-3" placeholder="key" value={v.key} onChange={(e) => updateVariant(i, { key: e.target.value })} />
                      <Input className="h-9 border-border/50 bg-transparent sm:col-span-4" placeholder="name" value={v.name} onChange={(e) => updateVariant(i, { name: e.target.value })} />
                      <Input className="h-9 border-border/50 bg-transparent sm:col-span-2" type="number" placeholder="weight" value={v.weight} onChange={(e) => updateVariant(i, { weight: Number(e.target.value) })} />
                      <label className="flex items-center gap-1.5 text-xs sm:col-span-2">
                        <input type="checkbox" checked={v.is_control} onChange={(e) => setVariants((arr) => arr.map((x, idx) => ({ ...x, is_control: idx === i ? e.target.checked : (e.target.checked ? false : x.is_control) })))} />
                        Control
                      </label>
                      <Button size="icon" variant="ghost" className="h-9 w-full sm:col-span-1 sm:w-9" onClick={() => removeVariant(i)} disabled={!!v.id}><X className="h-4 w-4" /></Button>
                    </div>
                    <Textarea
                      rows={2}
                      className="mt-2 border-border/50 bg-transparent font-mono text-xs"
                      placeholder='Payload JSON, e.g. {"steps":3}'
                      value={v.payload}
                      onChange={(e) => updateVariant(i, { payload: e.target.value })}
                    />
                  </Card>
                ))}
              </div>
              <p className="mt-1.5 text-[11px] text-muted-foreground">Variants with existing assignments cannot be removed (X disabled).</p>
            </div>

            <div className="sticky bottom-0 -mx-6 flex gap-2 border-t border-border/50 bg-background text-foreground px-6 py-3">
              <Button variant="outline" onClick={onClose} className="flex-1">Cancel</Button>
              <Button onClick={save} disabled={busy} className="flex-1">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save'}</Button>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

// ─── Detail / results drawer ────────────────────────────────────────────────

function ExperimentDetail({
  id, onClose, onChanged, onEdit, canDelete,
}: { id: string; onClose: () => void; onChanged: () => void; onEdit: (r: ExperimentRow) => void; canDelete: boolean }) {
  const [data, setData] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data } = await (supabase as any).rpc('admin_experiment_results', { _id: id });
    setData(data);
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const exp = data?.experiment;
  const variants = useMemo(() => (data?.variants ?? []) as any[], [data]);

  const setStatus = async (status: string) => {
    setBusy(true);
    const { error } = await (supabase as any).rpc('admin_set_experiment_status', { _id: id, _status: status });
    setBusy(false);
    if (error) toast({ title: 'Failed', description: error.message, variant: 'destructive' });
    else { toast({ title: `Marked ${status}` }); load(); onChanged(); }
  };

  const remove = async () => {
    if (!confirm(`Permanently delete "${exp?.name}"? All variants, assignments, and events will be removed.`)) return;
    setBusy(true);
    const { error } = await (supabase as any).rpc('admin_delete_experiment', { _id: id });
    setBusy(false);
    if (error) toast({ title: 'Delete failed', description: error.message, variant: 'destructive' });
    else { toast({ title: 'Deleted' }); onClose(); onChanged(); }
  };

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto border-border/50 bg-background text-foreground sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle className="text-left">{exp?.name ?? 'Loading…'}</SheetTitle>
          <p className="text-left font-mono text-[11px] text-muted-foreground">{exp?.key}</p>
        </SheetHeader>

        {!exp ? (
          <div className="flex h-40 items-center justify-center"><Loader2 className="h-5 w-5 animate-spin" /></div>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="flex flex-wrap gap-2">
              <Badge variant="outline" className={cn('capitalize', STATUS_STYLES[exp.status as ExperimentRow['status']])}>{exp.status}</Badge>
              <Badge variant="outline">{exp.traffic_percentage}% traffic</Badge>
              {exp.primary_metric && <Badge variant="outline">metric: {exp.primary_metric}</Badge>}
            </div>

            {exp.description && <p className="text-sm text-muted-foreground">{exp.description}</p>}
            {exp.hypothesis && (
              <Card className="border-primary/20 bg-primary/5 p-3 text-sm">
                <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-primary">Hypothesis</div>
                {exp.hypothesis}
              </Card>
            )}

            <div className="flex flex-wrap gap-2">
              {exp.status !== 'running' && <Button size="sm" disabled={busy} onClick={() => setStatus('running')}><Play className="h-3.5 w-3.5" /> Start</Button>}
              {exp.status === 'running' && <Button size="sm" variant="outline" disabled={busy} onClick={() => setStatus('paused')}><Pause className="h-3.5 w-3.5" /> Pause</Button>}
              {exp.status !== 'completed' && <Button size="sm" variant="outline" disabled={busy} onClick={() => setStatus('completed')}><CheckCircle2 className="h-3.5 w-3.5" /> Complete</Button>}
              {exp.status !== 'draft' && <Button size="sm" variant="outline" disabled={busy} onClick={() => setStatus('draft')}>Reset to draft</Button>}
              <Button size="sm" variant="outline" onClick={() => onEdit(exp)}>Edit</Button>
              {canDelete && <Button size="sm" variant="destructive" disabled={busy} onClick={remove}><Trash2 className="h-3.5 w-3.5" /> Delete</Button>}
            </div>

            <Card className="overflow-hidden border-border/50 bg-muted/30">
              <div className="border-b border-border/50 px-4 py-2 text-xs uppercase tracking-wide text-muted-foreground">Variants &amp; results</div>
              <table className="w-full text-sm">
                <thead className="text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2 text-left">Variant</th>
                    <th className="px-4 py-2 text-right">Weight</th>
                    <th className="px-4 py-2 text-right">Assigned</th>
                    <th className="px-4 py-2 text-right">Exposures</th>
                    <th className="px-4 py-2 text-right">Conv.</th>
                    <th className="px-4 py-2 text-right">Rate</th>
                    <th className="px-4 py-2 text-right">Lift</th>
                  </tr>
                </thead>
                <tbody>
                  {variants.map((v) => (
                    <tr key={v.id} className="border-t border-border/50">
                      <td className="px-4 py-2" data-label="Variant">
                        <div className="flex items-center gap-2">
                          <span className="font-medium">{v.name}</span>
                          {v.is_control && <Badge variant="outline" className="h-4 px-1 text-[9px] uppercase tracking-wide">Control</Badge>}
                        </div>
                        <div className="font-mono text-[11px] text-muted-foreground">{v.key}</div>
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums" data-label="Weight">{v.weight}</td>
                      <td className="px-4 py-2 text-right tabular-nums" data-label="Assigned">{v.assigned}</td>
                      <td className="px-4 py-2 text-right tabular-nums" data-label="Exposures">{v.exposures}</td>
                      <td className="px-4 py-2 text-right tabular-nums" data-label="Conv.">{v.conversions}</td>
                      <td className="px-4 py-2 text-right tabular-nums" data-label="Rate">{v.conversion_rate == null ? '—' : `${(v.conversion_rate * 100).toFixed(1)}%`}</td>
                      <td className={cn('px-4 py-2 text-right tabular-nums', v.lift_pct != null && (v.lift_pct >= 0 ? 'text-emerald-400' : 'text-destructive'))} data-label="Lift">
                        {v.lift_pct == null ? '—' : `${v.lift_pct > 0 ? '+' : ''}${v.lift_pct}%`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>

            <Card className="border-border/50 bg-muted/30 p-3 text-xs text-muted-foreground">
              <div className="mb-1 font-semibold text-foreground">Integrate in code</div>
              <pre className="overflow-x-auto rounded-md bg-black/40 p-2 font-mono text-[11px] leading-relaxed">{`import { useExperiment, trackExperimentConversion } from '@/lib/experiments';

const { variant } = useExperiment('${exp.key}');
if (variant?.variant_key === 'treatment') { /* show new flow */ }

// On goal:
trackExperimentConversion('${exp.key}'${exp.primary_metric ? `, '${exp.primary_metric}'` : ''});`}</pre>
            </Card>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}
