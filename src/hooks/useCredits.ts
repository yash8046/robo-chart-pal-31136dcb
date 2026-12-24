import { useEffect, useCallback, useSyncExternalStore, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { readSupabaseErrorPayload } from '@/lib/supabaseErrorPayload';

const CREDITS_CACHE_KEY = 'algoinsight_credits_cache';

export interface CreditBalance {
  total: number;
  daily: number;
  monthly: number;
  purchased: number;
  bonus: number;
}

const emptyBalance: CreditBalance = { total: 0, daily: 0, monthly: 0, purchased: 0, bonus: 0 };

// ---------- Global reactive store (single source of truth) ----------
interface CreditState {
  credits: number | null;
  balance: CreditBalance | null;
  loading: boolean;
}

let state: CreditState = {
  credits: getCachedCredits(),
  balance: null,
  loading: false,
};
const listeners = new Set<() => void>();
function getSnapshot() { return state; }
function subscribe(cb: () => void) { listeners.add(cb); return () => { listeners.delete(cb); }; }
function setState(patch: Partial<CreditState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function getCachedCredits(): number | null {
  try {
    const raw = localStorage.getItem(CREDITS_CACHE_KEY);
    if (raw) {
      const { credits, ts } = JSON.parse(raw);
      if (Date.now() - ts < 30 * 60 * 1000) return credits;
    }
  } catch {}
  return null;
}

function setCachedCredits(credits: number) {
  try {
    localStorage.setItem(CREDITS_CACHE_KEY, JSON.stringify({ credits, ts: Date.now() }));
  } catch {}
}

function writeCredits(value: number, nextBalance?: CreditBalance | null) {
  setCachedCredits(value);
  setState({
    credits: value,
    balance: nextBalance ?? (state.balance ? { ...state.balance, total: value } : null),
  });
}

function applyCreditResponse(data: any) {
  const responseBalance = data?.balance;
  const nextBalance: CreditBalance = responseBalance ? {
    total: responseBalance.total ?? data?.credits ?? 0,
    daily: responseBalance.daily ?? 0,
    monthly: responseBalance.monthly ?? 0,
    purchased: responseBalance.topup ?? responseBalance.purchased ?? 0,
    bonus: responseBalance.bonus ?? 0,
  } : {
    total: data?.credits ?? 0,
    daily: data?.daily_credits ?? 0,
    monthly: data?.monthly_credits ?? 0,
    purchased: data?.purchased_credits ?? 0,
    bonus: data?.bonus_credits ?? 0,
  };
  writeCredits(nextBalance.total, nextBalance);
}

let fetchInFlight: Promise<void> | null = null;

async function fetchCreditsGlobal() {
  if (fetchInFlight) return fetchInFlight;
  fetchInFlight = (async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return;
      const { data, error } = await supabase.functions.invoke('manage-credits', {
        body: { action: 'get' },
      });
      if (error) {
        // Stale/corrupt JWT (e.g. missing sub claim). Try refresh once, else sign out so the app
        // recovers instead of looping on 401s and rendering a blank screen.
        const msg = (error as any)?.message || '';
        if (msg.includes('401') || /invalid token/i.test(msg)) {
          const { data: refreshed, error: refreshErr } = await supabase.auth.refreshSession();
          if (refreshErr || !refreshed?.session) {
            await supabase.auth.signOut().catch(() => {});
          }
        }
        return;
      }
      if (data) applyCreditResponse(data);
    } catch {} finally {
      fetchInFlight = null;
    }
  })();
  return fetchInFlight;
}


// ---------- Cross-tab sync via storage events ----------
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== CREDITS_CACHE_KEY || !e.newValue) return;
    try {
      const { credits } = JSON.parse(e.newValue);
      if (typeof credits === 'number' && credits !== state.credits) {
        setState({ credits, balance: state.balance ? { ...state.balance, total: credits } : null });
      }
    } catch {}
  });
}

// ---------- Ad rewards ----------
// Remembered so nobody watches an ad that can no longer earn a credit today.
const AD_LIMIT_KEY = 'algoinsight_ad_credits_used_up';
const indiaDate = () => new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
function markAdCreditsUsedUp() {
  try { localStorage.setItem(AD_LIMIT_KEY, indiaDate()); } catch { /* the server still refuses */ }
}
export function adCreditsUsedUp(): boolean {
  try { return localStorage.getItem(AD_LIMIT_KEY) === indiaDate(); } catch { return false; }
}
export const AD_CREDITS_USED_UP = "You've earned all ad credits for today. Come back tomorrow.";

// ---------- Public API ----------
export function setCreditsLocal(value: number) { writeCredits(value); }
export function adjustCreditsLocal(delta: number) {
  const next = Math.max(0, (state.credits ?? 0) + delta);
  writeCredits(next);
}
export function refreshCredits() { return fetchCreditsGlobal(); }

export function useCredits() {
  const { user } = useAuth();
  const snap = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const fetchedForUserRef = useRef<string | null>(null);

  useEffect(() => {
    if (!user) {
      fetchedForUserRef.current = null;
      return;
    }
    if (fetchedForUserRef.current === user.id) return;
    fetchedForUserRef.current = user.id;
    fetchCreditsGlobal();
  }, [user]);

  useEffect(() => {
    if (!user) return;

    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') fetchCreditsGlobal();
    };
    const refreshOnFocus = () => { fetchCreditsGlobal(); };

    // Keep a long-running native/web session in sync when the IST day changes.
    // The server remains authoritative; this timer only refreshes the display.
    const now = Date.now();
    const istNow = now + 5.5 * 60 * 60 * 1000;
    const nextIstMidnight = (Math.floor(istNow / 86_400_000) + 1) * 86_400_000 - 5.5 * 60 * 60 * 1000;
    const midnightTimer = window.setTimeout(() => {
      fetchCreditsGlobal();
    }, Math.max(1_000, nextIstMidnight - now + 2_000));

    window.addEventListener('focus', refreshOnFocus);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      window.clearTimeout(midnightTimer);
      window.removeEventListener('focus', refreshOnFocus);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [user]);

  const fetchCredits = useCallback(() => fetchCreditsGlobal(), []);

  const updateCredits = useCallback((value: number) => writeCredits(value), []);
  const addLocalCredits = useCallback((amount: number) => adjustCreditsLocal(amount), []);

  const deductCredits = useCallback(async (amount: number = 2, description?: string): Promise<boolean> => {
    if (!user) return false;
    const prev = state.credits;
    if (prev !== null && prev >= amount) writeCredits(prev - amount);
    setState({ loading: true });
    try {
      const { data, error } = await supabase.functions.invoke('manage-credits', {
        body: { action: 'deduct', amount, description },
      });
      if (error || data?.error) {
        if (prev !== null) writeCredits(prev);
        if (data?.credits !== undefined) writeCredits(data.credits);
        return false;
      }
      applyCreditResponse(data);
      return true;
    } catch {
      if (prev !== null) writeCredits(prev);
      return false;
    } finally {
      setState({ loading: false });
    }
  }, [user]);

  /** Claims the credit for one watched ad; the server decides the amount and the daily limit. */
  const claimAdCredit = useCallback(async (): Promise<{ ok: boolean; message?: string }> => {
    if (!user) return { ok: false };
    setState({ loading: true });
    try {
      const { data, error } = await supabase.functions.invoke('manage-credits', {
        body: { action: 'add', description: 'ad_reward' },
      });
      if (error) {
        const payload = await readSupabaseErrorPayload(error);
        if (payload?.error === 'daily_limit_reached') markAdCreditsUsedUp();
        return { ok: false, message: payload?.message };
      }
      if (data?.ad_rewards_left === 0) markAdCreditsUsedUp();
      applyCreditResponse(data);
      return { ok: true };
    } catch {
      return { ok: false };
    } finally {
      setState({ loading: false });
    }
  }, [user]);

  const hasEnoughCredits = (required: number = 2) => (snap.credits ?? 0) >= required;

  return {
    credits: snap.credits,
    balance: snap.balance ?? (snap.credits !== null ? { ...emptyBalance, total: snap.credits } : null),
    loading: snap.loading,
    fetchCredits,
    updateCredits,
    addLocalCredits,
    deductCredits,
    claimAdCredit,
    hasEnoughCredits,
  };
}
