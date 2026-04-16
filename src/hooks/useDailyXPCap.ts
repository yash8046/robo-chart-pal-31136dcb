import { useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { DAILY_CAPS, type XPAction } from '@/lib/gamificationEngine';

/**
 * Checks and increments daily XP caps for spam protection.
 * Returns true if the action is allowed (under cap), false if capped.
 */
export function useDailyXPCap() {
  const { user } = useAuth();

  const checkAndIncrement = useCallback(async (action: XPAction): Promise<boolean> => {
    if (!user) return false;
    const cap = DAILY_CAPS[action];
    if (!cap) return true; // No cap for this action

    const today = new Date().toISOString().split('T')[0];

    // Try to get existing cap record
    const { data } = await supabase
      .from('daily_xp_caps')
      .select('*')
      .eq('user_id', user.id)
      .eq('cap_date', today)
      .eq('action_type', action)
      .single();

    if (!data) {
      // First action today
      await supabase.from('daily_xp_caps').insert({
        user_id: user.id,
        cap_date: today,
        action_type: action,
        count: 1,
      });
      return true;
    }

    if (data.count >= cap) return false; // Capped

    await supabase.from('daily_xp_caps')
      .update({ count: data.count + 1, updated_at: new Date().toISOString() })
      .eq('id', data.id);

    return true;
  }, [user]);

  return { checkAndIncrement };
}
