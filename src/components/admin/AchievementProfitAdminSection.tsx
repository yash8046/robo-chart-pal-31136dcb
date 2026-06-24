/**
 * Admin tool for the per-user achievement profit watermark.
 *
 * Surfaces:
 *  • Current profit (live realized + unrealized, snapshot)
 *  • Highest achievement profit (monotonic watermark used for milestone unlocks)
 *  • Last recalc time
 *  • Recalculate this user (calls recalc_achievement_profit RPC)
 *  • Per-achievement force-unlock / reset
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Loader2, RefreshCw, Lock, Unlock, Award } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { ACHIEVEMENTS } from '@/lib/gamificationEngine';

interface ProfitRow {
  highest: number;
  current: number;
  lastRecalc: string | null;
}

export function AchievementProfitAdminSection({ userId }: { userId: string }) {
  const [row, setRow] = useState<ProfitRow | null>(null);
  const [unlocked, setUnlocked] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('');

  const fetchData = useCallback(async () => {
    setLoading(true);
    const [profile, ach] = await Promise.all([
      supabase
        .from('profiles')
        .select('highest_achievement_profit, current_achievement_profit, achievement_profit_last_recalc')
        .eq('id', userId)
        .maybeSingle(),
      supabase
        .from('user_achievements')
        .select('achievement_id')
        .eq('user_id', userId),
    ]);
    setRow({
      highest: Number(profile.data?.highest_achievement_profit ?? 0),
      current: Number(profile.data?.current_achievement_profit ?? 0),
      lastRecalc: profile.data?.achievement_profit_last_recalc ?? null,
    });
    setUnlocked(new Set((ach.data ?? []).map((a: any) => a.achievement_id)));
    setLoading(false);
  }, [userId]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const handleRecalc = useCallback(async () => {
    setBusy(true);
    const { error } = await supabase.rpc('recalc_achievement_profit', {
      _user_id: userId, _extra_realized: 0, _extra_unrealized: 0,
    });
    setBusy(false);
    if (error) {
      toast({ title: 'Recalc failed', description: error.message, variant: 'destructive' });
      return;
    }
    toast({ title: 'Recalculated' });
    fetchData();
  }, [userId, fetchData]);

  const handleForceUnlock = useCallback(async (achievementId: string) => {
    const { error } = await supabase.rpc('admin_force_unlock_achievement', {
      _user_id: userId, _achievement_id: achievementId,
    });
    if (error) { toast({ title: 'Failed', description: error.message, variant: 'destructive' }); return; }
    setUnlocked(prev => { const n = new Set(prev); n.add(achievementId); return n; });
  }, [userId]);

  const handleReset = useCallback(async (achievementId: string) => {
    const { error } = await supabase.rpc('admin_reset_achievement', {
      _user_id: userId, _achievement_id: achievementId,
    });
    if (error) { toast({ title: 'Failed', description: error.message, variant: 'destructive' }); return; }
    setUnlocked(prev => { const n = new Set(prev); n.delete(achievementId); return n; });
  }, [userId]);

  const filteredAchievements = useMemo(() => {
    if (!filter.trim()) return ACHIEVEMENTS;
    const q = filter.toLowerCase();
    return ACHIEVEMENTS.filter(a =>
      a.id.toLowerCase().includes(q) || (a.title ?? '').toLowerCase().includes(q),
    );
  }, [filter]);

  const fmtINR = (n: number) =>
    `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

  return (
    <div className="rounded-xl border border-white/5 bg-white/[0.02] p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Award className="h-4 w-4 text-primary" /> Achievement Profit (Watermark)
        </div>
        <Button size="sm" variant="outline" onClick={handleRecalc} disabled={busy || loading}>
          {busy ? <Loader2 className="h-3 w-3 animate-spin mr-1.5" /> : <RefreshCw className="h-3 w-3 mr-1.5" />}
          Recalculate
        </Button>
      </div>

      {loading || !row ? (
        <div className="grid place-items-center py-4"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>
      ) : (
        <div className="grid grid-cols-3 gap-2 text-[11px]">
          <div className="rounded-lg bg-white/[0.03] p-2">
            <div className="text-muted-foreground">Current profit (live)</div>
            <div className="mt-0.5 font-mono text-sm font-semibold">{fmtINR(row.current)}</div>
          </div>
          <div className="rounded-lg bg-primary/10 p-2 border border-primary/20">
            <div className="text-muted-foreground">Highest achievement profit</div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-primary">{fmtINR(row.highest)}</div>
          </div>
          <div className="rounded-lg bg-white/[0.03] p-2">
            <div className="text-muted-foreground">Last recalc</div>
            <div className="mt-0.5 text-[10px] font-medium">
              {row.lastRecalc ? new Date(row.lastRecalc).toLocaleString() : '—'}
            </div>
          </div>
        </div>
      )}

      <div className="mt-3">
        <input
          className="w-full rounded-md bg-white/[0.03] border border-white/5 px-2 py-1.5 text-[11px] placeholder:text-muted-foreground outline-none focus:border-primary/40"
          placeholder="Filter achievements…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <div className="mt-2 max-h-[280px] overflow-y-auto pr-1">
          {filteredAchievements.map((a) => {
            const isUnlocked = unlocked.has(a.id);
            return (
              <div key={a.id} className="flex items-center justify-between gap-2 border-b border-white/[0.04] py-1.5">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[11px] font-medium">{a.title ?? a.id}</div>
                  <div className="truncate text-[10px] text-muted-foreground">{a.id}</div>
                </div>
                {isUnlocked ? (
                  <Badge variant="outline" className="border-green-500/30 bg-green-500/10 text-[10px] text-green-300">Unlocked</Badge>
                ) : (
                  <Badge variant="outline" className="border-white/10 text-[10px] text-muted-foreground">Locked</Badge>
                )}
                {isUnlocked ? (
                  <Button size="sm" variant="ghost" className="h-6 px-1.5 text-[10px]" onClick={() => handleReset(a.id)}>
                    <Lock className="h-3 w-3 mr-1" /> Reset
                  </Button>
                ) : (
                  <Button size="sm" variant="ghost" className="h-6 px-1.5 text-[10px]" onClick={() => handleForceUnlock(a.id)}>
                    <Unlock className="h-3 w-3 mr-1" /> Unlock
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** Header button — bulk recalc for every user (admin RPC enforces role). */
export function BulkRecalcAchievementsButton() {
  const [busy, setBusy] = useState(false);
  const handleClick = async () => {
    setBusy(true);
    const { data, error } = await supabase.rpc('recalc_achievement_profit_all');
    setBusy(false);
    if (error) { toast({ title: 'Bulk recalc failed', description: error.message, variant: 'destructive' }); return; }
    toast({ title: 'Recalculated all users', description: `${data ?? 0} profiles updated` });
  };
  return (
    <Button size="sm" variant="outline" onClick={handleClick} disabled={busy} className="shrink-0">
      {busy ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Award className="h-3.5 w-3.5 mr-1.5" />}
      Recalc all achievements
    </Button>
  );
}
