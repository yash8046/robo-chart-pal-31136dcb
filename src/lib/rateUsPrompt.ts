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
  if (!s.firstSeenAt) {
    // First successful action ever — record but don't prompt yet,
    // give the user a moment before the first ask.
    write({ ...s, firstSeenAt: now });
    return;
  }

  // Wait at least ~1 day after the very first action before first prompt
  if (now - s.firstSeenAt < 1 * DAY) return;

  const gapDays = 2 + Math.floor(Math.random() * 2); // 2 or 3 days
  if (s.lastShownAt && now - s.lastShownAt < gapDays * DAY) return;

  // Stop nagging after a few dismissals
  if ((s.dismissedCount || 0) >= 5) return;

  write({ ...s, lastShownAt: now });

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
