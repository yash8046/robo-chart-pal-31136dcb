/**
 * Centralized ad lifecycle (single authority for BANNER ads).
 *
 * Every banner placement in the app must ask this module whether it is allowed
 * to mount. No screen may load a banner on its own.
 *
 * A banner is allowed ONLY when ALL of these hold:
 *   • the app finished booting and the splash screen is completely gone
 *   • auth state has fully resolved and a real session exists
 *   • the current route is NOT an auth / onboarding / callback route
 *   • no interstitial / rewarded / app-open (full-screen) ad is showing
 *   • the app is in the foreground (a banner already on screen is kept while away)
 *   • first-run onboarding / guided tour is not active
 *
 * Interstitial contract: `beginFullscreenAd()` hides every native banner view
 * (ad stays loaded, slot keeps its height); `endFullscreenAd()` shows them again
 * in place — no destroy/re-request, so no 60px → 0 → 60px jump.
 */
import { Capacitor } from '@capacitor/core';
import { isOnboardingActive, subscribeOnboardingActive } from '@/services/adDecisionEngine';
import { isGuestMode } from '@/lib/guestMode';
import { blockNativeAdOverlay } from '@/lib/nativeAdOverlayVisibility';

export type AdAppState =
  | 'SPLASH'
  | 'AUTHENTICATION'
  | 'MAIN_APP'
  | 'INTERSTITIAL_SHOWING'
  | 'APP_BACKGROUND';

type Listener = (allowed: boolean) => void;

const listeners = new Set<Listener>();

const isNative = (() => {
  try { return Capacitor.isNativePlatform(); } catch { return false; }
})();

const state = {
  // On web there is no native splash gate; banners are native-only anyway.
  splashFinished: !isNative,
  authResolved: false,
  authenticated: false,
  fullscreenAdDepth: 0,
  foreground: true,
};

let lastAllowed = false;

/** Routes that must NEVER host a banner. */
const BLOCKED_ROUTE_RE =
  /\/(auth|login|signup|sign-in|sign-up|reset-password|forgot|otp|verify|callback|onboarding|welcome)/i;

function onBlockedRoute(): boolean {
  if (typeof window === 'undefined') return true;
  return BLOCKED_ROUTE_RE.test(window.location.hash || window.location.pathname || '');
}

export function isBannerAllowed(): boolean {
  if (!state.splashFinished) return false;
  // Guests get ads too; only signed-out non-guests (login/sign-up screens) are ad-free.
  if (!state.authResolved) return false;
  if (!state.authenticated && !isGuestMode()) return false;
  // Full-screen ads no longer unmount banners: the native banner view is
  // hidden (ad kept loaded) via blockNativeAdOverlay, so the reserved slot and
  // page layout stay stable and no new ad request is made afterwards.
  if (!state.foreground) return false;
  if (onBlockedRoute()) return false;
  try { if (isOnboardingActive()) return false; } catch {}
  return true;
}

export function getAdAppState(): AdAppState {
  if (state.fullscreenAdDepth > 0) return 'INTERSTITIAL_SHOWING';
  if (!state.foreground) return 'APP_BACKGROUND';
  if (!state.splashFinished) return 'SPLASH';
  if (!state.authResolved || !state.authenticated || onBlockedRoute()) return 'AUTHENTICATION';
  return 'MAIN_APP';
}

function emit() {
  // Leaving the app, or an ad covering it, is not a reason to destroy banners and request new ones on
  // return. Changes made meanwhile (sign-out, route) are applied by setAdForeground(true).
  if (!state.foreground) return;
  const next = isBannerAllowed();
  if (next === lastAllowed) return;
  lastAllowed = next;
  listeners.forEach((l) => {
    try { l(next); } catch {}
  });
}

export function subscribeBannerAllowed(l: Listener): () => void {
  listeners.add(l);
  l(isBannerAllowed());
  return () => { listeners.delete(l); };
}

// ─── State transitions ────────────────────────────────────────────────────

/** Called once the splash overlay is fully dismissed. */
export function setSplashFinished(done: boolean) {
  state.splashFinished = done;
  emit();
}

/** Called by the auth layer once the session state is known. */
export function setAdAuthState(authenticated: boolean) {
  // Idempotent: session restore reports the same state through several auth
  // paths; a repeat must not touch mounted banners. A real sign-out flips
  // `authenticated` → banners unmount synchronously via emit().
  if (state.authResolved && state.authenticated === authenticated) return;
  state.authResolved = true;
  state.authenticated = authenticated;
  emit();
}

/** A full-screen ad (interstitial / rewarded / app-open) is about to show. */
let releaseOverlayBlock: (() => void) | null = null;
export function beginFullscreenAd() {
  state.fullscreenAdDepth++;
  // Hide (not destroy) every native banner while the full-screen ad shows.
  if (!releaseOverlayBlock) releaseOverlayBlock = blockNativeAdOverlay();
  emit();
}

/** The full-screen ad has been completely dismissed. */
export function endFullscreenAd() {
  state.fullscreenAdDepth = Math.max(0, state.fullscreenAdDepth - 1);
  if (state.fullscreenAdDepth === 0 && releaseOverlayBlock) {
    // Same banner instances reappear in place and re-measure; no re-request.
    releaseOverlayBlock();
    releaseOverlayBlock = null;
  }
  emit();
}

/**
 * Navigation hook. Re-evaluates the gates (blocked route, onboarding)
 * synchronously so a banner leaving for /login is torn down immediately, but
 * never opens a timed "off" window — that destroyed and re-requested every
 * banner on each navigation/auth event. Repeat calls are free (emit dedupes).
 * `_ms` kept for call-site compatibility.
 */
export function markRouteTransition(_ms = 0) {
  emit();
}

export function setAdForeground(fg: boolean) {
  if (state.foreground === fg) return;
  state.foreground = fg;
  if (!fg) return;
  // Tell every slot, not only on a change: one mounted while away was told "no".
  lastAllowed = isBannerAllowed();
  listeners.forEach((l) => { try { l(lastAllowed); } catch {} });
}

// ─── Ambient wiring ───────────────────────────────────────────────────────
// Reopen eligible slots when a tour/wizard closes even without a route or
// auth event; otherwise subscribers can remain stuck at the old false gate.
subscribeOnboardingActive(emit);
if (typeof window !== 'undefined') {
  document.addEventListener('visibilitychange', () => setAdForeground(!document.hidden));
  window.addEventListener('hashchange', () => markRouteTransition());
  (window as any).__adLifecycle = { isBannerAllowed, getAdAppState };
}
