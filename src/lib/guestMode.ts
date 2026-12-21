/**
 * Guest mode: lets visitors browse the app and place paper trades
 * entirely on-device (Dexie local DB in src/lib/localDb). Guests don't
 * have a Supabase session, so anything that needs the cloud — AI
 * features, plan upgrade, personal push, credit wallet sync — must
 * call `requireClaimedAccount(label)` which prompts them to sign in.
 *
 * Market orders are allowed in guest mode; GTT / AMO / Limit / bracket
 * live behind the pro plan gate and are hidden from guest/free users.
 *
 * On a paid upgrade, src/lib/localDb/upgradeSync.ts lifts the local
 * trading state into Supabase one-shot.
 */

const KEY = 'algoinsight_guest_mode';
const CHANGE_EVENT = 'algo:guest-mode-change';
const REQUIRE_AUTH_EVENT = 'algo:require-auth';

export function isGuestMode(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function setGuestMode(on: boolean) {
  try {
    if (on) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch {}
  try { window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: on })); } catch {}
}

export function subscribeGuestMode(cb: (on: boolean) => void): () => void {
  const handler = (e: Event) => cb((e as CustomEvent<boolean>).detail);
  window.addEventListener(CHANGE_EVENT, handler);
  return () => window.removeEventListener(CHANGE_EVENT, handler);
}

export interface RequireAuthDetail {
  feature?: string;
  description?: string;
}

/**
 * Gates a feature that needs a signed-in Supabase account. Returns
 * false (and prompts sign-in) when the user is in guest mode.
 *
 * Note: guests CAN trade — paper trades go through the local Dexie
 * repo in src/lib/localDb — so trading surfaces must NOT call this.
 * Use this for features that actually need the cloud: AI, plan
 * upgrade, personal push, credit wallet.
 */
export function requireAuth(feature?: string, description?: string): boolean {
  if (!isGuestMode()) return true;
  promptAuth(feature, description);
  return false;
}

/**
 * Alias for requireAuth kept for readability at call-sites that gate
 * cloud-only features (AI, upgrade). In the current model (no
 * anonymous server sessions) this is identical to requireAuth.
 */
export function requireClaimedAccount(feature?: string, description?: string): boolean {
  return requireAuth(feature, description);
}

/** Always opens the sign-in prompt, regardless of flags. */
export function promptAuth(feature?: string, description?: string) {
  try {
    window.dispatchEvent(
      new CustomEvent<RequireAuthDetail>(REQUIRE_AUTH_EVENT, {
        detail: { feature, description },
      })
    );
  } catch {}
}

export function subscribeRequireAuth(cb: (detail: RequireAuthDetail) => void): () => void {
  const handler = (e: Event) => cb((e as CustomEvent<RequireAuthDetail>).detail || {});
  window.addEventListener(REQUIRE_AUTH_EVENT, handler);
  return () => window.removeEventListener(REQUIRE_AUTH_EVENT, handler);
}
