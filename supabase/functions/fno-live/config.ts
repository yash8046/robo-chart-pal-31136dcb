import { DEFAULT_POLICY, type Policy } from '../_shared/fno/model.ts';
import type { Store } from '../_shared/fno/pipeline.ts';
import type { LastTradeStore } from '../_shared/fno/lastTrades.ts';
import { source as approved } from '../_shared/fno/source.ts';
import { SOURCE_ID, withLastTradedPrices } from '../_shared/fno/stocksAdapter.ts';
import { adminClient } from '../_shared/edgeGuard.ts';
import { withinTime } from '../_shared/withinTime.ts';
import { snapshotStore } from './store.ts';
import { storelessStore } from './storelessStore.ts';

/** True when deployed to a Supabase without the fno_* snapshot/claim tables. */
export const STORELESS = Deno.env.get('FNO_STORELESS') === 'true';
export const store: Store = STORELESS ? storelessStore : snapshotStore;
// Accepts fractional seconds so pro cadence (0.4 s) can propagate from env.
const setting = (name: string, fallback: number, min: number, max: number) => {
  const raw = Deno.env.get(name); const value = raw === undefined ? fallback : Number(raw);
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
};
const mode = Deno.env.get('FNO_MODE');
// Server-side cadence. The IngestionService is single-flight per instrument, so
// one upstream the upstream fetch is shared across every concurrent client — the fan-out
// cost of a short refresh window is one HTTP call per `refreshSeconds`, not one
// per client. Defaults mirror ZeroStake's own cadence (super.zerostake.in polls
// the upstream once per ~1–2 s on hot symbols and serves the cached snapshot to every
// subscriber below it):
//   refreshSeconds = 5  → one the upstream call per 5 s per instrument (free-tier tick)
//   memorySeconds  = 2  → in-process cache for 2 s so burst refetches dedupe
// Raise these via Supabase env (FNO_REFRESH_SECONDS / FNO_MEMORY_SECONDS) if a
// provider complains; lower to 1 if the upstream can take it.
export const policy: Policy = {
  ...DEFAULT_POLICY, mode: mode === 'delayed' || mode === 'replay' ? mode : 'snapshot',
  // 0.4 s server tick = pro-tier cadence floor. Single-flight memory cache
  // keeps concurrent REST/WS requests sharing the same the upstream fetch.
  refreshSeconds: setting('FNO_REFRESH_SECONDS', 0.4, 0.1, 86400),
  memorySeconds: setting('FNO_MEMORY_SECONDS', 0.3, 0.1, 300),
  staleSeconds: setting('FNO_STALE_SECONDS', 900, 30, 86400), maxAgeSeconds: setting('FNO_MAX_AGE_SECONDS', 259200, 60, 604800),
  delaySeconds: setting('FNO_DELAY_SECONDS', 0, 0, 86400), retentionSeconds: setting('FNO_RETENTION_SECONDS', 0, 0, 604800),
};
/** Kept in the shared quote cache, because every server instance would otherwise ask for the same candles. */
const lastTrades: LastTradeStore = {
  async read(key) {
    const { data } = await withinTime(adminClient().from('stock_quotes_cache').select('payload').eq('cache_key', key).gt('expires_at', new Date().toISOString()).maybeSingle(), 1_500, { data: null });
    return (data?.payload as Record<string, number> | undefined) ?? null;
  },
  async write(key, prices) {
    await adminClient().from('stock_quotes_cache').upsert({ cache_key: key, payload: prices, expires_at: new Date(Date.now() + 6 * 86400_000).toISOString() }, { onConflict: 'cache_key' });
  },
};
export const source = approved.id === SOURCE_ID ? withLastTradedPrices(approved, lastTrades) : approved;
