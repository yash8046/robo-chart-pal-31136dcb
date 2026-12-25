/**
 * Keeps the chart settings and layout (pinned drawing tools, order of the bottom dock, hidden items)
 * the same on every device of an account, in `profiles.chart_ui_prefs`.
 *
 * The device comes first: charts read localStorage and never wait for the server. A change made here
 * that has not reached the server yet is sent, never overwritten by an older copy from the account.
 */
import { supabase } from '@/integrations/supabase/client';
import { currentUser } from '@/lib/currentUser';
import { usesLocalIosPreferences } from '@/lib/iosPrivacy';
import { CHART_SETTINGS_KEY } from '@/lib/chartSettings';
import { DOCK_HIDDEN_KEY, DOCK_ORDER_KEY } from '@/hooks/useDockOrder';

/** Name in the account → key on the device. */
const SYNCED = {
  pinned_tools: 'algoinsight_pinned_tools',
  dock_order: DOCK_ORDER_KEY,
  dock_hidden: DOCK_HIDDEN_KEY,
  chart_settings: CHART_SETTINGS_KEY,
} as const;
type Name = keyof typeof SYNCED;
type ChartUiPrefs = Partial<Record<Name, unknown>>;
const NAMES = Object.keys(SYNCED) as Name[];
const DEVICE_KEYS = new Set<string>(Object.values(SYNCED));

/** Set while a change made on this device has not been saved in the account. */
export const CHART_PREFS_UNSAVED_KEY = 'algoinsight:chart-prefs-unsaved';

let pushTimer: number | null = null;
let applying = false;
let hydratedFor: string | null = null;

function readLocal(): ChartUiPrefs {
  const out: ChartUiPrefs = {};
  for (const name of NAMES) {
    try {
      const raw = localStorage.getItem(SYNCED[name]);
      if (raw) out[name] = JSON.parse(raw);
    } catch { /* a broken value is left out */ }
  }
  return out;
}

/** Takes over the account's layout. Only what differs, so open charts do not redraw for nothing. */
function writeLocal(prefs: ChartUiPrefs) {
  applying = true;
  try {
    for (const name of NAMES) {
      if (!prefs[name]) continue;
      const key = SYNCED[name];
      const newValue = JSON.stringify(prefs[name]);
      if (localStorage.getItem(key) === newValue) continue;
      localStorage.setItem(key, newValue);
      window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
    }
  } catch { /* storage blocked */ } finally { applying = false; }
}

async function push() {
  const user = await currentUser();
  if (!user) return;
  const prefs = readLocal();
  const { error } = await (supabase as any).from('profiles').update({ chart_ui_prefs: prefs }).eq('id', user.id);
  // Changed again while saving: the next push clears the mark.
  if (!error && JSON.stringify(prefs) === JSON.stringify(readLocal())) localStorage.removeItem(CHART_PREFS_UNSAVED_KEY);
}

function schedulePush() {
  if (pushTimer) window.clearTimeout(pushTimer);
  pushTimer = window.setTimeout(() => { push().catch(() => {}); }, 600);
}

/** Once per account and session: sends what is waiting here, or takes over the account's layout. */
export async function hydrateChartUiPrefs() {
  if (usesLocalIosPreferences()) return;
  const user = await currentUser();
  if (!user || hydratedFor === user.id) return;
  hydratedFor = user.id;
  if (localStorage.getItem(CHART_PREFS_UNSAVED_KEY)) { schedulePush(); return; }

  const { data, error } = await (supabase as any)
    .from('profiles')
    .select('chart_ui_prefs')
    .eq('id', user.id)
    .maybeSingle();
  if (error) { hydratedFor = null; return; }
  // Changed while the account was being read: the change is newer.
  if (localStorage.getItem(CHART_PREFS_UNSAVED_KEY)) return;
  const account = (data?.chart_ui_prefs || {}) as ChartUiPrefs;
  if (NAMES.some(name => account[name])) writeLocal(account);
  else if (Object.keys(readLocal()).length) schedulePush();
}

let started = false;
export function startChartUiPrefsSync() {
  if (usesLocalIosPreferences()) return;
  if (started || typeof window === 'undefined') return;
  started = true;

  window.addEventListener('storage', (e) => {
    if (applying || !e.key || !DEVICE_KEYS.has(e.key)) return;
    try { localStorage.setItem(CHART_PREFS_UNSAVED_KEY, '1'); } catch { /* storage blocked */ }
    schedulePush();
  });

  supabase.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') hydratedFor = null;
    // Supabase forbids other auth calls inside this callback, so the read starts after it.
    if (event === 'SIGNED_IN') window.setTimeout(() => { hydrateChartUiPrefs().catch(() => {}); }, 0);
  });
}
