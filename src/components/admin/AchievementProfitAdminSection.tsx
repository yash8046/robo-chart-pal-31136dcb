/**
 * Best profit a user ever reached (it decides which profit achievements they
 * get), with manual unlock and lock for single achievements.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Award, Loader2, Lock, RefreshCw, Unlock } from 'lucide-react';
import { AdminError } from '@/components/admin/AdminPage';
import type { useConfirm } from '@/components/admin/useConfirm';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { toast } from '@/hooks/use-toast';
import { adminRpc, errorMessage } from '@/lib/adminRequests';
import { ACHIEVEMENTS } from '@/lib/gamificationEngine';

type State = { profile: { highest: number | null; current: number | null; last_recalc: string | null }; unlocked: string[] };
const rupees = (n: number | null) => `₹${Number(n ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

export function AchievementProfitAdminSection({ userId, confirm, onChanged }: { userId: string; confirm: ReturnType<typeof useConfirm>['confirm']; onChanged: () => void }) {
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [filter, setFilter] = useState('');

  const load = useCallback(async () => {
    try {
      setState(await adminRpc<State>('admin_achievement_state', { _user_id: userId }));
      setError(null);
    } catch (e) { setError(errorMessage(e)); }
  }, [userId]);
  useEffect(() => { void load(); }, [load]);

  const run = async (key: string, title: string, name: string, args: Record<string, unknown>) => {
    setBusy(key);
    try {
      await adminRpc(name, args);
      toast({ title });
      await load();
      onChanged();
    } catch (e) { toast({ title: 'Not changed', description: errorMessage(e), variant: 'destructive' }); }
    setBusy(null);
  };
  const toggle = async (id: string, title: string, unlocked: boolean) => {
    const answer = await confirm(unlocked
      ? { title: `Take away "${title}"?`, description: 'The user can earn it again.', confirmLabel: 'Take away', destructive: true }
      : { title: `Unlock "${title}"?`, description: 'The user gets it without meeting the goal.', confirmLabel: 'Unlock' });
    if (answer === null) return;
    await run(id, unlocked ? 'Achievement taken away' : 'Achievement unlocked', unlocked ? 'admin_reset_achievement' : 'admin_force_unlock_achievement', { _user_id: userId, _achievement_id: id });
  };

  const unlocked = useMemo(() => new Set(state?.unlocked), [state]);
  const q = filter.trim().toLowerCase();
  const shown = q ? ACHIEVEMENTS.filter((a) => a.id.toLowerCase().includes(q) || (a.title ?? '').toLowerCase().includes(q)) : ACHIEVEMENTS;

  return (
    <Card className="border-border/50 bg-muted/30 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold"><Award className="h-4 w-4" /> Achievements</h2>
        <Button size="sm" variant="outline" disabled={busy !== null || !state} onClick={() => run('recalc', 'Best profit recalculated', 'recalc_achievement_profit', { _user_id: userId, _extra_realized: 0, _extra_unrealized: 0 })}>
          {busy === 'recalc' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Recalculate
        </Button>
      </div>
      <AdminError message={error} onRetry={load} />
      {!error && !state && <Loader2 className="mx-auto h-4 w-4 animate-spin text-muted-foreground" aria-label="Loading" />}
      {state && !error && <>
        <p className="mb-3 text-xs text-muted-foreground">
          Best profit ever <span className="font-medium text-foreground">{rupees(state.profile.highest)}</span>, now {rupees(state.profile.current)}.
          {state.profile.last_recalc && ` Calculated ${new Date(state.profile.last_recalc).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' })}.`}
        </p>
        <Input type="search" placeholder="Find an achievement" aria-label="Find an achievement" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <ul className="mt-2 max-h-[280px] divide-y divide-border/50 overflow-y-auto pr-1">
          {shown.map((a) => {
            const has = unlocked.has(a.id);
            const Icon = busy === a.id ? Loader2 : has ? Lock : Unlock;
            return (
              <li key={a.id} className="flex items-center justify-between gap-2 py-1">
                <div className="min-w-0 flex-1"><div className="truncate text-xs font-medium">{a.title ?? a.id}</div><div className={has ? 'text-[11px] text-gain' : 'text-[11px] text-muted-foreground'}>{has ? 'Unlocked' : 'Locked'}</div></div>
                <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => toggle(a.id, a.title ?? a.id, has)}><Icon className={busy === a.id ? 'h-3.5 w-3.5 animate-spin' : 'h-3.5 w-3.5'} /> {has ? 'Take away' : 'Unlock'}</Button>
              </li>
            );
          })}
          {shown.length === 0 && <li className="py-4 text-center text-xs text-muted-foreground">No achievement matches.</li>}
        </ul>
      </>}
    </Card>
  );
}
