/**
 * Notification deep-link helpers shared by push taps and the in-app
 * notification inbox, so both open the same screen for the same alert.
 */

/** Turn any stored link form ("/#/stocks/X", full URL, "stock/X") into an in-app route. */
export function normalizeDeepLink(link: string): string {
  let path = String(link || '').trim();
  if (!path) return '/';
  if (/^https?:\/\//i.test(path)) {
    try {
      const u = new URL(path);
      path = (u.hash ? u.hash.replace(/^#/, '') : u.pathname + u.search) || '/';
    } catch { /* ignore */ }
  }
  path = path.replace(/^\/?#\/?/, '/');
  if (path.startsWith('#')) path = path.slice(1);
  if (!path.startsWith('/')) path = '/' + path;
  path = path.replace(/^\/stocks\//i, '/stock/');
  return path;
}

/**
 * Pick the link a notification should open. Older senders stored it as
 * `url`, newer ones as `deep_link` — accept both. Returns null when the
 * notification has nowhere specific to go (home).
 */
export function notificationLink(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  const raw = [d.url, d.deep_link, d.deepLink].find((v) => typeof v === 'string' && v.trim());
  if (typeof raw !== 'string') return null;
  const path = normalizeDeepLink(raw);
  if (path === '/' || path === '') return null;
  return path;
}
