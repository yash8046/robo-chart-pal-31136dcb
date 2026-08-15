/**
 * discoverCache — tiny persistent snapshot cache for the "Discover More" rails.
 *
 * Goal: the rail must feel instant. Live quotes arrive from the shared
 * liveMarketStore subscriptions, which can take a few seconds on a cold
 * network. Instead of showing "Updating…" placeholders every time, we replay
 * the last known snapshot immediately (stale-while-revalidate) and let the
 * live tick silently overwrite it as soon as it lands.
 *
 * Storage: one localStorage key, a flat map of assetKey -> { p, c, t }.
 * Writes are debounced/coalesced so rapid ticks never thrash storage.
 */

const STORAGE_KEY = 'ai_discover_quote_cache_v1';
// Cached snapshots older than this are ignored (price too far from reality).
const MAX_AGE_MS = 12 * 60 * 60 * 1000; // 12h
const MAX_ENTRIES = 240;
const FLUSH_MS = 4000;

export interface CachedQuote {
  price: number;
  changePct?: number;
  ts: number;
}

type RawEntry = { p: number; c?: number; t: number };
type RawMap = Record<string, RawEntry>;

let mem: RawMap | null = null;
let dirty = false;
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function load(): RawMap {
  if (mem) return mem;
  mem = {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') mem = parsed as RawMap;
    }
  } catch {
    mem = {};
  }
  return mem!;
}

function scheduleFlush() {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    if (!dirty || !mem) return;
    dirty = false;
    try {
      const entries = Object.entries(mem);
      // Keep the map bounded — drop the oldest snapshots first.
      if (entries.length > MAX_ENTRIES) {
        entries.sort((a, b) => b[1].t - a[1].t);
        mem = Object.fromEntries(entries.slice(0, MAX_ENTRIES));
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(mem));
    } catch {
      /* quota / private mode — cache is best-effort */
    }
  }, FLUSH_MS);
}

/** Read a cached snapshot, or null when missing/expired. */
export function readCachedQuote(key: string): CachedQuote | null {
  const map = load();
  const e = map[key.toUpperCase()];
  if (!e || !Number.isFinite(e.p)) return null;
  if (Date.now() - e.t > MAX_AGE_MS) return null;
  return { price: e.p, changePct: Number.isFinite(e.c as number) ? e.c : undefined, ts: e.t };
}

/** Persist a snapshot (coalesced write). */
export function writeCachedQuote(key: string, price: number, changePct?: number) {
  if (!Number.isFinite(price)) return;
  const map = load();
  map[key.toUpperCase()] = { p: price, c: Number.isFinite(changePct as number) ? changePct : undefined, t: Date.now() };
  dirty = true;
  scheduleFlush();
}

/** Bulk persist from a live-quote map. */
export function writeCachedQuotes(quotes: Record<string, { price?: number; changePct?: number } | undefined>) {
  for (const [k, q] of Object.entries(quotes)) {
    if (q?.price != null && Number.isFinite(q.price)) writeCachedQuote(k, q.price, q.changePct);
  }
}

/**
 * Merge live quotes over cached snapshots so the UI always has something
 * to render. Live values always win; cached values fill the gaps.
 */
export function mergeWithCache<T extends { price?: number; changePct?: number }>(
  keys: string[],
  live: Record<string, T | undefined>,
): Record<string, { price?: number; changePct?: number; cached: boolean }> {
  const out: Record<string, { price?: number; changePct?: number; cached: boolean }> = {};
  for (const key of keys) {
    const k = key.toUpperCase();
    const l = live[key] ?? live[k];
    if (l?.price != null && Number.isFinite(l.price)) {
      out[key] = { price: l.price, changePct: l.changePct, cached: false };
      continue;
    }
    const c = readCachedQuote(k);
    out[key] = c ? { price: c.price, changePct: c.changePct, cached: true } : { cached: false };
  }
  return out;
}
