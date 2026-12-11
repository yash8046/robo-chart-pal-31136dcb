import { DEFAULT_POLICY, type Policy } from '../_shared/fno/model.ts';
import { disabledSource, type SourceAdapter } from '../_shared/fno/adapter.ts';
import { createStocksAdapter } from '../_shared/fno/stocksAdapter.ts';
import { createProxyAdapter, proxyRights } from '../_shared/fno/proxyAdapter.ts';
import type { Store } from '../_shared/fno/pipeline.ts';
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
// Priority: licensed proxy (FNO_PROXY_URL + rights) > the upstream JSON API > disabled.
// the upstream is the default source — same undocumented public JSON endpoints the upstream.in web client
// uses. Set UPSTREAM_DISABLED=true to force it off (operational kill); the AGENTS.md exception
// documents this as unlicensed public access.
function resolveSource(): SourceAdapter {
  const proxyUrl = Deno.env.get('FNO_PROXY_URL');
  if (proxyUrl) {
    const rights = proxyRights();
    if (rights) return createProxyAdapter(proxyUrl, rights);
  }
  if (Deno.env.get('UPSTREAM_DISABLED') === 'true') return disabledSource;
  return createStocksAdapter();
}
export const source = resolveSource();