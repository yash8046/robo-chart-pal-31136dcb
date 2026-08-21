import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Loader2, Search, Users, X, AlertCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { PLAN_LABELS, TARGETABLE_PLAN_IDS, type PlanId } from '@/lib/planNames';

export type TargetMode = 'all' | 'plans' | 'users' | 'combined';

export interface TargetingValue {
  target_mode: TargetMode;
  target_plans: string[];
  target_user_ids: string[];
}

interface UserRow {
  id: string;
  email: string | null;
  full_name: string | null;
}

const MODES: { key: TargetMode; label: string; hint: string }[] = [
  { key: 'all', label: 'All Users', hint: 'Everyone sees this promo' },
  { key: 'plans', label: 'Subscription Plans', hint: 'Only users on the selected plans' },
  { key: 'users', label: 'Specific Users', hint: 'Only the users you pick' },
  { key: 'combined', label: 'Plans + Specific Users', hint: 'Anyone matching either (OR)' },
];

/** Local cache of picked users so chips can show a name without re-querying. */
const userCache = new Map<string, UserRow>();

export function targetingSummary(v: TargetingValue, planTotal?: number): string {
  if (v.target_mode === 'all') return 'Targeting: all users';
  const parts: string[] = [];
  if (v.target_mode !== 'users' && v.target_plans.length > 0) {
    const names = v.target_plans.map((p) => PLAN_LABELS[p as PlanId] ?? p).join(' + ');
    parts.push(
      planTotal === undefined ? `${names} users` : `${planTotal.toLocaleString()} ${names} users`,
    );
  }
  if (v.target_mode !== 'plans' && v.target_user_ids.length > 0) {
    parts.push(`${v.target_user_ids.length} specific user${v.target_user_ids.length === 1 ? '' : 's'}`);
  }
  if (parts.length === 0) return 'Targeting: nobody yet — pick at least one plan or user';
  return `Targeting: ${parts.join(' + ')}`;
}

export default function PromoTargeting({
  value,
  onChange,
  compact,
}: {
  value: TargetingValue;
  onChange: (patch: Partial<TargetingValue>) => void;
  compact?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [results, setResults] = useState<UserRow[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [planTotal, setPlanTotal] = useState<number | undefined>(undefined);
  const [chipUsers, setChipUsers] = useState<UserRow[]>([]);
  const reqId = useRef(0);

  const mode = value.target_mode;
  const showPlans = mode === 'plans' || mode === 'combined';
  const showUsers = mode === 'users' || mode === 'combined';

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  // User search
  useEffect(() => {
    if (!showUsers || debounced.length < 2) { setResults([]); setSearchError(null); return; }
    const id = ++reqId.current;
    setSearching(true);
    setSearchError(null);
    (supabase as any)
      .rpc('admin_list_users', { _search: debounced, _limit: 12, _offset: 0 })
      .then(({ data, error }: any) => {
        if (id !== reqId.current) return;
        setSearching(false);
        if (error) { setSearchError(error.message); setResults([]); return; }
        const rows: UserRow[] = ((data?.rows as any[]) || []).map((r) => ({
          id: r.id, email: r.email, full_name: r.full_name,
        }));
        rows.forEach((r) => userCache.set(r.id, r));
        setResults(rows);
      });
  }, [debounced, showUsers]);

  // Resolve chips for already-selected ids
  useEffect(() => {
    const ids = value.target_user_ids;
    setChipUsers(ids.map((id) => userCache.get(id) || { id, email: null, full_name: null }));
  }, [value.target_user_ids, results]);

  // Audience estimate
  useEffect(() => {
    if (!showPlans || value.target_plans.length === 0) { setPlanTotal(undefined); return; }
    let cancelled = false;
    (supabase as any)
      .rpc('admin_promo_audience_estimate', {
        _plans: value.target_plans,
        _user_ids: value.target_user_ids,
      })
      .then(({ data, error }: any) => {
        if (cancelled || error) return;
        setPlanTotal(Number(data?.plan_total ?? 0));
      });
    return () => { cancelled = true; };
  }, [showPlans, JSON.stringify(value.target_plans), value.target_user_ids.length]);

  const togglePlan = (p: PlanId) => {
    const next = value.target_plans.includes(p)
      ? value.target_plans.filter((x) => x !== p)
      : [...value.target_plans, p];
    onChange({ target_plans: next });
  };

  const addUser = (u: UserRow) => {
    if (value.target_user_ids.includes(u.id)) return; // no duplicates
    userCache.set(u.id, u);
    onChange({ target_user_ids: [...value.target_user_ids, u.id] });
    setQuery('');
    setResults([]);
  };

  const removeUser = (id: string) =>
    onChange({ target_user_ids: value.target_user_ids.filter((x) => x !== id) });

  const setMode = (m: TargetMode) => {
    const patch: Partial<TargetingValue> = { target_mode: m };
    if (m === 'all') { patch.target_plans = []; patch.target_user_ids = []; }
    if (m === 'plans') patch.target_user_ids = [];
    if (m === 'users') patch.target_plans = [];
    onChange(patch);
  };

  const summary = useMemo(() => targetingSummary(value, planTotal), [value, planTotal]);
  const invalid =
    (mode === 'plans' && value.target_plans.length === 0) ||
    (mode === 'users' && value.target_user_ids.length === 0) ||
    (mode === 'combined' && value.target_plans.length === 0 && value.target_user_ids.length === 0);

  const label = useCallback((u: UserRow) => u.full_name || u.email || 'Unknown user', []);

  return (
    <div className={cn('space-y-3 rounded-lg border border-border p-3', compact && 'p-2.5')}>
      <div className="flex items-center gap-2">
        <Users className="h-4 w-4 text-primary" />
        <Label className="text-sm font-semibold">Target Audience</Label>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {MODES.map((m) => (
          <button
            key={m.key}
            type="button"
            onClick={() => setMode(m.key)}
            className={cn(
              'text-left rounded-lg border px-3 py-2 transition',
              mode === m.key
                ? 'border-primary bg-primary/10'
                : 'border-border hover:bg-muted/50',
            )}
          >
            <div className="text-xs font-medium">{m.label}</div>
            <div className="text-[10px] text-muted-foreground leading-tight">{m.hint}</div>
          </button>
        ))}
      </div>

      {showPlans && (
        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">Plans</Label>
          <div className="flex flex-wrap gap-2">
            {TARGETABLE_PLAN_IDS.map((p) => {
              const on = value.target_plans.includes(p);
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => togglePlan(p)}
                  className={cn(
                    'px-3 py-1.5 rounded-full text-xs border transition',
                    on ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground hover:bg-muted/50',
                  )}
                >
                  {PLAN_LABELS[p]}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {showUsers && (
        <div className="space-y-2">
          <Label className="text-xs text-muted-foreground">Search users by name or email</Label>
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search users..."
              className="pl-8 h-9"
            />
            {searching && <Loader2 className="absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 animate-spin text-muted-foreground" />}
          </div>

          {searchError && (
            <p className="text-[11px] text-destructive flex items-center gap-1">
              <AlertCircle className="h-3 w-3" /> {searchError}
            </p>
          )}

          {debounced.length >= 2 && !searching && results.length === 0 && !searchError && (
            <p className="text-[11px] text-muted-foreground">No users match “{debounced}”.</p>
          )}

          {results.length > 0 && (
            <ul className="max-h-48 overflow-y-auto rounded-lg border border-border divide-y divide-border">
              {results.map((u) => {
                const picked = value.target_user_ids.includes(u.id);
                return (
                  <li key={u.id}>
                    <button
                      type="button"
                      disabled={picked}
                      onClick={() => addUser(u)}
                      className={cn(
                        'w-full text-left px-3 py-2 text-xs flex items-center justify-between gap-2',
                        picked ? 'opacity-50 cursor-default' : 'hover:bg-muted/50',
                      )}
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{u.full_name || '—'}</span>
                        <span className="block truncate text-muted-foreground">{u.email}</span>
                      </span>
                      {picked && <span className="text-[10px] text-primary shrink-0">Selected</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {chipUsers.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {chipUsers.map((u) => (
                <Badge key={u.id} variant="outline" className="gap-1 pr-1 text-[11px] max-w-full">
                  <span className="truncate">{label(u)}</span>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-4 w-4"
                    onClick={() => removeUser(u.id)}
                    aria-label="Remove user"
                  >
                    <X className="h-3 w-3" />
                  </Button>
                </Badge>
              ))}
            </div>
          )}
        </div>
      )}

      <div
        className={cn(
          'rounded-lg px-3 py-2 text-xs',
          invalid ? 'bg-destructive/10 text-destructive' : 'bg-muted/50 text-muted-foreground',
        )}
      >
        {summary}
        {mode === 'combined' && !invalid && (
          <span className="block text-[10px] mt-0.5">Matching rule: OR — a user qualifies via plan or by being listed.</span>
        )}
      </div>
    </div>
  );
}
