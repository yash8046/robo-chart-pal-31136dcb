/**
 * Guest mode: lets visitors browse the app without signing in.
 * Read-only browsing is allowed; any action that costs credits, writes
 * user data, or executes a trade calls `requireAuth(label)` which prompts
 * the user to sign in and returns false.
 *
 * Two guest shapes exist:
 *   1. Client-only guest flag (localStorage KEY): no server session.
 *      Can browse, cannot trade. Set when anonymous sign-in is disabled
 *      or unavailable.
 *   2. Supabase anonymous user: real server session with is_anonymous =
 *      true. Can browse AND place paper trades. AI features and plan
 *      upgrade still prompt to claim the account with an email first.
 *      AuthContext mirrors `user.is_anonymous` into `setAnonymousUser()`
 *      so `requireAuth` here can see it without a React import.
 *
 * Any flag is cleared the moment a real (claimed) session is established.
 */

const KEY = 'algoinsight_guest_mode';
const CHANGE_EVENT = 'algo:guest-mode-change';
const REQUIRE_AUTH_EVENT = 'algo:require-auth';

let _isAnonymousUser = false;

/** AuthContext calls this whenever the Supabase user changes so
 *  `requireAuth()` / `isGuestLike()` can see the anonymous flag. */
export function setAnonymousUser(on: boolean) {
  _isAnonymousUser = !!on;
}

/** True when the signed-in Supabase user is anonymous (not yet claimed). */
export function isAnonymousUser(): boolean {
  return _isAnonymousUser;
}

/** True when the user has no claimed account — either client-only guest or
 *  a Supabase anonymous session. Any feature that needs a real account
 *  (AI, plan upgrade, personal push) should gate on this. */
export function isGuestLike(): boolean {
  return isGuestMode() || _isAnonymousUser;
}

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
  /** True when the current user is a Supabase anonymous (guest) account.
   *  The AuthGatePrompt uses this to show "Claim your account" copy
   *  instead of "Sign in" and preserves their trades on conversion. */
  claim?: boolean;
}

/**
 * Gates a feature that needs ANY server session — paper trades,
 * watchlist writes, basic reads that hit RLS. Returns true for either
 * a claimed user or a Supabase anonymous user; only prompts for pure
 * client-only guests (no server session at all).
 */
export function requireAuth(feature?: string, description?: string): boolean {
  if (!isGuestMode()) return true;
  promptAuth(feature, description);
  return false;
}

/**
 * Gates a feature that requires a *real* claimed account even if the
 * user already has a server session — AI, plan upgrade, personal push.
 * Returns true only for signed-in non-anonymous users; prompts for
 * both client-only guests AND Supabase anonymous users.
 */
export function requireClaimedAccount(feature?: string, description?: string): boolean {
  if (!isGuestLike()) return true;
  promptAuth(feature, description);
  return false;
}

/** Always opens the sign-in / claim prompt, regardless of flags. */
export function promptAuth(feature?: string, description?: string) {
  try {
    window.dispatchEvent(
      new CustomEvent<RequireAuthDetail>(REQUIRE_AUTH_EVENT, {
        detail: { feature, description, claim: _isAnonymousUser },
      })
    );
  } catch {}
}

export function subscribeRequireAuth(cb: (detail: RequireAuthDetail) => void): () => void {
  const handler = (e: Event) => cb((e as CustomEvent<RequireAuthDetail>).detail || {});
  window.addEventListener(REQUIRE_AUTH_EVENT, handler);
  return () => window.removeEventListener(REQUIRE_AUTH_EVENT, handler);
}
