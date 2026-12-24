import { Capacitor } from '@capacitor/core';
import { isAppleStore, requestAppleReview } from '@/lib/appleBillingService';

const KEY = 'rateUs:v1';

type State = {
  rated?: boolean;
  dismissedCount?: number;
  lastShownAt?: number;
  firstSeenAt?: number;
};

function read(): State {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; }
}
function write(s: State) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {}
}

const DAY = 24 * 60 * 60 * 1000;

function dispatch() {
  // Apple disallows custom rating prompts (5.6.1): iOS uses the system one.
  if (isAppleStore()) { void requestAppleReview(); return; }
  try {
    window.dispatchEvent(new CustomEvent('algoinsight:rate-us-show'));
  } catch {}
}

/**
 * Show the "Rate us" popup at most once every 3 days,
 * never again after the user taps Rate.
 * Call after a successful action (e.g., trade executed).
 */
export function maybePromptRateUs() {
  const s = read();
  if (s.rated) return;

  const now = Date.now();
  // First prompt: a moment after the user's first qualifying action.
  if (!s.firstSeenAt) {
    write({ ...s, firstSeenAt: now, lastShownAt: now });
    setTimeout(dispatch, 2500);
    return;
  }

  // Subsequent prompts: 3 day gap, only if never dismissed.
  if ((s.dismissedCount || 0) >= 1) return;
  if (s.lastShownAt && now - s.lastShownAt < 3 * DAY) return;

  write({ ...s, lastShownAt: now });
  dispatch();
}

// Keep Capacitor import to preserve native detection in popup if needed elsewhere.
export const _isNative = () => Capacitor.isNativePlatform();
