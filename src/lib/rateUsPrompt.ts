import { toast } from 'sonner';
import { Capacitor } from '@capacitor/core';

const KEY = 'rateUs:v1';
const PLAY_URL = 'https://play.google.com/store/apps/details?id=com.algoinsight.app';
const WEB_URL = 'https://algoinsight.in';

type State = {
  rated?: boolean;
  dismissedCount?: number;
  lastShownAt?: number; // ms
  firstSeenAt?: number; // ms
};

function read(): State {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; }
}
function write(s: State) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {}
}

const DAY = 24 * 60 * 60 * 1000;

/**
 * Show a "Rate us" toast at most once every 2-3 days,
 * never again after the user taps Rate. Non-intrusive.
 * Call after a successful action (e.g., trade executed).
 */
export function maybePromptRateUs() {
  const s = read();
  if (s.rated) return;

  const now = Date.now();
  // First prompt: show right after the user's very first qualifying action (1st trade),
  // with a tiny delay so it doesn't fight the trade-success toast.
  if (!s.firstSeenAt) {
    write({ ...s, firstSeenAt: now, lastShownAt: now });
    setTimeout(() => showRateToast(), 2500);
    return;
  }

  // Subsequent prompts: 3 day gap, only if user hasn't already dismissed it.
  // Once dismissed even once, stop nagging — the user clearly isn't interested right now.
  if ((s.dismissedCount || 0) >= 1) return;
  if (s.lastShownAt && now - s.lastShownAt < 3 * DAY) return;

  write({ ...s, lastShownAt: now });
  showRateToast();
}

function showRateToast() {
  const openStore = () => {
    write({ ...read(), rated: true });
    const url = Capacitor.isNativePlatform() ? PLAY_URL : WEB_URL;
    try { window.open(url, '_blank'); } catch {}
  };

  toast('Enjoying Algo Insight?', {
    description: 'Tap a star to support us — it only takes a second.',
    duration: 8000,
    action: {
      label: '⭐ Rate',
      onClick: openStore,
    },
    onDismiss: () => {
      const cur = read();
      write({ ...cur, dismissedCount: (cur.dismissedCount || 0) + 1 });
    },
  });
}
