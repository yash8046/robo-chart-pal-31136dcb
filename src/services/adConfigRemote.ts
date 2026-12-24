/**
 * Ad settings shared by every installed app (`public.ad_system_config`).
 *
 * The app reads them on start and follows live changes. Only the Ads page writes
 * them, with an explicit save. Earlier every admin's device copied its local
 * settings to all users in the background, so an outdated device could undo a
 * change and a refused write went unnoticed.
 */
import { supabase } from '@/integrations/supabase/client';
import { useAdSystem, type AdSystemConfig } from '@/config/adSystem';
import { errorMessage } from '@/lib/adminRequests';
import type { Json } from '@/integrations/supabase/types';

let initialized = false;

function hydrate(config: unknown) {
  const next = config as Partial<AdSystemConfig> | null | undefined;
  if (!next || typeof next !== 'object' || !(next.placements || next.flags || next.global || next.preset)) return;
  useAdSystem.getState().hydrateFromRemote(next);
}

export async function initAdConfigRemote(): Promise<void> {
  if (initialized) return;
  initialized = true;
  try {
    const { data } = await supabase.from('ad_system_config').select('config').eq('id', 1).maybeSingle();
    hydrate(data?.config);
  } catch (e) {
    console.warn('[adConfigRemote] initial fetch failed', e);
  }
  supabase
    .channel('ad_system_config')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'ad_system_config', filter: 'id=eq.1' },
      (payload) => hydrate((payload.new as { config?: unknown } | null)?.config))
    .subscribe();
}

export async function loadAdConfig(): Promise<{ config: Partial<AdSystemConfig>; version: number }> {
  const { data, error } = await supabase.from('ad_system_config').select('config,version').eq('id', 1).single();
  if (error) throw new Error(errorMessage(error));
  return { config: (data.config ?? {}) as Partial<AdSystemConfig>, version: data.version };
}

/** Saves for all users, unless someone else saved since `version` was read. */
export async function saveAdConfig(config: AdSystemConfig, version: number): Promise<void> {
  const { data, error } = await supabase.from('ad_system_config')
    .update({ config: config as unknown as Json, version: version + 1, updated_at: new Date().toISOString() })
    .eq('id', 1).eq('version', version).select('id');
  if (error) throw new Error(errorMessage(error));
  if (!data.length) throw new Error('Someone else changed the ad settings, or your role does not allow this. Refresh and try again.');
  hydrate(config);
}
