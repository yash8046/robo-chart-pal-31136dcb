import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';

export const PLAY_STORE_URL =
  'https://play.google.com/store/apps/details?id=com.algo.insight';
export const WEB_BASE = 'https://algoinsight.in';
export const APP_SCHEME = 'com.algo.insight';

export type ShareKind = 'stock' | 'crypto';

/** Public, shareable web URL that handles app-or-web redirect. */
export function buildShareUrl(kind: ShareKind, id: string): string {
  // HashRouter — keep the redirect route on the hash side.
  return `${WEB_BASE}/#/r/${kind}/${encodeURIComponent(id)}`;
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
export async function shareAsset({ kind, id, name, priceText }: ShareArgs): Promise<void> {
  const url = buildShareUrl(kind, id);
  const title = `${name} on Algo Insight`;
  const text = priceText
    ? `Check out ${name} (${priceText}) on Algo Insight`
    : `Check out ${name} on Algo Insight`;

  if (Capacitor.isNativePlatform()) {
    try {
      await Share.share({ title, text, url, dialogTitle: 'Share' });
      return;
    } catch (e: any) {
      // user cancel returns rejected on iOS — ignore
      if (String(e?.message || e).toLowerCase().includes('cancel')) return;
      console.warn('[shareAsset] native share failed', e);
    }
  }

  if (typeof navigator !== 'undefined' && (navigator as any).share) {
    try {
      await (navigator as any).share({ title, text, url });
      return;
    } catch (e: any) {
      if (e?.name === 'AbortError') return;
      // fall through to clipboard
    }
  }

  try {
    await navigator.clipboard.writeText(url);
    const { toast } = await import('sonner');
    toast.success('Link copied to clipboard');
  } catch {
    const { toast } = await import('sonner');
    toast.error('Could not share link');
  }
}
