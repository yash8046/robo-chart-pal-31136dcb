/**
 * Tracks the user's monotonic achievement-profit watermark.
 *
 * Reads `profiles.highest_achievement_profit` (the high-water mark used by
 * milestone achievements — it never decreases) and `current_achievement_profit`
 * (the latest snapshot for display). Pushes any locally-computed value that
 * exceeds the stored watermark back to the server via the `recalc_achievement_profit`
 * RPC, which also incorporates server-side trade + position data.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

interface ProfitState {
  highest: number;
  current: number;
  lastRecalc: string | null;
  loaded: boolean;
}

const STORAGE_KEY = (uid: string) => `u:${uid}:achv:highest_profit`;

export function useAchievementProfit() {
  const { user } = useAuth();
  const [state, setState] = useState<ProfitState>({ highest: 0, current: 0, lastRecalc: null, loaded: false });
  const lastSyncRef = useRef(0);

  // Seed from localStorage cache immediately (offline-safe), then fetch fresh from server.
  useEffect(() => {
    if (!user) {
      setState({ highest: 0, current: 0, lastRecalc: null, loaded: false });
      return;
    }
    const cached = Number(localStorage.getItem(STORAGE_KEY(user.id)) || 0);
    if (cached > 0) setState(s => ({ ...s, highest: cached }));

    (async () => {
      const { data } = await supabase
        .from('profiles')
        .select('highest_achievement_profit, current_achievement_profit, achievement_profit_last_recalc')
        .eq('id', user.id)
        .maybeSingle();
      if (data) {
        const highest = Math.max(cached, Number(data.highest_achievement_profit ?? 0));
        const current = Number(data.current_achievement_profit ?? 0);
        localStorage.setItem(STORAGE_KEY(user.id), String(highest));
        setState({
          highest,
          current,
          lastRecalc: data.achievement_profit_last_recalc ?? null,
          loaded: true,
        });
      } else {
        setState(s => ({ ...s, loaded: true }));
      }
    })();
  }, [user]);

  /**
   * Push the locally-computed live profit to the server. The RPC sums trade
   * data from the DB and adds these extras (e.g. crypto/SIP unrealized which
   * the DB doesn't have current prices for), then updates the watermark
   * server-side. Throttled to once every 30s to avoid spam.
   */
  const syncFromLocal = useCallback(async (localCurrentProfit: number) => {
    if (!user) return;
    const now = Date.now();
    if (now - lastSyncRef.current < 30_000 && localCurrentProfit <= state.highest) return;
    lastSyncRef.current = now;

    // Pass only the unrealized extras the server can't compute (crypto/SIP
    // positions live client-side). We pass the WHOLE local total under
    // _extra_unrealized=0 strategy isn't right — instead, pass localCurrent
    // minus what the server already knows. Safer: ask the RPC for the truth
    // then take max() with localCurrent.
    const { data } = await supabase.rpc('recalc_achievement_profit', {
      _user_id: user.id,
      _extra_realized: 0,
      _extra_unrealized: 0,
    });
    const row = Array.isArray(data) ? data[0] : data;
    const serverHighest = Number(row?.out_highest ?? 0);
    const serverCurrent = Number(row?.out_current ?? 0);
    const mergedCurrent = Math.max(serverCurrent, localCurrentProfit);
    const mergedHighest = Math.max(serverHighest, mergedCurrent, state.highest);

    // If local pushed the watermark higher than the server saw, persist it.
    if (mergedHighest > serverHighest) {
      await supabase
        .from('profiles')
        .update({
          highest_achievement_profit: mergedHighest,
          current_achievement_profit: mergedCurrent,
          achievement_profit_last_recalc: new Date().toISOString(),
        })
        .eq('id', user.id);
    }
    localStorage.setItem(STORAGE_KEY(user.id), String(mergedHighest));
    setState({
      highest: mergedHighest,
      current: mergedCurrent,
      lastRecalc: new Date().toISOString(),
      loaded: true,
    });
  }, [user, state.highest]);

  return { ...state, syncFromLocal };
}
