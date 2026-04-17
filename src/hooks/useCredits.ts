import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

const CREDITS_CACHE_KEY = 'algoinsight_credits_cache';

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
  const [loading, setLoading] = useState(false);
  const fetchingRef = useRef(false);

  const updateCredits = useCallback((value: number) => {
    setCredits(value);
    setCachedCredits(value);
  }, []);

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
        updateCredits(data.credits ?? 0);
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
      updateCredits(data.credits);
      setLoading(false);
      return true;
    } catch {
      if (prev !== null) updateCredits(prev);
      setLoading(false);
      return false;
    }
  }, [user, credits, updateCredits]);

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
      updateCredits(data.credits);
      setLoading(false);
      return true;
    } catch {
      if (prev !== null) updateCredits(prev);
      setLoading(false);
      return false;
    }
  }, [user, credits, updateCredits]);

  const hasEnoughCredits = (required: number = 2) => (credits ?? 0) >= required;

  return {
    credits,
    loading,
    fetchCredits,
    deductCredits,
    addCredits,
    hasEnoughCredits,
  };
}
