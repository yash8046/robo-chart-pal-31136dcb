import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { toast } from 'sonner';

export const PLAY_STORE_URL =
  'https://play.google.com/store/apps/details?id=com.algo.insight';
export const APP_STORE_URL =
  'https://apps.apple.com/us/app/algoinsight-ai-stock-crypto/id6808922826';
export const WEB_BASE = 'https://algoinsight.in';
export const APP_SCHEME = 'com.algo.insight';

/** Pick the right store URL for the current platform. iOS native routes
 *  to App Store, Android native + web to Play Store. Called from the
 *  share-redirect "Get the app" button and anywhere else that needs
 *  the platform-correct install link — Apple's Guideline 2.3.10 flags
 *  any Google Play reference in the iOS binary. */
export function storeUrlForCurrentPlatform(): string {
  try {
    if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios') return APP_STORE_URL;
  } catch { /* SSR / no Capacitor */ }
  return PLAY_STORE_URL;
}

export type ShareKind = 'stock' | 'crypto';

/**
 * Public, shareable URL.
 *
 * Points at the `share-preview` edge function so that social-media crawlers
 * (WhatsApp, Telegram, FB, Slack, Twitter, etc.) get per-asset Open Graph
 * tags (title, description, price, image) rendered server-side. Real humans
 * are 302-redirected by the function straight into the app at
 * `https://algoinsight.in/#/r/{kind}/{id}`.
 *
 * This is required because:
 *   - HashRouter URLs (`/#/r/...`) hide everything after `#` from crawlers
 *   - SPAs can't expose per-route OG tags via JS (crawlers don't run JS)
 */
const SHARE_PREVIEW_FN =
  'https://wfqgedgfwyfnqporblww.supabase.co/functions/v1/share-preview';

export function buildShareUrl(kind: ShareKind, id: string): string {
  return `${SHARE_PREVIEW_FN}?kind=${kind}&id=${encodeURIComponent(id)}`;
}


/** Deep link that opens the installed app directly. */
export function buildAppLink(kind: ShareKind, id: string): string {
  return `${APP_SCHEME}://${kind}/${encodeURIComponent(id)}`;
}

interface ShareArgs {
  kind: ShareKind;
  /** Symbol/pair, e.g. RELIANCE.NS or BTCUSDT */
  id: string;
  /** Human-readable name, e.g. "Reliance Industries" */
  name: string;
  /** Optional current price text */
  priceText?: string;
}

/**
 * Share an asset via the native Share sheet on Capacitor, or the Web Share API,
 * falling back to clipboard copy.
 */
export function shareAsset({ kind, id, name, priceText }: ShareArgs): void {
  // Precompute share content synchronously so the native bridge call fires
  // on the SAME microtask as the user tap. Awaiting any work here (network,
  // dynamic imports, expensive string ops) blocks the native share sheet
  // from opening for hundreds of ms on low-RAM Android devices.
  const url = buildShareUrl(kind, id);
  const title = `${name} on Algo Insight`;
  const text = priceText
    ? `Check out ${name} (${priceText}) on Algo Insight`
    : `Check out ${name} on Algo Insight`;

  if (Capacitor.isNativePlatform()) {
    // Fire-and-forget: do NOT await. The native bridge dispatches the
    // intent on the next tick; awaiting just blocks our handler for the
    // duration of the user picking a target app.
    Share.share({ title, text, url, dialogTitle: 'Share' }).catch((e: any) => {
      const msg = String(e?.message || e).toLowerCase();
      if (msg.includes('cancel')) return;
      console.warn('[shareAsset] native share failed', e);
    });
    return;
  }

  if (typeof navigator !== 'undefined' && (navigator as any).share) {
    (navigator as any).share({ title, text, url }).catch((e: any) => {
      if (e?.name === 'AbortError') return;
      // Web Share API rejected — fall back to clipboard below.
      navigator.clipboard.writeText(url)
        .then(() => toast.success('Link copied to clipboard'))
        .catch(() => toast.error('Could not share link'));
    });
    return;
  }

  navigator.clipboard.writeText(url)
    .then(() => toast.success('Link copied to clipboard'))
    .catch(() => toast.error('Could not share link'));
}
