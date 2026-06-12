/**
 * Guest mode: lets visitors browse the app without signing in.
 * Read-only browsing is allowed; any action that costs credits, writes
 * user data, or executes a trade calls `requireAuth(label)` which prompts
 * the user to sign in and returns false.
 *
 * The guest flag is cleared the moment a real session is established.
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
 * If the user is in guest mode, opens the sign-in prompt and returns false.
 * Otherwise returns true and the caller may proceed.
 */
export function requireAuth(feature?: string, description?: string): boolean {
  if (!isGuestMode()) return true;
  promptAuth(feature, description);
  return false;
}

/** Always opens the sign-in prompt, regardless of guest-mode flag. */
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
