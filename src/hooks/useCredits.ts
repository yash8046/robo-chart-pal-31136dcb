import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

const CREDITS_CACHE_KEY = 'algoinsight_credits_cache';

export interface CreditBalance {
  total: number;
  daily: number;
  monthly: number;
  purchased: number;
  bonus: number;
}

const emptyBalance: CreditBalance = { total: 0, daily: 0, monthly: 0, purchased: 0, bonus: 0 };

function getCachedCredits(): number | null {
  try {
    const raw = localStorage.getItem(CREDITS_CACHE_KEY);
    if (raw) {
      const { credits, ts } = JSON.parse(raw);
      // Cache valid for 30 minutes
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

export function useCredits() {
  const { user } = useAuth();
  const [credits, setCredits] = useState<number | null>(() => getCachedCredits());
  const [balance, setBalance] = useState<CreditBalance | null>(null);
  const [loading, setLoading] = useState(false);
  const fetchingRef = useRef(false);

  const updateCredits = useCallback((value: number, nextBalance?: Partial<CreditBalance>) => {
    setCredits(value);
    setCachedCredits(value);
    if (nextBalance) {
      setBalance({
        total: value,
        daily: nextBalance.daily ?? 0,
        monthly: nextBalance.monthly ?? 0,
        purchased: nextBalance.purchased ?? 0,
        bonus: nextBalance.bonus ?? 0,
      });
    }
  }, []);

  const addLocalCredits = useCallback((amount: number) => {
    setCredits((prev) => {
      const next = (prev ?? 0) + amount;
      setCachedCredits(next);
      return next;
    });
    setBalance((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        total: prev.total + amount,
        purchased: prev.purchased + amount,
      };
    });
  }, []);

  const applyCreditResponse = useCallback((data: any) => {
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

    updateCredits(nextBalance.total, nextBalance);
  }, [updateCredits]);

  const fetchCredits = useCallback(async () => {
    if (!user || fetchingRef.current) return;
    fetchingRef.current = true;
    try {
      // Ensure we have a fresh session before invoking
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return;
      const { data, error } = await supabase.functions.invoke('manage-credits', {
        body: { action: 'get' },
      });
      if (!error && data) {
        applyCreditResponse(data);
      }
    } catch {
      // silent
    } finally {
      fetchingRef.current = false;
    }
  }, [user, updateCredits]);

  useEffect(() => {
    fetchCredits();
  }, [fetchCredits]);

  const deductCredits = useCallback(async (amount: number = 2, description?: string): Promise<boolean> => {
    if (!user) return false;
    // Optimistic update
    const prev = credits;
    if (prev !== null && prev >= amount) {
      updateCredits(prev - amount);
    }
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('manage-credits', {
        body: { action: 'deduct', amount, description },
      });
      if (error || data?.error) {
        // Rollback
        if (prev !== null) updateCredits(prev);
        if (data?.credits !== undefined) updateCredits(data.credits);
        setLoading(false);
        return false;
      }
      applyCreditResponse(data);
      setLoading(false);
      return true;
    } catch {
      if (prev !== null) updateCredits(prev);
      setLoading(false);
      return false;
    }
  }, [user, credits, updateCredits, applyCreditResponse]);

  const addCredits = useCallback(async (amount: number = 2, description?: string): Promise<boolean> => {
    if (!user) return false;
    // Optimistic update
    const prev = credits;
    updateCredits((prev ?? 0) + amount);
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('manage-credits', {
        body: { action: 'add', amount, description },
      });
      if (error || data?.error) {
        if (prev !== null) updateCredits(prev);
        setLoading(false);
        return false;
      }
      applyCreditResponse(data);
      setLoading(false);
      return true;
    } catch {
      if (prev !== null) updateCredits(prev);
      setLoading(false);
      return false;
    }
  }, [user, credits, updateCredits, applyCreditResponse]);

  const hasEnoughCredits = (required: number = 2) => (credits ?? 0) >= required;

  return {
    credits,
    balance: balance ?? (credits !== null ? { ...emptyBalance, total: credits } : null),
    loading,
    fetchCredits,
    addLocalCredits,
    deductCredits,
    addCredits,
    hasEnoughCredits,
  };
}
