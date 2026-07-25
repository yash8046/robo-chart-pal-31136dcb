import { useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { BUILD_NUMBER, PLATFORM } from '@/lib/appVersion';
import { useUpdateStore, type ActiveRelease } from '@/stores/updateStore';
import { trackUpdateEvent } from '@/lib/updateAnalytics';

// Poll fallback (realtime is primary). Short enough that a missed event still
// reaches the user quickly, long enough not to hammer the edge function.
const POLL_MS = 30 * 60 * 1000; // 30 minutes (realtime channel + visibilitychange handle fast paths)

const SS_KEY = 'algoinsight.update.last_release';

/** Read last known release from sessionStorage so offline launch still shows banners. */
function loadCachedRelease(): ActiveRelease | null {
  try {
    const raw = sessionStorage.getItem(SS_KEY);
    return raw ? (JSON.parse(raw) as ActiveRelease) : null;
  } catch { return null; }
}
function saveCachedRelease(r: ActiveRelease | null) {
  try {
    if (r) sessionStorage.setItem(SS_KEY, JSON.stringify(r));
    else sessionStorage.removeItem(SS_KEY);
  } catch { /* ignore */ }
}

async function fetchActiveRelease(): Promise<ActiveRelease | null> {
  try {
    const { data, error } = await supabase.functions.invoke('version-check', {
      body: { platform: PLATFORM, client_build: BUILD_NUMBER },
    });
    if (error) throw error;
    const release = (data && (data as any).release) as ActiveRelease | null | undefined;
    return release ?? null;
  } catch (e) {
    trackUpdateEvent('update_check_failed', { metadata: { error: (e as any)?.message } });
    return null;
  }
}

let intervalHandle: number | null = null;

export function useUpdateCheck() {
  useEffect(() => {
    // Update checks are only meaningful on the native apps. The web build is
    // always served fresh from the CDN — skip entirely so we don't ping the
    // edge function, subscribe to realtime, or render banners on web.
    if (PLATFORM === 'web') return;

    let cancelled = false;

    const run = async () => {
      // Seed from cached release first so UI doesn't flash empty.
      const cached = loadCachedRelease();
      if (cached) useUpdateStore.getState().setFromRelease(cached, BUILD_NUMBER);

      const fresh = await fetchActiveRelease();
      if (cancelled) return;
      if (fresh) {
        saveCachedRelease(fresh);
        useUpdateStore.getState().setFromRelease(fresh, BUILD_NUMBER);
        const sev = useUpdateStore.getState().severity;
        if (sev === 'mandatory') {
          trackUpdateEvent('mandatory_update_blocked', { latest_build: fresh.build_number, update_type: fresh.update_type });
        } else if (sev !== 'none') {
          trackUpdateEvent('update_prompt_shown', { latest_build: fresh.build_number, update_type: fresh.update_type });
        }
      }
    };

    void run();

    if (intervalHandle == null) {
      intervalHandle = window.setInterval(() => { void run(); }, POLL_MS);
    }

    const onVis = () => { if (document.visibilityState === 'visible') void run(); };
    document.addEventListener('visibilitychange', onVis);

    // Cross-tab sync: any tab that learns about a mandatory update broadcasts it.
    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel('algoinsight-update');
      bc.onmessage = (ev) => {
        const r = ev?.data as ActiveRelease | null;
        if (r) useUpdateStore.getState().setFromRelease(r, BUILD_NUMBER);
      };
    } catch { /* ignore — Safari private mode etc. */ }

    const unsub = useUpdateStore.subscribe((state, prev) => {
      if (state.release && state.release !== prev.release && bc) {
        try { bc.postMessage(state.release); } catch { /* ignore */ }
      }
    });

    // Realtime: when admin edits app_releases for our platform, refetch
    // immediately so the mandatory/optional state lands within seconds — not
    // after the 2-minute poll. Falls back silently if realtime is unavailable.
    const channel = supabase
      .channel(`app_releases_${PLATFORM}`)
      .on(
        'postgres_changes' as any,
        { event: '*', schema: 'public', table: 'app_releases', filter: `platform=eq.${PLATFORM}` },
        () => { void run(); },
      )
      .subscribe();

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVis);
      unsub();
      try { bc?.close(); } catch { /* ignore */ }
      try { supabase.removeChannel(channel); } catch { /* ignore */ }
    };
  }, []);
}

