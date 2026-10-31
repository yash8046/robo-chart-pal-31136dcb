import type { FnoSnapshot } from './quotes.ts';

export type FnoLiveResult =
  | { status: 'available'; snapshot: FnoSnapshot }
  | { status: 'unavailable'; message: string; retryAfterSeconds: number };

/** Provider outages are an explicit data state, not a successful empty quote list. */
export async function resolveFnoLive(load: () => Promise<FnoSnapshot>): Promise<FnoLiveResult> {
  try { return { status: 'available', snapshot: await load() }; }
  catch { return { status: 'unavailable', message: 'Live contract data is temporarily unavailable from NSE.', retryAfterSeconds: 60 }; }
}