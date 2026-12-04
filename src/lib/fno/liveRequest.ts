import { supabase } from '@/integrations/supabase/client';
import { FNO_ON_SEPARATE_PROJECT, fnoSupabase } from '@/integrations/supabase/fnoClient';
import { RefreshCooldown, refreshLimited, type RefreshUnavailable } from '../../../supabase/functions/_shared/fno/refresh';

const cooldown = new RefreshCooldown();

export async function requestLiveFno<T>(body: Record<string, unknown>): Promise<T | RefreshUnavailable | null> {
  const headers: Record<string, string> = {};
  let scope = 'anonymous';
  if (!FNO_ON_SEPARATE_PROJECT) {
    const { data: { session } } = await supabase.auth.getSession();
    // Signed-out visitors read the public feed with the anon key (same as the market ticker).
    if (session) {
      scope = session.user.id;
      headers.Authorization = `Bearer ${session.access_token}`;
    }
  }
  const waiting = cooldown.remaining(scope);
  if (waiting) return waiting;
  const { data, error } = await fnoSupabase.functions.invoke('fno-live', { body, headers });
  if (error) {
    const context = (error as { context?: Response }).context;
    if (context?.status === 429) {
      const payload = await context.clone().json().catch(() => null);
      const limited = refreshLimited(Number(payload?.retryAfterSeconds ?? context.headers.get('Retry-After') ?? 60));
      cooldown.pause(scope, limited.retryAfterSeconds);
      return limited;
    }
    if (context?.status === 404 || context?.status === 400) {
      return { status: 'unavailable', code: 'not_configured', message: 'Live feed is not available for this instrument.', retryAfterSeconds: 300 };
    }
    throw error;
  }
  if (data?.status === 'unavailable' && data.code === 'rate_limited') {
    const limited = refreshLimited(data.retryAfterSeconds);
    cooldown.pause(scope, limited.retryAfterSeconds);
    return limited;
  }
  return data as T | null;
}