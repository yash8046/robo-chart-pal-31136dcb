import { useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { DAILY_CAPS, type XPAction } from '@/lib/gamificationEngine';

/**
 * Checks and increments daily XP caps for spam protection.
 * Returns true if the action is allowed (under cap), false if capped.
 * Uses a server-side security definer function to prevent client manipulation.
 */
export function useDailyXPCap() {
  const { user } = useAuth();

  const checkAndIncrement = useCallback(async (action: XPAction): Promise<boolean> => {
    if (!user) return false;
    const cap = DAILY_CAPS[action];
    if (!cap) return true; // No cap for this action

    const { data, error } = await supabase.rpc('check_and_increment_xp_cap', {
      _user_id: user.id,
      _action_type: action,
      _cap: cap,
    });

    if (error) {
      console.error('XP cap check failed:', error);
      return false;
    }

    return data === true;
  }, [user]);

  return { checkAndIncrement };
}
