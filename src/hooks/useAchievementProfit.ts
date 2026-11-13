/**
 * Tracks the user's monotonic achievement-profit watermark.
 *
 * Reads `profiles.highest_achievement_profit` (the high-water mark used by
 * milestone achievements — it never decreases) and `current_achievement_profit`
 * (the latest snapshot for display). Pushes any locally-computed value that
 * Asks the server to recalculate it via `recalc_achievement_profit`, which uses
 * only server-side trade + position data (the app cannot write it).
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
        const highest = Number(data.highest_achievement_profit ?? 0);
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

    // The server computes the watermark from its own trade and position
    // records; the app never writes it.
    void localCurrentProfit;
    const { data, error } = await supabase.rpc('recalc_achievement_profit', {
      _user_id: user.id,
      _extra_realized: 0,
      _extra_unrealized: 0,
    });
    if (error) return;
    const row = Array.isArray(data) ? data[0] : data;
    const serverHighest = Number(row?.out_highest ?? 0);
    const serverCurrent = Number(row?.out_current ?? 0);
    localStorage.setItem(STORAGE_KEY(user.id), String(serverHighest));
    setState({
      highest: serverHighest,
      current: serverCurrent,
      lastRecalc: row?.out_last_recalc ?? new Date().toISOString(),
      loaded: true,
    });
  }, [user, state.highest]);

  return { ...state, syncFromLocal };
}
