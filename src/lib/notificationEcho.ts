/**
 * One event can reach an open app twice: from the screen that noticed it and as a push from
 * the server. Both carry the same key, and only the first one is shown.
 */
const KEEP_MS = 10 * 60_000;
const shown = new Map<string, number>();

export function firstTime(key: string | null | undefined, now = Date.now()): boolean {
  if (!key) return true;
  for (const [k, at] of shown) if (now - at > KEEP_MS) shown.delete(k);
  if (shown.has(key)) return false;
  shown.set(key, now);
  return true;
}
