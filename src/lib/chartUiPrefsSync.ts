/**
 * Cross-device sync for chart UI preferences (pinned drawing tools, bottom
 * dock order, dock hidden items). Pinned tools and dock order are stored in
 * localStorage for instant access, but localStorage is per-WebView — meaning
 * the Android app and the website each kept their own arrangement. We mirror
 * those values into `profiles.chart_ui_prefs` so signing in on any device
 * restores the same layout.
 */
import { supabase } from '@/integrations/supabase/client';
import { currentUser } from '@/lib/currentUser';
import { usesLocalIosPreferences } from '@/lib/iosPrivacy';
import type { DrawingMode } from '@/components/ChartDrawingTools';
import type { DockItemId } from '@/hooks/useDockOrder';

const PINNED_TOOLS_KEY = 'algoinsight_pinned_tools';
const DOCK_ORDER_KEY = 'chart-dock-order-v8';
const DOCK_HIDDEN_KEY = 'chart-dock-hidden-v8';

export interface ChartUiPrefs {
  pinned_tools?: DrawingMode[];
  dock_order?: DockItemId[];
  dock_hidden?: DockItemId[];
}

let pushTimer: number | null = null;
let lastPushedJson = '';
let suppressLocalNotifyUntil = 0;

function readLocal(): ChartUiPrefs {
  const out: ChartUiPrefs = {};
  try {
    const p = localStorage.getItem(PINNED_TOOLS_KEY);
    if (p) out.pinned_tools = JSON.parse(p);
  } catch {}
  try {
    const o = localStorage.getItem(DOCK_ORDER_KEY);
    if (o) out.dock_order = JSON.parse(o);
  } catch {}
  try {
    const h = localStorage.getItem(DOCK_HIDDEN_KEY);
    if (h) out.dock_hidden = JSON.parse(h);
  } catch {}
  return out;
}

function writeLocal(prefs: ChartUiPrefs) {
  // Apply silently — bump the suppression window so our own storage events
  // don't immediately bounce back as a push.
  suppressLocalNotifyUntil = Date.now() + 1500;
  try {
    if (prefs.pinned_tools) {
      localStorage.setItem(PINNED_TOOLS_KEY, JSON.stringify(prefs.pinned_tools));
      window.dispatchEvent(new StorageEvent('storage', { key: PINNED_TOOLS_KEY, newValue: JSON.stringify(prefs.pinned_tools) }));
    }
    if (prefs.dock_order) {
      localStorage.setItem(DOCK_ORDER_KEY, JSON.stringify(prefs.dock_order));
      window.dispatchEvent(new StorageEvent('storage', { key: DOCK_ORDER_KEY, newValue: JSON.stringify(prefs.dock_order) }));
    }
    if (prefs.dock_hidden) {
      localStorage.setItem(DOCK_HIDDEN_KEY, JSON.stringify(prefs.dock_hidden));
      window.dispatchEvent(new StorageEvent('storage', { key: DOCK_HIDDEN_KEY, newValue: JSON.stringify(prefs.dock_hidden) }));
    }
  } catch {}
}

async function pushNow() {
  if (usesLocalIosPreferences()) return;
  const user = await currentUser();
  if (!user) return;
  const prefs = readLocal();
  const json = JSON.stringify(prefs);
  if (json === lastPushedJson) return;
  lastPushedJson = json;
  await (supabase as any).from('profiles').update({ chart_ui_prefs: prefs }).eq('id', user.id);
}

function schedulePush() {
  if (Date.now() < suppressLocalNotifyUntil) return;
  if (pushTimer) window.clearTimeout(pushTimer);
  pushTimer = window.setTimeout(() => { pushNow().catch(() => {}); }, 600);
}

let hydrated = false;
/**
 * Pull the user's cloud-saved layout and apply it to localStorage. Only runs
 * once per session, then switches to push-on-change mode.
 */
export async function hydrateChartUiPrefs() {
  if (usesLocalIosPreferences()) return;
  if (hydrated) return;
  const user = await currentUser();
  if (!user) return;
  hydrated = true;

  const { data } = await (supabase as any)
    .from('profiles')
    .select('chart_ui_prefs')
    .eq('id', user.id)
    .maybeSingle();

  const cloud = (data?.chart_ui_prefs || {}) as ChartUiPrefs;
  // Cloud wins on hydrate so the device adopts the latest cross-device layout.
  if (cloud && (cloud.pinned_tools || cloud.dock_order || cloud.dock_hidden)) {
    writeLocal(cloud);
    lastPushedJson = JSON.stringify(readLocal());
  } else {
    // No cloud value yet — seed with whatever this device has so the other
    // devices pick it up next time.
    lastPushedJson = '';
    schedulePush();
  }
}

const WATCHED_KEYS = new Set([PINNED_TOOLS_KEY, DOCK_ORDER_KEY, DOCK_HIDDEN_KEY]);

let started = false;
export function startChartUiPrefsSync() {
  if (usesLocalIosPreferences()) return;
  if (started || typeof window === 'undefined') return;
  started = true;

  window.addEventListener('storage', (e) => {
    if (!e.key || !WATCHED_KEYS.has(e.key)) return;
    schedulePush();
  });

  // Also push on auth state changes so a fresh sign-in immediately syncs.
  supabase.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
      hydrated = false;
      hydrateChartUiPrefs().catch(() => {});
    }
  });
}
