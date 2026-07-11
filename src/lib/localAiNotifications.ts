/**
 * Local (device) notifications for AI analysis background jobs.
 *
 * When an AI analysis completes while the user is NOT actively viewing the
 * corresponding AI Insights tab, we fire a local notification so they can
 * jump straight back in with one tap. This is intentionally independent of
 * the FCM push-notification pipeline — no server round-trip, no permission
 * prompts on top of what push-notifications already requested.
 */
import { Capacitor } from '@capacitor/core';

export type AssetType = 'stock' | 'crypto';

interface ActiveContext {
  assetType: AssetType | null;
  symbol: string | null;
  tab: string | null;
}

let active: ActiveContext = { assetType: null, symbol: null, tab: null };
const notifiedJobIds = new Set<string>();

export function setActiveAiContext(ctx: Partial<ActiveContext>) {
  active = { ...active, ...ctx };
}
export function clearActiveAiContext() {
  active = { assetType: null, symbol: null, tab: null };
}
export function isUserViewingAi(assetType: AssetType, symbol: string): boolean {
  return (
    active.assetType === assetType &&
    active.symbol === symbol &&
    (active.tab === 'ai' || active.tab === 'ai-insights')
  );
}

function buildNotificationCopy(assetType: AssetType, displaySymbol: string) {
  const title = 'AI Analysis Ready';
  const body =
    assetType === 'crypto'
      ? `Your AI analysis for ${displaySymbol} is ready. Tap to view the latest insights.`
      : `Your AI analysis for ${displaySymbol} has been generated. Tap to view the latest insights.`;
  return { title, body };
}

function deepLinkPath(assetType: AssetType, symbol: string) {
  const route = assetType === 'crypto' ? 'crypto' : 'stock';
  return `/${route}/${encodeURIComponent(symbol)}?tab=ai`;
}

export async function notifyAiReady(params: {
  jobId: string;
  assetType: AssetType;
  symbol: string;
  displaySymbol?: string;
}) {
  const { jobId, assetType, symbol, displaySymbol } = params;
  // Dedup — a single completed job must never notify twice.
  if (notifiedJobIds.has(jobId)) return;
  notifiedJobIds.add(jobId);
  // Bound memory
  if (notifiedJobIds.size > 200) {
    const first = notifiedJobIds.values().next().value;
    if (first) notifiedJobIds.delete(first);
  }

  // If the user is already looking at this exact AI tab, do nothing.
  if (isUserViewingAi(assetType, symbol)) return;

  const { title, body } = buildNotificationCopy(assetType, displaySymbol || symbol);
  const link = deepLinkPath(assetType, symbol);

  try {
    if (Capacitor.isNativePlatform()) {
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      const perm = await LocalNotifications.checkPermissions();
      if (perm.display !== 'granted') {
        const req = await LocalNotifications.requestPermissions();
        if (req.display !== 'granted') return;
      }
      await LocalNotifications.schedule({
        notifications: [
          {
            id: Math.floor(Math.random() * 2_000_000_000),
            title,
            body,
            extra: { deep_link: link, symbol, assetType },
          },
        ],
      });
      return;
    }
    // Web fallback
    if (typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'granted') {
        const n = new Notification(title, { body, data: { deep_link: link } });
        n.onclick = () => {
          window.focus();
          window.location.hash = '#' + link;
          n.close();
        };
      }
    }
  } catch (e) {
    console.warn('[ai-notif] failed to schedule', e);
  }
}

/**
 * Registers a tap handler that deep-links to the AI Insights tab.
 * Call once at app bootstrap.
 */
export async function initLocalAiNotifications() {
  try {
    if (!Capacitor.isNativePlatform()) return;
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    await LocalNotifications.removeAllListeners();
    LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
      const data = (action.notification as any)?.extra || {};
      const link: string | undefined = data.deep_link;
      if (link) {
        const path = link.startsWith('/') ? link : '/' + link;
        window.location.hash = '#' + path;
      }
    });
  } catch (e) {
    console.warn('[ai-notif] init failed', e);
  }
}
