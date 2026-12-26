/**
 * Keeps the chart settings and layout (pinned drawing tools, order of the bottom dock, hidden items),
 * the extra watchlists and the saved baskets the same on every device of an account, in
 * `profiles.chart_ui_prefs`.
 *
 * The device comes first: screens read localStorage and never wait for the server. A change made here
 * that has not reached the server yet is sent, never overwritten by an older copy from the account.
 * Each entry is saved on its own, on top of what the account holds: an older app version or a device
 * that does not know an entry must not remove it.
 */
import { supabase } from '@/integrations/supabase/client';
import { currentUser } from '@/lib/currentUser';
import { usesLocalIosPreferences } from '@/lib/iosPrivacy';
import { CHART_SETTINGS_KEY } from '@/lib/chartSettings';
import { DOCK_HIDDEN_KEY, DOCK_ORDER_KEY } from '@/hooks/useDockOrder';
import { WATCHLISTS_KEY } from '@/lib/watchlists';
import { SAVED_BASKETS_KEY } from '@/lib/fno/savedBaskets';

/** Name in the account → key on the device. */
const SYNCED = {
  pinned_tools: 'algoinsight_pinned_tools',
  dock_order: DOCK_ORDER_KEY,
  dock_hidden: DOCK_HIDDEN_KEY,
  chart_settings: CHART_SETTINGS_KEY,
  watchlists: WATCHLISTS_KEY,
  baskets: SAVED_BASKETS_KEY,
} as const;
type Name = keyof typeof SYNCED;
type ChartUiPrefs = Partial<Record<Name, unknown>>;
const NAMES = Object.keys(SYNCED) as Name[];
const DEVICE_KEYS = new Set<string>(Object.values(SYNCED));

/** Names of the entries changed on this device that are not saved in the account yet. */
export const CHART_PREFS_UNSAVED_KEY = 'algoinsight:chart-prefs-unsaved';
function unsaved(): Name[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(CHART_PREFS_UNSAVED_KEY) ?? 'null');
    // Earlier versions only wrote "1" for "something".
    return Array.isArray(saved) ? NAMES.filter(n => saved.includes(n)) : saved ? NAMES : [];
  } catch { return []; }
}
function markUnsaved(names: Name[]) {
  try {
    if (names.length) localStorage.setItem(CHART_PREFS_UNSAVED_KEY, JSON.stringify(names));
    else localStorage.removeItem(CHART_PREFS_UNSAVED_KEY);
  } catch { /* storage blocked */ }
}

let pushTimer: number | null = null;
let applying = false;
let hydratedFor: string | null = null;

function readLocal(names: Name[] = NAMES): ChartUiPrefs {
  const out: ChartUiPrefs = {};
  for (const name of names) {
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

const readAccount = (userId: string) => (supabase as any).from('profiles').select('chart_ui_prefs').eq('id', userId).maybeSingle();

async function push() {
  const user = await currentUser();
  if (!user) return;
  const names = unsaved();
  if (!names.length) return;
  const { data, error: readError } = await readAccount(user.id);
  if (readError) return;
  const mine = readLocal(names);
  const { error } = await (supabase as any).from('profiles').update({ chart_ui_prefs: { ...(data?.chart_ui_prefs ?? {}), ...mine } }).eq('id', user.id);
  // An entry changed again while saving keeps its mark, and the next push sends it.
  if (!error) markUnsaved(unsaved().filter(n => !names.includes(n) || JSON.stringify(mine[n]) !== JSON.stringify(readLocal([n])[n])));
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

  const { data, error } = await readAccount(user.id);
  if (error) { hydratedFor = null; if (unsaved().length) schedulePush(); return; }
  const account = (data?.chart_ui_prefs || {}) as ChartUiPrefs;
  // What was changed here, also while the account was being read, is newer than the account's copy.
  const changed = unsaved();
  writeLocal(Object.fromEntries(NAMES.filter(n => account[n] && !changed.includes(n)).map(n => [n, account[n]])));
  // What only this device has is sent too, for example after an older app version saved without it.
  const missing = NAMES.filter(n => !account[n] && readLocal([n])[n] !== undefined);
  if (changed.length || missing.length) { markUnsaved([...new Set([...changed, ...missing])]); schedulePush(); }
}

let started = false;
export function startChartUiPrefsSync() {
  if (usesLocalIosPreferences()) return;
  if (started || typeof window === 'undefined') return;
  started = true;

  window.addEventListener('storage', (e) => {
    if (applying || !e.key || !DEVICE_KEYS.has(e.key)) return;
    const name = NAMES.find(n => SYNCED[n] === e.key);
    if (name) markUnsaved([...new Set([...unsaved(), name])]);
    schedulePush();
  });

  supabase.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') hydratedFor = null;
    // Supabase forbids other auth calls inside this callback, so the read starts after it.
    if (event === 'SIGNED_IN') window.setTimeout(() => { hydrateChartUiPrefs().catch(() => {}); }, 0);
  });
}
