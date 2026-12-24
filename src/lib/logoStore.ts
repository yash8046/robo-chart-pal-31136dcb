import { supabase } from '@/integrations/supabase/client';
import { STORED_LOGOS } from '@/data/storedLogos';

/**
 * Single logo asset version for the whole app (stocks + crypto).
 *
 * Bump this whenever a stored logo file is replaced. It is appended to every
 * Storage URL (so HTTP/WebView caches cannot serve old bytes) and stamped into
 * the persisted resolution maps (so old results, including failures, are dropped).
 */
export const LOGO_ASSET_VERSION = '20261223-known-logos';

const BUCKET = 'stock-logos';
const RETRY_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
const FALLBACK = '__fallback__:';
const SEED_KEY = 'logo-seed-attempts-v1';

const paths = new Map(STORED_LOGOS.split(' ').map(path => [path.replace(/^logos\//, '').replace(/\.[^.]+$/, ''), path]));

const versioned = (url: string) => `${url}?v=${encodeURIComponent(LOGO_ASSET_VERSION)}`;

/** URL of the stored logo for `AAPL` / `crypto/BTC`, or null when none is stored: never guess file names. */
export function storedLogoUrl(key: string): string | null {
  const path = paths.get(key);
  return path ? versioned(supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl) : null;
}

/** Marker for "every source failed"; it expires so a repaired logo is picked up later. */
export const fallbackMarker = () => `${FALLBACK}${Date.now()}`;
export const isFallback = (value?: string) => !!value?.startsWith(FALLBACK);
export const isFreshFallback = (value?: string) =>
  isFallback(value) && Date.now() - Number(value!.slice(FALLBACK.length)) < RETRY_AFTER_MS;

let attempts: Record<string, number> | null = null;
function seedAttempts() {
  if (!attempts) {
    try { attempts = JSON.parse(localStorage.getItem(SEED_KEY) || '{}') || {}; } catch { attempts = {}; }
  }
  return attempts!;
}
let pausedUntil = 0;

/**
 * Asks the server to find and store a missing logo; resolves to its URL or null.
 * One attempt per logo per week and device, and none for a minute after an error,
 * so a long list cannot run into the server's rate limit.
 */
export async function seedLogo(key: string, body: Record<string, unknown>): Promise<string | null> {
  const tried = seedAttempts();
  if (Date.now() < pausedUntil || Date.now() - (tried[key] ?? 0) < RETRY_AFTER_MS) return null;
  try {
    // Signed-in only; a guest attempt would be a certain 401.
    const { data: { session } } = await supabase.auth.getSession();
    if (!session || (session.expires_at ?? 0) * 1000 < Date.now() + 5000) return null;
    // Re-check: another instance may have started, or failed, while we waited.
    if (Date.now() < pausedUntil || Date.now() - (tried[key] ?? 0) < RETRY_AFTER_MS) return null;
    tried[key] = Date.now();
    const { data, error } = await supabase.functions.invoke('seed-logo', { body });
    if (error) {
      delete tried[key];
      pausedUntil = Date.now() + 60_000;
    }
    try { localStorage.setItem(SEED_KEY, JSON.stringify(tried)); } catch { /* storage full or blocked */ }
    return !error && data?.success && typeof data.url === 'string' ? versioned(data.url) : null;
  } catch {
    return null;
  }
}
