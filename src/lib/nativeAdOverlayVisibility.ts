/**
 * Global "is a modal open?" signal for native ad overlays.
 *
 * Native Ads are real Android Views attached to android.R.id.content, i.e.
 * ABOVE the Capacitor WebView. No CSS z-index can ever place a WebView-rendered
 * modal on top of them. The only correct fix is to hide the native overlay
 * while any modal/dialog/sheet/confirmation is open, and show it again after.
 *
 * The ad itself is NEVER destroyed or reloaded — only its Android view
 * visibility is toggled.
 */

type Listener = (hidden: boolean) => void;

const listeners = new Set<Listener>();
let hidden = false;
let manualCount = 0;
let observer: MutationObserver | null = null;
let scheduled = 0;

/** Any of these being present in the DOM means a blocking surface is open. */
const MODAL_SELECTOR = [
  '[role="dialog"][data-state="open"]',
  '[role="alertdialog"][data-state="open"]',
  '[data-radix-dialog-content]',
  '[data-vaul-drawer]',
  '[data-vaul-overlay]',
  '[data-native-ad-blocker]',
].join(',');

function detect(): boolean {
  if (manualCount > 0) return true;
  try {
    return !!document.querySelector(MODAL_SELECTOR);
  } catch {
    return false;
  }
}

function publish() {
  scheduled = 0;
  const next = detect();
  if (next === hidden) return;
  hidden = next;
  listeners.forEach((l) => {
    try {
      l(hidden);
    } catch {}
  });
}

function schedule() {
  if (scheduled) return;
  scheduled = window.setTimeout(publish, 0);
}

function ensureObserver() {
  if (observer || typeof MutationObserver === 'undefined') return;
  observer = new MutationObserver(schedule);
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-state', 'role', 'data-vaul-drawer', 'data-native-ad-blocker'],
  });
}

/** Subscribe to overlay-hidden changes. Returns an unsubscribe function. */
export function subscribeAdOverlayHidden(listener: Listener): () => void {
  ensureObserver();
  listeners.add(listener);
  listener(detect());
  return () => {
    listeners.delete(listener);
  };
}

export function isAdOverlayHidden(): boolean {
  return detect();
}

/**
 * Imperative escape hatch for surfaces that are not Radix/vaul based
 * (native purchase flows, auth handoff, full-screen ads).
 * Returns a release function.
 */
export function blockNativeAdOverlay(): () => void {
  manualCount++;
  schedule();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    manualCount = Math.max(0, manualCount - 1);
    schedule();
  };
}
