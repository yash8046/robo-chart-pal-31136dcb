import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

export function useCredits() {
  const { user } = useAuth();
  const [credits, setCredits] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const fetchingRef = useRef(false);

  const fetchCredits = useCallback(async () => {
    if (!user || fetchingRef.current) return;
    fetchingRef.current = true;
    try {
      const { data, error } = await supabase.functions.invoke('manage-credits', {
        body: { action: 'get' },
      });
      if (!error && data) {
        setCredits(data.credits ?? 0);
      }
    } catch {
      // silent
    } finally {
      fetchingRef.current = false;
    }
  }, [user]);

  useEffect(() => {
    fetchCredits();
  }, [fetchCredits]);

  const deductCredits = useCallback(async (amount: number = 2, description?: string): Promise<boolean> => {
    if (!user) return false;
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('manage-credits', {
        body: { action: 'deduct', amount, description },
      });
      if (error || data?.error) {
        setLoading(false);
        if (data?.credits !== undefined) setCredits(data.credits);
        return false;
      }
      setCredits(data.credits);
      setLoading(false);
      return true;
    } catch {
      setLoading(false);
      return false;
    }
  }, [user]);

  const addCredits = useCallback(async (amount: number = 2, description?: string): Promise<boolean> => {
    if (!user) return false;
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('manage-credits', {
        body: { action: 'add', amount, description },
      });
      if (error || data?.error) {
        setLoading(false);
        return false;
      }
      setCredits(data.credits);
      setLoading(false);
      return true;
    } catch {
      setLoading(false);
      return false;
    }
  }, [user]);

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
