import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog';
import { Loader2, Plus, Trash2, Megaphone, Image as ImageIcon, ExternalLink, Pencil, Check } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import PromoTargeting, { targetingSummary, type TargetMode } from '@/components/admin/PromoTargeting';

interface Promo {
  id: string;
  enabled: boolean;
  title: string;
  body: string;
  image_url: string | null;
  badge: string | null;
  cta_label: string | null;
  cta_url: string | null;
  target_plan: 'all' | 'free' | 'pro';
  target_region: 'all' | 'IN' | 'US';
  target_mode: TargetMode;
  target_plans: string[];
  target_user_ids: string[];
  priority: number;
  starts_at: string | null;
  ends_at: string | null;
  created_at: string;
}

const EMPTY: Omit<Promo, 'id' | 'created_at'> = {
  enabled: true,
  title: '',
  body: '',
  image_url: '',
  badge: '',
  cta_label: 'Learn more',
  cta_url: '',
  target_plan: 'all',
  target_region: 'all',
  target_mode: 'all',
  target_plans: [],
  target_user_ids: [],
  priority: 0,
  starts_at: null,
  ends_at: null,
};

const DRAFT_KEY = 'admin:promo-draft:v1';

export default function AdminPromosPage() {
  const [list, setList] = useState<Promo[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<Promo | null>(null);
  const [editSaveState, setEditSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const editTimer = useRef<number | null>(null);
  const [draft, setDraft] = useState<typeof EMPTY>(() => {
    try {
      const raw = typeof window !== 'undefined' ? window.localStorage.getItem(DRAFT_KEY) : null;
      if (raw) return { ...EMPTY, ...JSON.parse(raw) };
    } catch {}
    return { ...EMPTY };
  });

  // Persist draft on every change so app resume / WebView reload doesn't wipe it.
  useEffect(() => {
    try { window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); } catch {}
  }, [draft]);

  const load = async () => {
    setLoading(true);
    const { data, error } = await (supabase as any)
      .from('promo_campaigns')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) {
      toast({ title: 'Failed to load promos', description: error.message, variant: 'destructive' });
      setLoading(false);
      return;
    }
    let rows = (((data as any[]) || []).map((r) => ({
      ...r,
      target_mode: (r.target_mode || 'all') as TargetMode,
      target_plans: r.target_plans || [],
      target_user_ids: r.target_user_ids || [],
    })) as Promo[]);
    // Auto-disable any promo whose ends_at has passed but is still enabled.
    const now = Date.now();
    const expired = rows.filter(
      (p) => p.enabled && p.ends_at && new Date(p.ends_at).getTime() < now,
    );
    if (expired.length > 0) {
      const ids = expired.map((p) => p.id);
      const { error: upErr } = await (supabase as any)
        .from('promo_campaigns')
        .update({ enabled: false })
        .in('id', ids);
      if (!upErr) {
        rows = rows.map((p) => (ids.includes(p.id) ? { ...p, enabled: false } : p));
      }
    }
    setList(rows);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);


  const localDateTimeToIso = (v: string | null): string | null => {
    if (!v) return null;
    // <input type="datetime-local"> emits "YYYY-MM-DDTHH:mm" with NO timezone.
    // Treat it as local time, convert to a real ISO timestamp so the DB doesn't
    // store it as UTC (which made campaigns linger 5h30m past their cutoff in IST).
    const d = new Date(v);
    return isNaN(d.getTime()) ? null : d.toISOString();
  };

  const create = async () => {
    if (!draft.title.trim() || !draft.body.trim()) {
      toast({ title: 'Title and body are required', variant: 'destructive' });
      return;
    }
    setSaving(true);
    const { error } = await (supabase as any)
      .from('promo_campaigns')
      .insert({
        ...draft,
        image_url: draft.image_url || null,
        badge: draft.badge || null,
        cta_label: draft.cta_label || null,
        cta_url: draft.cta_url || null,
        starts_at: localDateTimeToIso(draft.starts_at),
        ends_at: localDateTimeToIso(draft.ends_at),
        target_mode: draft.target_mode,
        target_plans: draft.target_plans,
        target_user_ids: draft.target_user_ids,
      });
    setSaving(false);
    if (error) { toast({ title: 'Create failed', description: error.message, variant: 'destructive' }); return; }
    toast({ title: 'Promo created' });
    setDraft({ ...EMPTY });
    try { window.localStorage.removeItem(DRAFT_KEY); } catch {}
    load();
  };

  const toggle = async (p: Promo) => {
    const { error } = await (supabase as any)
      .from('promo_campaigns').update({ enabled: !p.enabled }).eq('id', p.id);
    if (error) toast({ title: 'Update failed', description: error.message, variant: 'destructive' });
    else load();
  };

  const remove = async (id: string) => {
    if (!confirm('Delete this promo campaign?')) return;
    const { error } = await (supabase as any).from('promo_campaigns').delete().eq('id', id);
    if (error) toast({ title: 'Delete failed', description: error.message, variant: 'destructive' });
    else { toast({ title: 'Deleted' }); load(); }
  };

  // ---- Live edit (autosave with debounce) ----
  const isoToLocalInput = (iso: string | null): string => {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const openEdit = (p: Promo) => {
    setEditing({
      ...p,
      starts_at: isoToLocalInput(p.starts_at),
      ends_at: isoToLocalInput(p.ends_at),
    } as any);
    setEditSaveState('idle');
  };

  const patchEdit = (patch: Partial<Promo>) => {
    setEditing((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...patch };
      // Debounced autosave
      if (editTimer.current) window.clearTimeout(editTimer.current);
      setEditSaveState('saving');
      editTimer.current = window.setTimeout(() => saveEdit(next), 500);
      return next;
    });
  };

  const saveEdit = async (p: Promo) => {
    if (!p.id) return;
    if (!p.title?.trim() || !p.body?.trim()) { setEditSaveState('idle'); return; }
    const payload = {
      enabled: p.enabled,
      title: p.title,
      body: p.body,
      image_url: p.image_url || null,
      badge: p.badge || null,
      cta_label: p.cta_label || null,
      cta_url: p.cta_url || null,
      target_plan: p.target_plan,
      target_region: p.target_region,
      target_mode: p.target_mode || 'all',
      target_plans: p.target_plans || [],
      target_user_ids: p.target_user_ids || [],
      priority: Number(p.priority) || 0,
      starts_at: localDateTimeToIso(p.starts_at as any),
      ends_at: localDateTimeToIso(p.ends_at as any),
    };
    const { error } = await (supabase as any)
      .from('promo_campaigns').update(payload).eq('id', p.id);
    if (error) {
      setEditSaveState('idle');
      toast({ title: 'Save failed', description: error.message, variant: 'destructive' });
      return;
    }
    setEditSaveState('saved');
    // Refresh list in background so badges/status update
    load();
    window.setTimeout(() => setEditSaveState('idle'), 1200);
  };


  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-5xl mx-auto">
      <div className="flex items-center gap-2">
        <Megaphone className="h-5 w-5 text-primary" />
        <h1 className="text-xl font-semibold">Promo Popups</h1>
      </div>

      {/* Create card */}
      <Card className="p-4 space-y-3">
        <h2 className="text-sm font-semibold">Create new promo</h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label>Title *</Label>
            <Input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="50% Off Pro for 24h" />
          </div>
          <div className="space-y-1">
            <Label>Badge</Label>
            <Input value={draft.badge || ''} onChange={(e) => setDraft({ ...draft, badge: e.target.value })} placeholder="LIMITED · 50% OFF" />
          </div>
        </div>

        <div className="space-y-1">
          <Label>Body *</Label>
          <Textarea rows={3} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} placeholder="Get full access to Pro features today only." />
        </div>

        <div className="space-y-1">
          <Label className="flex items-center gap-1"><ImageIcon className="h-3 w-3" /> Image URL</Label>
          <Input value={draft.image_url || ''} onChange={(e) => setDraft({ ...draft, image_url: e.target.value })} placeholder="https://..." />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label>CTA label</Label>
            <Input value={draft.cta_label || ''} onChange={(e) => setDraft({ ...draft, cta_label: e.target.value })} placeholder="Upgrade now" />
          </div>
          <div className="space-y-1">
            <Label>CTA URL / route</Label>
            <Input value={draft.cta_url || ''} onChange={(e) => setDraft({ ...draft, cta_url: e.target.value })} placeholder="/credits or https://..." />
          </div>
        </div>

        <PromoTargeting
          value={{ target_mode: draft.target_mode, target_plans: draft.target_plans, target_user_ids: draft.target_user_ids }}
          onChange={(patch) => setDraft({ ...draft, ...patch } as typeof EMPTY)}
        />

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div className="space-y-1">
            <Label>Target region</Label>
            <Select value={draft.target_region} onValueChange={(v: any) => setDraft({ ...draft, target_region: v })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All</SelectItem>
                <SelectItem value="IN">India</SelectItem>
                <SelectItem value="US">US</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Priority</Label>
            <Input type="number" value={draft.priority} onChange={(e) => setDraft({ ...draft, priority: Number(e.target.value) || 0 })} />
          </div>
          <div className="space-y-1 flex flex-col">
            <Label>Enabled</Label>
            <div className="flex items-center gap-2 pt-2">
              <Switch checked={draft.enabled} onCheckedChange={(c) => setDraft({ ...draft, enabled: c })} />
              <span className="text-xs text-muted-foreground">{draft.enabled ? 'On' : 'Off'}</span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label>Starts at (optional)</Label>
            <Input type="datetime-local" value={draft.starts_at || ''} onChange={(e) => setDraft({ ...draft, starts_at: e.target.value || null })} />
          </div>
          <div className="space-y-1">
            <Label>Ends at (optional)</Label>
            <Input type="datetime-local" value={draft.ends_at || ''} onChange={(e) => setDraft({ ...draft, ends_at: e.target.value || null })} />
          </div>
        </div>

        <Button onClick={create} disabled={saving} className="w-full sm:w-auto">
          {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Plus className="h-4 w-4 mr-2" />}
          Create promo
        </Button>
      </Card>

      {/* List */}
      <Card className="p-4">
        <h2 className="text-sm font-semibold mb-3">All promos</h2>
        {loading ? (
          <div className="py-10 text-center text-muted-foreground"><Loader2 className="h-4 w-4 inline animate-spin" /></div>
        ) : list.length === 0 ? (
          <div className="py-10 text-center text-sm text-muted-foreground">No promos yet.</div>
        ) : (
          <ul className="space-y-3">
            {list.map((p) => (
              <li key={p.id} className="rounded-lg border border-border p-3 flex flex-col sm:flex-row sm:items-start gap-3">
                {p.image_url ? (
                  <img src={p.image_url} alt="" className="h-20 w-20 rounded object-cover bg-muted shrink-0" />
                ) : (
                  <div className="h-20 w-20 rounded bg-muted flex items-center justify-center shrink-0">
                    <ImageIcon className="h-5 w-5 text-muted-foreground" />
                  </div>
                )}
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium truncate">{p.title}</span>
                    {p.badge && <Badge variant="outline" className="text-[10px]">{p.badge}</Badge>}
                    {(() => {
                      const now = Date.now();
                      const starts = p.starts_at ? new Date(p.starts_at).getTime() : null;
                      const ends = p.ends_at ? new Date(p.ends_at).getTime() : null;
                      let status: string;
                      let cls = '';
                      if (ends && ends < now) {
                        // Expired takes priority — even if also auto-paused, surface the real reason.
                        status = p.enabled ? 'EXPIRED' : 'PAUSED · EXPIRED';
                        cls = 'bg-destructive/15 text-destructive border-destructive/30';
                      } else if (!p.enabled) { status = 'PAUSED'; cls = 'bg-muted text-muted-foreground'; }
                      else if (starts && starts > now) { status = 'SCHEDULED'; cls = 'bg-amber-500/15 text-amber-500 border-amber-500/30'; }
                      else { status = 'LIVE'; cls = 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30'; }
                      return <Badge variant="outline" className={`text-[10px] ${cls}`}>{status}</Badge>;
                    })()}
                    <Badge variant="outline" className="text-[10px]">{targetingSummary({ target_mode: p.target_mode || 'all', target_plans: p.target_plans || [], target_user_ids: p.target_user_ids || [] }).replace('Targeting: ', '')}</Badge>
                    <Badge variant="outline" className="text-[10px]">region:{p.target_region}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground line-clamp-2">{p.body}</p>
                  {(p.starts_at || p.ends_at) && (
                    <p className="text-[10px] text-muted-foreground">
                      {p.starts_at ? `From ${new Date(p.starts_at).toLocaleString('en-GB')}` : 'No start'}
                      {' · '}
                      {p.ends_at ? `Until ${new Date(p.ends_at).toLocaleString('en-GB')}` : 'No end'}
                    </p>
                  )}
                  {p.cta_url && (
                    <a href={p.cta_url} target="_blank" rel="noreferrer" className="text-[11px] text-primary inline-flex items-center gap-1">
                      <ExternalLink className="h-3 w-3" /> {p.cta_label || p.cta_url}
                    </a>
                  )}
                </div>
                <div className="flex sm:flex-col items-center gap-2 shrink-0">
                  <Switch checked={p.enabled} onCheckedChange={() => toggle(p)} />
                  <Button size="icon" variant="ghost" onClick={() => openEdit(p)} title="Edit">
                    <Pencil className="h-4 w-4 text-primary" />
                  </Button>
                  <Button size="icon" variant="ghost" onClick={() => remove(p.id)} title="Delete">
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Live-edit dialog */}
      <Dialog open={!!editing} onOpenChange={(v) => { if (!v) setEditing(null); }}>
        <DialogContent className="max-w-2xl max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center justify-between gap-2 pr-6">
              <span>Edit promo</span>
              <span className="text-xs font-normal text-muted-foreground inline-flex items-center gap-1">
                {editSaveState === 'saving' && (<><Loader2 className="h-3 w-3 animate-spin" /> Saving…</>)}
                {editSaveState === 'saved' && (<><Check className="h-3 w-3 text-emerald-500" /> Saved</>)}
                {editSaveState === 'idle' && 'Autosaves as you type'}
              </span>
            </DialogTitle>
          </DialogHeader>

          {editing && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Title *</Label>
                  <Input value={editing.title} onChange={(e) => patchEdit({ title: e.target.value })} />
                </div>
                <div className="space-y-1">
                  <Label>Badge</Label>
                  <Input value={editing.badge || ''} onChange={(e) => patchEdit({ badge: e.target.value })} />
                </div>
              </div>

              <div className="space-y-1">
                <Label>Body *</Label>
                <Textarea rows={3} value={editing.body} onChange={(e) => patchEdit({ body: e.target.value })} />
              </div>

              <div className="space-y-1">
                <Label className="flex items-center gap-1"><ImageIcon className="h-3 w-3" /> Image URL</Label>
                <Input value={editing.image_url || ''} onChange={(e) => patchEdit({ image_url: e.target.value })} />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>CTA label</Label>
                  <Input value={editing.cta_label || ''} onChange={(e) => patchEdit({ cta_label: e.target.value })} />
                </div>
                <div className="space-y-1">
                  <Label>CTA URL / route</Label>
                  <Input value={editing.cta_url || ''} onChange={(e) => patchEdit({ cta_url: e.target.value })} />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="space-y-1">
                  <Label>Target plan</Label>
                  <Select value={editing.target_plan} onValueChange={(v: any) => patchEdit({ target_plan: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All</SelectItem>
                      <SelectItem value="free">Free only</SelectItem>
                      <SelectItem value="pro">Pro only</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>Target region</Label>
                  <Select value={editing.target_region} onValueChange={(v: any) => patchEdit({ target_region: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All</SelectItem>
                      <SelectItem value="IN">India</SelectItem>
                      <SelectItem value="US">US</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>Priority</Label>
                  <Input type="number" value={editing.priority}
                    onChange={(e) => patchEdit({ priority: Number(e.target.value) || 0 })} />
                </div>
                <div className="space-y-1 flex flex-col">
                  <Label>Enabled</Label>
                  <div className="flex items-center gap-2 pt-2">
                    <Switch checked={editing.enabled} onCheckedChange={(c) => patchEdit({ enabled: c })} />
                    <span className="text-xs text-muted-foreground">{editing.enabled ? 'On' : 'Off'}</span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Starts at (optional)</Label>
                  <Input type="datetime-local" value={(editing.starts_at as any) || ''}
                    onChange={(e) => patchEdit({ starts_at: (e.target.value || null) as any })} />
                </div>
                <div className="space-y-1">
                  <Label>Ends at (optional)</Label>
                  <Input type="datetime-local" value={(editing.ends_at as any) || ''}
                    onChange={(e) => patchEdit({ ends_at: (e.target.value || null) as any })} />
                </div>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button
              onClick={() => editing && saveEdit(editing)}
              disabled={editSaveState === 'saving'}
            >
              {editSaveState === 'saving' ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Check className="h-4 w-4 mr-2" />}
              Save & close
            </Button>
            <Button variant="ghost" onClick={() => setEditing(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
