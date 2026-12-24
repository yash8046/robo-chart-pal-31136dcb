import { supabase } from '@/integrations/supabase/client';
import { currentUser } from '@/lib/currentUser';
import { APP_VERSION, BUILD_NUMBER, PLATFORM } from '@/lib/appVersion';
import { usesLocalIosPreferences } from '@/lib/iosPrivacy';

export type UpdateEvent =
  | 'update_prompt_shown'
  | 'update_prompt_dismissed'
  | 'update_started'
  | 'update_completed'
  | 'mandatory_update_blocked'
  | 'update_check_failed'
  | 'backend_update_rejection';

export async function trackUpdateEvent(
  event: UpdateEvent,
  payload: {
    latest_build?: number | null;
    update_type?: string | null;
    metadata?: Record<string, unknown>;
  } = {},
) {
  if (usesLocalIosPreferences()) return;
  try {
    const user = await currentUser();
    await (supabase as any).from('app_update_events').insert({
      user_id: user?.id ?? null,
      event,
      platform: PLATFORM,
      client_version: APP_VERSION,
      client_build: BUILD_NUMBER,
      latest_build: payload.latest_build ?? null,
      update_type: payload.update_type ?? null,
      metadata: payload.metadata ?? {},
    });
  } catch {
    // Best-effort; never surface analytics failure to user.
  }
}
