// Live LTP lookup for F&O practice fills. Market-order entries and square-offs
// should transact at the latest contract LTP captured by the fno-live ingestor,
// matching ZeroStake's live-fill behaviour. Falls back to the Black-Scholes
// model (priceLeg) when no fresh snapshot is on hand — never fabricates a price.
import { adminClient } from '../edgeGuard.ts';
import type { Contract, Snapshot } from '../fno/model.ts';
import type { LegSpec } from './strategy.ts';

/** Snapshots older than this are ignored: a stale LTP is worse than the model. */
const FRESH_WINDOW_MS = 90_000;

interface Row { payload: Snapshot | null; release_at: string | null }

async function latestSnapshot(symbol: string, kind: 'options' | 'futures'): Promise<Snapshot | null> {
  try {
    const admin = adminClient();
    const { data, error } = await admin
      .from('fno_latest_snapshots')
      .select('payload,release_at')
      .like('cache_key', `%:${symbol}:${kind}`)
      .order('release_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error || !data) return null;
    const row = data as Row;
    const releaseAt = row.release_at ? Date.parse(row.release_at) : NaN;
    if (!Number.isFinite(releaseAt) || Date.now() - releaseAt > FRESH_WINDOW_MS) return null;
    return row.payload ?? null;
  } catch (e) {
    console.warn('liveLtp snapshot lookup failed', symbol, kind, e instanceof Error ? e.message : e);
    return null;
  }
}

function pickContract(snapshot: Snapshot, leg: Pick<LegSpec, 'kind' | 'optionType' | 'strike'>, expiry: string): Contract | null {
  const wantKind = leg.kind === 'future' ? 'futures' : 'options';
  if (snapshot.kind !== wantKind) return null;
  for (const row of snapshot.contracts) {
    if (row.expiry !== expiry) continue;
    if (leg.kind === 'future') {
      if (row.kind === 'futures') return row;
    } else if (
      row.kind === 'options' &&
      row.optionType === leg.optionType &&
      row.strike !== null && leg.strike !== undefined &&
      Math.abs(row.strike - leg.strike) < 1e-6
    ) {
      return row;
    }
  }
  return null;
}

export interface LiveLtpLookup {
  (leg: Pick<LegSpec, 'kind' | 'optionType' | 'strike'>, expiry: string): number | null;
}

/** Pre-loads the freshest options + futures snapshots for `symbol` and returns a
 *  synchronous resolver used inside the fill path — one DB round-trip covers
 *  every leg of the order. Resolver returns null for legs the snapshot can't cover;
 *  callers fall back to the model price via priceLeg's override argument. */
export async function liveLtpLookupFor(symbol: string): Promise<LiveLtpLookup> {
  const [options, futures] = await Promise.all([
    latestSnapshot(symbol, 'options'),
    latestSnapshot(symbol, 'futures'),
  ]);
  return (leg, expiry) => {
    const snap = leg.kind === 'future' ? futures : options;
    if (!snap) return null;
    const row = pickContract(snap, leg, expiry);
    return row && typeof row.ltp === 'number' && row.ltp > 0 ? row.ltp : null;
  };
}
