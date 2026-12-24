/**
 * Post-ad promo nudges.
 *
 * After an interstitial/rewarded ad closes, occasionally surface a minimal
 * toast suggesting an upgrade to Pro or a Play Store rating. Designed to be
 * non-annoying:
 *   - Only sometimes (~30% chance per close, capped to 1 per ~6h, max 2/day)
 *   - Never if user is already Pro (for upgrade) or already rated (for rate)
 *   - Dismissed permanently once user acts
 */
import { toast } from 'sonner';
import { Capacitor } from '@capacitor/core';
import { isAdFreeCached } from '@/lib/billingService';

const LS_LAST_SHOWN = 'algoinsight_post_ad_promo_last_shown';
const LS_DAY_COUNT = 'algoinsight_post_ad_promo_day_count';
const LS_RATED = 'algoinsight_user_rated_app';
const LS_UPGRADE_DISMISSED = 'algoinsight_upgrade_promo_dismissed_until';

const MIN_GAP_MS = 6 * 60 * 60 * 1000; // 6 hours between any two prompts
const PER_DAY_CAP = 2;
const SHOW_PROBABILITY = 0.3; // ~30% chance after an ad closes
const DELAY_AFTER_AD_MS = 1200;

const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.algo.insight';
const MARKET_URL = 'market://details?id=com.algo.insight';

function readNum(key: string): number {
  try { return Number(localStorage.getItem(key) || '0') || 0; } catch { return 0; }
}
function writeNum(key: string, v: number) {
  try { localStorage.setItem(key, String(v)); } catch {}
}
function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}
function getDayCount(): number {
  try {
    const raw = localStorage.getItem(LS_DAY_COUNT);
    if (!raw) return 0;
    const { day, count } = JSON.parse(raw);
    if (day !== todayKey()) return 0;
    return count || 0;
  } catch { return 0; }
}
function bumpDayCount() {
  try {
    localStorage.setItem(LS_DAY_COUNT, JSON.stringify({ day: todayKey(), count: getDayCount() + 1 }));
  } catch {}
}

export function markUserRated() {
  try { localStorage.setItem(LS_RATED, '1'); } catch {}
}
function hasRated(): boolean {
  try { return localStorage.getItem(LS_RATED) === '1'; } catch { return false; }
}
function isUpgradeDismissed(): boolean {
  const until = readNum(LS_UPGRADE_DISMISSED);
  return until > Date.now();
}
function dismissUpgradeFor(ms: number) {
  writeNum(LS_UPGRADE_DISMISSED, Date.now() + ms);
}

async function openPlayStore() {
  const url = Capacitor.isNativePlatform() ? MARKET_URL : PLAY_STORE_URL;
  try {
    const { Browser } = await import('@capacitor/browser');
    await Browser.open({ url });
  } catch {
    try { window.open(url, '_blank'); } catch {}
  }
}

function pickPromo(wasTrade: boolean): 'upgrade' | 'rate' | null {
  const upgradeAvailable = !isAdFreeCached() && !isUpgradeDismissed();
  // Rate prompt only after a buy/sell ad, never after generic ad closes.
  // iOS never shows this one: custom rating prompts are disallowed (5.6.1) and it opens the Play Store.
  const rateAvailable = wasTrade && !hasRated() && Capacitor.getPlatform() !== 'ios';
  if (upgradeAvailable && rateAvailable) return Math.random() < 0.5 ? 'upgrade' : 'rate';
  if (upgradeAvailable) return 'upgrade';
  if (rateAvailable) return 'rate';
  return null;
}

function showUpgradeToast() {
  toast('Enjoying Algo Insight?', {
    description: 'Go Pro — remove ads & unlock premium signals.',
    duration: 7000,
    action: {
      label: 'Upgrade',
      onClick: () => {
        try { window.location.hash = '#/credits'; } catch {}
      },
    },
    onDismiss: () => dismissUpgradeFor(3 * 24 * 60 * 60 * 1000), // snooze 3 days
  });
}

function showRateToast() {
  toast('Loving the app?', {
    description: 'A quick rating helps us a lot.',
    duration: 7000,
    action: {
      label: 'Rate',
      onClick: () => {
        markUserRated();
        openPlayStore();
      },
    },
  });
}

/** Called after a fullscreen ad is dismissed. Maybe shows a gentle nudge. */
export function maybeShowPostAdPromo(opts: { wasTrade?: boolean } = {}) {
  try {
    const wasTrade = !!opts.wasTrade;
    const last = readNum(LS_LAST_SHOWN);
    if (last > 0 && Date.now() - last < MIN_GAP_MS) return;
    if (getDayCount() >= PER_DAY_CAP) return;
    if (Math.random() > SHOW_PROBABILITY) return;

    const which = pickPromo(wasTrade);
    if (!which) return;

    setTimeout(() => {
      if (which === 'upgrade') showUpgradeToast();
      else showRateToast();
      writeNum(LS_LAST_SHOWN, Date.now());
      bumpDayCount();
    }, DELAY_AFTER_AD_MS);
  } catch {}
}
