import { useEffect, useRef, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { listUsers } from '@/components/admin/adminUsers';
import type { TargetingValue, TargetMode } from '@/components/admin/promoTargets';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { adminRpc, errorMessage } from '@/lib/adminRequests';
import { PLAN_LABELS, TARGETABLE_PLAN_IDS } from '@/lib/planNames';
import { cn } from '@/lib/utils';

type Person = { id: string; name: string };

const MODES: [TargetMode, string][] = [['all', 'Everyone'], ['plans', 'Some plans'], ['users', 'Some people'], ['combined', 'Plans and people']];

export default function PromoTargeting({ value, onChange }: { value: TargetingValue; onChange: (patch: Partial<TargetingValue>) => void }) {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Person[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [planUsers, setPlanUsers] = useState<number | null>(null);
  const latest = useRef(0);

  const plans = value.target_mode === 'plans' || value.target_mode === 'combined';
  const people = value.target_mode === 'users' || value.target_mode === 'combined';
  const planKey = plans ? value.target_plans.join() : '';
  const unnamed = people ? value.target_user_ids.filter((id) => !names[id]).join() : '';

  useEffect(() => {
    const request = ++latest.current;
    const text = query.trim();
    if (text.length < 2) { setFound(null); setSearching(false); return; }
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const { rows } = await listUsers({ search: text, limit: 8, offset: 0, plan: 'all' });
        if (request === latest.current) { setFound(rows.map((r) => ({ id: r.id, name: r.full_name || r.email || r.id }))); setError(null); }
      } catch (e) { if (request === latest.current) setError(errorMessage(e)); }
      if (request === latest.current) setSearching(false);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  // A saved promo holds only ids; look their names up once.
  useEffect(() => {
    if (!unnamed) return;
    let stopped = false;
    void Promise.all(unnamed.split(',').map(async (id) => {
      const user = await adminRpc<{ profile: { full_name: string | null; email: string | null } | null }>('admin_user_detail', { _user_id: id }).catch(() => null);
      return [id, user?.profile?.full_name || user?.profile?.email || 'Deleted account'] as const;
    })).then((list) => { if (!stopped) setNames((old) => ({ ...old, ...Object.fromEntries(list) })); });
    return () => { stopped = true; };
  }, [unnamed]);

  useEffect(() => {
    setPlanUsers(null);
    if (!planKey) return;
    let stopped = false;
    adminRpc<{ plan_total: number }>('admin_promo_audience_estimate', { _plans: planKey.split(','), _user_ids: [] })
      .then((r) => { if (!stopped) setPlanUsers(r.plan_total); }).catch(() => undefined); // only a hint
    return () => { stopped = true; };
  }, [planKey]);

  const setMode = (mode: TargetMode) => onChange({
    target_mode: mode,
    target_plans: mode === 'plans' || mode === 'combined' ? value.target_plans : [],
    target_user_ids: mode === 'users' || mode === 'combined' ? value.target_user_ids : [],
  });
  const add = (p: Person) => {
    setNames((old) => ({ ...old, [p.id]: p.name }));
    if (!value.target_user_ids.includes(p.id)) onChange({ target_user_ids: [...value.target_user_ids, p.id] });
    setQuery('');
  };
  const chip = (on: boolean) => cn('min-h-9 rounded-md border px-3 text-xs', on ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground hover:bg-muted/40');

  return (
    <fieldset className="space-y-3">
      <legend className="mb-2 text-sm font-medium">Who sees it</legend>
      <div className="flex flex-wrap gap-1.5">{MODES.map(([mode, label]) => <button key={mode} type="button" aria-pressed={value.target_mode === mode} onClick={() => setMode(mode)} className={chip(value.target_mode === mode)}>{label}</button>)}</div>
      {plans && <div className="space-y-1.5">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Plans">{TARGETABLE_PLAN_IDS.map((p) => <button key={p} type="button" aria-pressed={value.target_plans.includes(p)} onClick={() => onChange({ target_plans: value.target_plans.includes(p) ? value.target_plans.filter((x) => x !== p) : [...value.target_plans, p] })} className={chip(value.target_plans.includes(p))}>{PLAN_LABELS[p]}</button>)}</div>
        {planUsers !== null && <p className="text-xs text-muted-foreground">{planUsers.toLocaleString('en-IN')} users have {value.target_plans.length === 1 ? 'this plan' : 'these plans'} now.</p>}
      </div>}
      {people && <div className="space-y-2">
        <Label htmlFor="promo-people">Add a person</Label>
        <div className="relative"><Input id="promo-people" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name or email" autoComplete="off" />{searching && <Loader2 className="absolute right-3 top-3 h-4 w-4 animate-spin text-muted-foreground" />}</div>
        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
        {found && !searching && (found.length === 0 ? <p className="text-xs text-muted-foreground">Nobody found.</p> : (
          <ul className="max-h-48 divide-y divide-border/50 overflow-y-auto rounded-md border border-border">{found.map((p) => <li key={p.id}><button type="button" onClick={() => add(p)} className="w-full px-3 py-2.5 text-left text-sm hover:bg-muted/40">{p.name}</button></li>)}</ul>
        ))}
        {value.target_user_ids.length > 0 && <div className="flex flex-wrap gap-1.5">{value.target_user_ids.map((id) => (
          <Badge key={id} variant="outline" className="max-w-full gap-1 pr-1 font-normal"><span className="truncate">{names[id] ?? 'Loading…'}</span><button type="button" onClick={() => onChange({ target_user_ids: value.target_user_ids.filter((x) => x !== id) })} aria-label={`Remove ${names[id] ?? 'this person'}`} className="rounded p-1 hover:bg-muted"><X className="h-3 w-3" /></button></Badge>
        ))}</div>}
      </div>}
    </fieldset>
  );
}
