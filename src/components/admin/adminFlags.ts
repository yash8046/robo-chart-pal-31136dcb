// Saving a feature flag, and what a switch really does. Some flags are kill
// switches that stop something when ON ("ads_global_kill"), others stop it when
// OFF ("signup_enabled"), so a warning cannot go by the switch position alone.
import { supabase } from '@/integrations/supabase/client';
import { savedRows } from '@/lib/adminRequests';
import { flagStore, type FeatureFlag } from '@/lib/featureFlags';

export const FLAG_KEY = /^[a-z][a-z0-9_]{2,59}$/;

export const stopsWhenOn = (key: string) => key.endsWith('_kill');
/** True while the flag is blocking the feature it controls. */
export const isBlocking = (flag: Pick<FeatureFlag, 'key' | 'enabled' | 'is_kill_switch'>) =>
  stopsWhenOn(flag.key) ? flag.enabled : flag.is_kill_switch && !flag.enabled;
/** True when this change takes something away from users and needs a confirmation. */
export const needsConfirm = (flag: Pick<FeatureFlag, 'key' | 'is_kill_switch'>, enabled: boolean) =>
  stopsWhenOn(flag.key) ? enabled : !enabled;

/** Shows the change at once and puts the old value back if the server refuses it. */
export async function saveFlag(flag: FeatureFlag, patch: Partial<Pick<FeatureFlag, 'enabled' | 'value'>>) {
  flagStore.upsertLocal({ ...flag, ...patch, updated_at: new Date().toISOString() });
  try {
    await savedRows(supabase.from('feature_flags').update(patch).eq('key', flag.key).select('key'));
  } catch (error) {
    flagStore.upsertLocal(flag);
    throw error;
  }
}

/** Rows without any code behind them. Shown as "Not used" and not switchable, so nobody expects an effect. */
const UNUSED = new Set(['experimental_ui']);
export const isUnused = (key: string) => UNUSED.has(key);
