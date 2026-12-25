import { RefreshCooldown, refreshLimited, type RefreshUnavailable } from '../../../supabase/functions/_shared/fno/refresh';
import { invokeFnoLive, isLiveInvokeError } from './liveClient';
import { worthAnotherTry } from '@/lib/requestLimits';
import { supabase } from '@/integrations/supabase/client';
import { FNO_ON_SEPARATE_PROJECT } from '@/integrations/supabase/fnoClient';

const cooldown = new RefreshCooldown();

async function scopeFromSession(): Promise<string> {
  if (FNO_ON_SEPARATE_PROJECT) return 'anonymous';
  try {
    const { data: { session } } = await supabase.auth.getSession();
    return session ? session.user.id : 'anonymous';
  } catch { return 'anonymous'; }
}

export async function requestLiveFno<T>(body: Record<string, unknown>): Promise<T | RefreshUnavailable | null> {
  const scope = await scopeFromSession();
  const waiting = cooldown.remaining(scope);
  if (waiting) return waiting;

  const ask = () => invokeFnoLive<T | { status?: string; code?: string; retryAfterSeconds?: number }>(body);
  let result = await ask();
  // One dropped request must not leave a screen empty until the next round.
  if (isLiveInvokeError(result) && worthAnotherTry(result.__error.status)) {
    await new Promise(resolve => setTimeout(resolve, 400));
    result = await ask();
  }
  if (isLiveInvokeError(result)) {
    const { status, retryAfterSeconds } = result.__error;
    if (status === 429) {
      const limited = refreshLimited(retryAfterSeconds ?? 60);
      cooldown.pause(scope, limited.retryAfterSeconds);
      return limited;
    }
    if (status === 404 || status === 400) {
      return { status: 'unavailable', code: 'not_configured', message: 'Live feed is not available for this instrument.', retryAfterSeconds: 300 };
    }
    // 5xx / network — treat as transient unavailable so callers can degrade.
    return { status: 'unavailable', code: 'provider_error', message: 'Live feed is temporarily unavailable.', retryAfterSeconds: 10 };
  }
  // Server-signalled rate limit (payload-level, not HTTP-level).
  const payload = result as { status?: string; code?: string; retryAfterSeconds?: number } | null;
  if (payload?.status === 'unavailable' && payload.code === 'rate_limited') {
    const limited = refreshLimited(payload.retryAfterSeconds ?? 60);
    cooldown.pause(scope, limited.retryAfterSeconds);
    return limited;
  }
  return result as T | null;
}
