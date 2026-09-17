/**
 * Smart market-aware caching utilities
 */

// IST = UTC+5:30
function getISTHour(): number {
  const now = new Date();
  const utcH = now.getUTCHours();
  const utcM = now.getUTCMinutes();
  return utcH + 5 + (utcM + 30 >= 60 ? 1 : 0);
}

function getISTDay(): number {
  const now = new Date();
  // Shift to IST
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  return ist.getUTCDay(); // 0=Sun, 6=Sat
}

export function isIndianMarketOpen(): boolean {
  const hour = getISTHour();
  const day = getISTDay();
  // Mon-Fri, 9:15 AM to 3:30 PM IST
  if (day === 0 || day === 6) return false;
  if (hour < 9 || hour >= 16) return false;
  if (hour === 9) {
    const min = (new Date().getUTCMinutes() + 30) % 60;
    return min >= 15;
  }
  if (hour === 15) {
    const min = (new Date().getUTCMinutes() + 30) % 60;
    return min <= 30;
  }
  return true;
}

export function getSmartTTL(assetType: 'stock' | 'crypto'): number {
  if (assetType === 'crypto') {
    return 5 * 60 * 1000; // 5 minutes for crypto (was 2m)
  }
  if (isIndianMarketOpen()) {
    return 5 * 60 * 1000; // 5 minutes during market hours (was 3m)
  }
  // Market closed: cache longer
  return 45 * 60 * 1000; // 45 min (was 30m)
}

export function timeAgo(timestamp: number): string {
  const diff = Date.now() - timestamp;
  const seconds = Math.floor(diff / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

// Cooldown tracker — prevents spamming API calls
const cooldowns = new Map<string, number>();
const COOLDOWN_MS = 15_000; // 15 second cooldown between calls

export function isOnCooldown(key: string): boolean {
  const last = cooldowns.get(key);
  if (!last) return false;
  return Date.now() - last < COOLDOWN_MS;
}

export function setCooldown(key: string): void {
  cooldowns.set(key, Date.now());
}

export function getCooldownRemaining(key: string): number {
  const last = cooldowns.get(key);
  if (!last) return 0;
  return Math.max(0, COOLDOWN_MS - (Date.now() - last));
}

/* -------------------------------------------------------------------------
 * Bounded caches
 *
 * Long WebView sessions (the installed iOS/Android app is never reloaded) turn
 * an unbounded cache into a memory leak: every visited symbol/timeframe keeps
 * its full candle array alive, and every expired localStorage entry keeps
 * costing time on the synchronous storage the WebView uses. Both helpers cap
 * growth without removing any useful caching.
 * ---------------------------------------------------------------------- */

/** Drop expired entries, then the oldest, until `max` remain. */
export function capMapCache<K, V extends { ts?: number; expiry?: number }>(
  map: Map<K, V>,
  max: number,
): void {
  const now = Date.now();
  for (const [k, v] of map) {
    if (v.expiry !== undefined && v.expiry <= now) map.delete(k);
  }
  if (map.size <= max) return;
  // Map preserves insertion order, so the head is the least recently written.
  const overflow = map.size - max;
  let i = 0;
  for (const k of map.keys()) {
    if (i++ >= overflow) break;
    map.delete(k);
  }
}

/**
 * Remove expired entries under `prefix` and keep at most `max` of the rest
 * (oldest `expiry` evicted first). Cheap: runs only when a cache is written.
 */
export function pruneStoredCache(prefix: string, max: number): void {
  if (typeof window === 'undefined') return;
  try {
    const now = Date.now();
    const alive: { key: string; expiry: number }[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(prefix)) continue;
      let expiry = 0;
      try {
        const parsed = JSON.parse(localStorage.getItem(key) || 'null');
        expiry = Number(parsed?.expiry ?? parsed?.t ?? 0);
      } catch { expiry = 0; }
      if (!expiry || expiry <= now) {
        alive.push({ key, expiry: -1 }); // expired / unreadable → remove first
      } else {
        alive.push({ key, expiry });
      }
    }
    const expired = alive.filter((e) => e.expiry === -1);
    for (const e of expired) localStorage.removeItem(e.key);
    const remaining = alive.filter((e) => e.expiry > 0).sort((a, b) => a.expiry - b.expiry);
    for (let i = 0; i < remaining.length - max; i++) localStorage.removeItem(remaining[i].key);
  } catch {
    /* storage unavailable / quota — caching is best-effort */
  }
}
