// Catalogue access policy; leaves historical pricing/ledger/clock untouched.
export interface ReplayCatalogEntry { id: string; trading_date: string; min_plan?: string }
export function accessibleReplayDates<T extends ReplayCatalogEntry>(entries: T[], advanced: boolean, freeDateCount: number): T[] {
  const eligible = entries.filter(e => advanced || e.min_plan !== 'pro');
  if (advanced) return eligible;
  const dates = [...new Set(eligible.map(e => e.trading_date))].sort().reverse().slice(0, Math.max(1, Math.floor(freeDateCount)));
  return eligible.filter(e => dates.includes(e.trading_date));
}