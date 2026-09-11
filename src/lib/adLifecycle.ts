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
 *   • the app is in the foreground
 *   • we are not mid-navigation between two screens
 *   • first-run onboarding / guided tour is not active
 *
 * Interstitial contract: `beginFullscreenAd()` flips banners off immediately
 * (all mounted banners unmount and destroy their native views), and
 * `endFullscreenAd()` re-evaluates only after the current screen is known.
 */
import { Capacitor } from '@capacitor/core';
import { isOnboardingActive } from '@/services/adDecisionEngine';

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
  transitionUntil: 0,
};

let transitionTimer: number | undefined;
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
  if (!state.authResolved || !state.authenticated) return false;
  if (state.fullscreenAdDepth > 0) return false;
  if (!state.foreground) return false;
  if (Date.now() < state.transitionUntil) return false;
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
  state.authResolved = true;
  state.authenticated = authenticated;
  // Signing out / in is a transition: keep banners off briefly so a stale
  // instance can never survive into the destination screen.
  markRouteTransition();
  emit();
}

/** A full-screen ad (interstitial / rewarded / app-open) is about to show. */
export function beginFullscreenAd() {
  state.fullscreenAdDepth++;
  emit();
}

/** The full-screen ad has been completely dismissed. */
export function endFullscreenAd() {
  state.fullscreenAdDepth = Math.max(0, state.fullscreenAdDepth - 1);
  // Give the dismissal animation a beat before any banner is re-created.
  markRouteTransition(400);
  emit();
}

export function isFullscreenAdShowing() { return state.fullscreenAdDepth > 0; }

/** Disable banners while navigating; re-enabled once the destination settles. */
export function markRouteTransition(ms = 250) {
  state.transitionUntil = Math.max(state.transitionUntil, Date.now() + ms);
  emit();
  if (transitionTimer) window.clearTimeout(transitionTimer);
  transitionTimer = window.setTimeout(() => {
    transitionTimer = undefined;
    emit();
  }, ms + 20);
}

export function setAdForeground(fg: boolean) {
  state.foreground = fg;
  emit();
}

// ─── Ambient wiring ───────────────────────────────────────────────────────
if (typeof window !== 'undefined') {
  document.addEventListener('visibilitychange', () => setAdForeground(!document.hidden));
  window.addEventListener('hashchange', () => markRouteTransition());
  (window as any).__adLifecycle = { isBannerAllowed, getAdAppState };
}
