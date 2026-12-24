import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, Plus } from 'lucide-react';
import { AdminError, AdminPageHeader, RefreshButton } from '@/components/admin/AdminPage';
import { targetingSummary, targetsNobody, type TargetMode } from '@/components/admin/promoTargets';
import PromoTargeting from '@/components/admin/PromoTargeting';
import { useConfirm } from '@/components/admin/useConfirm';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { errorMessage, savedRows } from '@/lib/adminRequests';
import { fromLocalInput, toLocalInput } from '@/lib/localDateTime';
import { cn } from '@/lib/utils';

type Region = 'all' | 'IN' | 'US';
type Promo = {
  id: string; enabled: boolean; title: string; body: string; image_url: string | null; badge: string | null; cta_label: string | null; cta_url: string | null;
  target_region: Region; target_mode: TargetMode; target_plans: string[]; target_user_ids: string[]; priority: number; starts_at: string | null; ends_at: string | null;
};
/** Form values: texts are never null and dates are in the admin's own time. */
type Draft = Omit<Promo, 'id' | 'image_url' | 'badge' | 'cta_label' | 'cta_url' | 'starts_at' | 'ends_at' | 'priority'>
  & { id: string | null; image_url: string; badge: string; cta_label: string; cta_url: string; starts_at: string; ends_at: string; priority: string };

const REGIONS: [Region, string][] = [['all', 'All'], ['IN', 'India'], ['US', 'United States']];
const EMPTY: Draft = { id: null, enabled: true, title: '', body: '', image_url: '', badge: '', cta_label: 'Learn more', cta_url: '', target_region: 'all', target_mode: 'all', target_plans: [], target_user_ids: [], priority: '0', starts_at: '', ends_at: '' };
const isLink = (v: string) => /^https:\/\/\S+$/.test(v);
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

function status(p: Promo): [label: string, className: string] {
  if (p.ends_at && Date.parse(p.ends_at) < Date.now()) return ['Ended', 'text-muted-foreground'];
  if (!p.enabled) return ['Off', 'text-muted-foreground'];
  if (p.starts_at && Date.parse(p.starts_at) > Date.now()) return ['Scheduled', 'border-warning/40 text-warning'];
  return ['Shown now', 'border-gain/40 text-gain'];
}

// An unfinished new promo survives a WebView restart.
const DRAFT_KEY = 'admin:promo-draft:v2';
const readDraft = (): Draft => { try { return { ...EMPTY, ...JSON.parse(localStorage.getItem(DRAFT_KEY) ?? '{}'), id: null }; } catch { return EMPTY; } };
const writeDraft = (draft: Draft | null) => { try { if (draft) localStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); else localStorage.removeItem(DRAFT_KEY); } catch { /* storage is off */ } };

export default function AdminPromosPage() {
  const { confirm, dialog } = useConfirm();
  const [list, setList] = useState<Promo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => { if (draft && !draft.id) writeDraft(draft); }, [draft]);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error: failed } = await supabase.from('promo_campaigns').select('*').order('created_at', { ascending: false });
    if (failed) setError(errorMessage(failed));
    else { setList(data.map((r) => ({ ...r, target_mode: r.target_mode || 'all', target_plans: r.target_plans ?? [], target_user_ids: r.target_user_ids ?? [] }) as Promo)); setError(null); }
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const starts = draft && fromLocalInput(draft.starts_at);
  const ends = draft && fromLocalInput(draft.ends_at);
  const link = draft?.cta_url.trim() ?? '';
  const problem = !draft ? null
    : !draft.title.trim() || !draft.body.trim() ? 'Write a title and a text.'
    : draft.image_url.trim() && !isLink(draft.image_url.trim()) ? 'The picture link must start with https://'
    : link && !link.startsWith('/') && !isLink(link) ? 'The button opens a page of the app, like /credits, or a link that starts with https://'
    : link && !draft.cta_label.trim() ? 'Give the button a text.'
    : targetsNobody(draft) ? 'Pick who sees it.'
    : !/^-?\d+$/.test(draft.priority) ? 'The order must be a whole number.'
    : starts && ends && ends <= starts ? 'It ends before it starts.'
    : draft.enabled && ends && Date.parse(ends) < Date.now() ? 'The end is already over.' : null;

  const save = async () => {
    if (!draft || problem) return;
    setBusy('save');
    const { id, ...form } = draft;
    const row = { ...form, title: form.title.trim(), body: form.body.trim(), image_url: form.image_url.trim() || null, badge: form.badge.trim() || null, cta_label: form.cta_label.trim() || null, cta_url: link || null, priority: Number(form.priority), starts_at: starts, ends_at: ends };
    try {
      await savedRows(id ? supabase.from('promo_campaigns').update(row).eq('id', id).select('id') : supabase.from('promo_campaigns').insert(row).select('id'));
      toast({ title: 'Promo saved', description: row.enabled ? 'Users see it the next time they open the app.' : 'It is off.' });
      if (!id) writeDraft(null);
      setDraft(null);
      await load();
    } catch (e) { toast({ title: 'Promo not saved', description: errorMessage(e), variant: 'destructive' }); }
    setBusy(null);
  };
  const change = async (p: Promo, work: () => PromiseLike<unknown>, done: string) => {
    setBusy(p.id);
    try { await work(); toast({ title: done, description: p.title }); await load(); }
    catch (e) { toast({ title: 'Not changed', description: errorMessage(e), variant: 'destructive' }); }
    setBusy(null);
  };
  const remove = async (p: Promo) => {
    if (await confirm({ title: 'Delete this promo?', description: p.title, confirmLabel: 'Delete promo', destructive: true }) === null) return;
    void change(p, () => savedRows(supabase.from('promo_campaigns').delete().eq('id', p.id).select('id')), 'Promo deleted');
  };
  const edit = (p: Promo) => setDraft({ id: p.id, enabled: p.enabled, title: p.title, body: p.body, image_url: p.image_url ?? '', badge: p.badge ?? '', cta_label: p.cta_label ?? '', cta_url: p.cta_url ?? '', target_region: p.target_region, target_mode: p.target_mode, target_plans: p.target_plans, target_user_ids: p.target_user_ids, priority: String(p.priority ?? 0), starts_at: toLocalInput(p.starts_at), ends_at: toLocalInput(p.ends_at) });
  const set = (patch: Partial<Draft>) => setDraft((d) => d && { ...d, ...patch });

  return (
    <div className="space-y-4">
      <AdminPageHeader title="Promos" description="A window that opens in the app. Users who close it see it again after a day.">
        <RefreshButton onClick={load} loading={loading} />
        <Button size="sm" onClick={() => setDraft(readDraft())}><Plus className="h-4 w-4" /> New promo</Button>
      </AdminPageHeader>
      <AdminError message={error} onRetry={load} />
      <Card className="border-border/50 bg-muted/30">
        {!list?.length ? <p className="p-10 text-center text-sm text-muted-foreground">{loading ? 'Loading…' : error ? 'Could not load the promos.' : 'No promos yet.'}</p> : (
          <ul className="divide-y divide-border/50">
            {list.map((p) => {
              const [text, className] = status(p);
              return (
                <li key={p.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                  <div className="flex min-w-0 flex-1 basis-60 gap-3">
                    {p.image_url && <img src={p.image_url} alt="" loading="lazy" className="h-14 w-14 shrink-0 rounded-md bg-muted object-cover" />}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-sm font-medium">{p.title}<Badge variant="outline" className={cn('font-normal', className)}>{text}</Badge></div>
                      <p className="line-clamp-2 text-xs text-muted-foreground">{p.body}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{targetingSummary(p)}{p.target_region !== 'all' && `, ${REGIONS.find(([r]) => r === p.target_region)?.[1] ?? p.target_region} market`}{p.starts_at && `, from ${when(p.starts_at)}`}{p.ends_at && `, until ${when(p.ends_at)}`}</p>
                      {p.cta_url && <p className="mt-1 text-xs">{p.cta_url.startsWith('/') ? <Link to={p.cta_url} className="text-primary hover:underline">{p.cta_label || p.cta_url}</Link> : <a href={p.cta_url} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">{p.cta_label || p.cta_url}</a>}</p>}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => edit(p)}>Edit</Button>
                    <Button size="sm" variant="ghost" disabled={!!busy} className="text-destructive" onClick={() => remove(p)}>Delete</Button>
                    <Switch checked={p.enabled} disabled={!!busy} onCheckedChange={(on) => change(p, () => savedRows(supabase.from('promo_campaigns').update({ enabled: on }).eq('id', p.id).select('id')), on ? 'Promo is on' : 'Promo is off')} aria-label={`${p.title} on`} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Dialog open={!!draft} onOpenChange={(open) => { if (!open && busy !== 'save') setDraft(null); }}>
        <DialogContent className="max-h-[90dvh] max-w-xl overflow-y-auto">
          <DialogHeader><DialogTitle>{draft?.id ? 'Edit promo' : 'New promo'}</DialogTitle><DialogDescription>Nothing changes in the app until you save.</DialogDescription></DialogHeader>
          {draft && <div className="space-y-4">
            <Field id="promo-title" label="Title"><Input id="promo-title" value={draft.title} onChange={(e) => set({ title: e.target.value })} /></Field>
            <Field id="promo-body" label="Text" hint="Lines that start with a dash become short points."><Textarea id="promo-body" rows={4} value={draft.body} onChange={(e) => set({ body: e.target.value })} /></Field>
            <Field id="promo-badge" label="Small label above the title"><Input id="promo-badge" value={draft.badge} onChange={(e) => set({ badge: e.target.value })} placeholder="New" /></Field>
            <Field id="promo-image" label="Picture link"><Input id="promo-image" type="url" value={draft.image_url} onChange={(e) => set({ image_url: e.target.value })} placeholder="https://" /></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="promo-cta" label="Button text"><Input id="promo-cta" value={draft.cta_label} onChange={(e) => set({ cta_label: e.target.value })} /></Field>
              <Field id="promo-url" label="Button opens"><Input id="promo-url" value={draft.cta_url} onChange={(e) => set({ cta_url: e.target.value })} placeholder="/credits" autoCapitalize="none" /></Field>
            </div>
            <PromoTargeting value={draft} onChange={set} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="promo-region" label="Market"><Select value={draft.target_region} onValueChange={(v) => set({ target_region: v as Region })}><SelectTrigger id="promo-region"><SelectValue /></SelectTrigger><SelectContent>{REGIONS.map(([value, name]) => <SelectItem key={value} value={value}>{name}</SelectItem>)}</SelectContent></Select></Field>
              <Field id="promo-priority" label="Order" hint="With several promos, the highest number wins."><Input id="promo-priority" type="number" inputMode="numeric" value={draft.priority} onChange={(e) => set({ priority: e.target.value })} /></Field>
              <Field id="promo-start" label="Starts" hint="Empty means at once."><Input id="promo-start" type="datetime-local" value={draft.starts_at} onChange={(e) => set({ starts_at: e.target.value })} /></Field>
              <Field id="promo-end" label="Ends" hint="Empty means never."><Input id="promo-end" type="datetime-local" value={draft.ends_at} onChange={(e) => set({ ends_at: e.target.value })} /></Field>
            </div>
            <div className="flex items-center justify-between gap-3"><Label htmlFor="promo-on">On</Label><Switch id="promo-on" checked={draft.enabled} onCheckedChange={(enabled) => set({ enabled })} /></div>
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

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return <div className="space-y-1.5"><Label htmlFor={id}>{label}</Label>{children}{hint && <p className="text-xs text-muted-foreground">{hint}</p>}</div>;
}
