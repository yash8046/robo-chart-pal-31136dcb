/**
 * Remote sync for the Ad Monetization config.
 *
 * - Fetches `public.ad_system_config` on boot and hydrates the local zustand store.
 * - Subscribes to Postgres realtime so admin changes reach every installed app instantly.
 * - If the current user is an admin, mirrors local store changes back to Supabase
 *   (debounced). Non-admins fail RLS silently and the writer disables itself.
 */
import { supabase } from '@/integrations/supabase/client';
import { useAdSystem, type AdSystemConfig } from '@/config/adSystem';

let initialized = false;
let applyingRemote = false;
let canWrite = true;
let writeTimer: ReturnType<typeof setTimeout> | null = null;
let lastPushedJson = '';

function hydrate(config: Partial<AdSystemConfig> | null | undefined) {
  if (!config || typeof config !== 'object') return;
  if (!config.placements && !config.flags && !config.global && !config.preset) return;
  applyingRemote = true;
  try {
    useAdSystem.getState().hydrateFromRemote(config);
    lastPushedJson = JSON.stringify(snapshot());
  } finally {
    // Release on next tick so the persist middleware finishes first.
    setTimeout(() => { applyingRemote = false; }, 0);
  }
}

function snapshot(): Partial<AdSystemConfig> {
  const s = useAdSystem.getState();
  return { preset: s.preset, global: s.global, flags: s.flags, placements: s.placements };
}

async function pushRemote() {
  if (!canWrite) return;
  const config = snapshot();
  const json = JSON.stringify(config);
  if (json === lastPushedJson) return;

  const { error } = await supabase
    .from('ad_system_config')
    .update({
      config: config as any,
      updated_at: new Date().toISOString(),
      version: ((await supabase.from('ad_system_config').select('version').eq('id', 1).maybeSingle()).data?.version ?? 0) + 1,
    } as any)
    .eq('id', 1);

  if (error) {
    // RLS will reject non-admins — disable further attempts silently.
    if (/row-level security|permission denied|policy/i.test(error.message ?? '')) {
      canWrite = false;
    } else {
      // eslint-disable-next-line no-console
      console.warn('[adConfigRemote] push failed:', error.message);
    }
    return;
  }
  lastPushedJson = json;
}

function schedulePush() {
  if (applyingRemote || !canWrite) return;
  if (writeTimer) clearTimeout(writeTimer);
  writeTimer = setTimeout(() => { pushRemote().catch(() => {}); }, 600);
}

export async function initAdConfigRemote(): Promise<void> {
  if (initialized) return;
  initialized = true;

  // 1) Initial fetch
  try {
    const { data, error } = await supabase
      .from('ad_system_config')
      .select('config')
      .eq('id', 1)
      .maybeSingle();
    if (!error && data?.config) hydrate(data.config as Partial<AdSystemConfig>);
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[adConfigRemote] initial fetch failed', e);
  }

  // 2) Realtime subscription
  try {
    supabase
      .channel('ad_system_config')
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'ad_system_config', filter: 'id=eq.1' },
        (payload: any) => {
          const next = (payload?.new?.config ?? null) as Partial<AdSystemConfig> | null;
          if (next) hydrate(next);
        })
      .subscribe();
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[adConfigRemote] realtime subscribe failed', e);
  }

  // 3) Mirror local changes upstream (admin only — RLS gates writes)
  useAdSystem.subscribe(() => schedulePush());
}

/** Manual push (e.g. from a "Save" button). No-op for non-admins. */
export async function pushAdConfigRemote(): Promise<void> {
  await pushRemote();
}
