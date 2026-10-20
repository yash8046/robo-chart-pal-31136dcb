/** Public detail snapshots can be reused only while their essential data is fresh. */
export function isFreshDetailSnapshot(ts: number, now = Date.now()): boolean {
  return now >= ts && now - ts < 60_000;
}