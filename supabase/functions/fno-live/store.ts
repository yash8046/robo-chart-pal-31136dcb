import { adminClient } from '../_shared/edgeGuard.ts';
import type { State, Store, Stored } from '../_shared/fno/pipeline.ts';
import type { Snapshot, Instrument } from '../_shared/fno/model.ts';
const db = () => adminClient();
function stored(row: Record<string, unknown> | null): Stored | null {
  if (!row) return null;
  return { snapshot: row.payload as Snapshot, fingerprint: String(row.fingerprint), releaseAt: Date.parse(String(row.release_at)) };
}
export const snapshotStore: Store = {
  async latest(key) {
    const { data, error } = await db().from('fno_latest_snapshots').select('payload,fingerprint,release_at').eq('cache_key', key).maybeSingle();
    if (error) throw new Error('Snapshot storage unavailable.'); return stored(data);
  },
  async history(key, cutoff, now) {
    const { data, error } = await db().from('fno_snapshot_history').select('payload,fingerprint,release_at').eq('cache_key', key)
      .lte('exchange_at', new Date(cutoff).toISOString()).lte('release_at', new Date(now).toISOString()).gt('expires_at', new Date(now).toISOString())
      .order('exchange_at', { ascending: false }).limit(1).maybeSingle();
    if (error) throw new Error('Recorded snapshot storage unavailable.'); return stored(data);
  },
  async state(key): Promise<State | null> {
    const { data, error } = await db().from('fno_ingestion_state').select('restricted,next_attempt_at,last_error').eq('cache_key', key).maybeSingle();
    if (error) throw new Error('Ingestion status unavailable.');
    return data ? { restricted: data.restricted, nextAttemptAt: Date.parse(data.next_attempt_at), lastError: data.last_error } : null;
  },
  async claim(key, owner) {
    const { data, error } = await db().rpc('fno_claim_ingestion', { p_key: key, p_owner: owner, p_lease_seconds: 45 });
    if (error) throw new Error('Ingestion lease unavailable.'); return data === true;
  },
  async finish(input) {
    const { data, error } = await db().rpc('fno_finish_ingestion', {
      p_key: input.key, p_owner: input.owner, p_snapshot: input.value?.snapshot ?? null,
      p_fingerprint: input.value?.fingerprint ?? '', p_evidence: input.evidence,
      p_release_at: new Date(input.value?.releaseAt ?? Date.now()).toISOString(), p_retention_seconds: input.retentionSeconds,
      p_interval_seconds: input.intervalSeconds, p_requests: input.requests, p_duration: input.durationMs,
      p_error: input.error, p_restricted: input.restricted,
    });
    if (error) throw new Error('Snapshot commit failed.'); return data === true;
  },
};
let catalogue: { until: number; source: string; items: Instrument[] } | null = null;
export async function readInstruments(source: string): Promise<Instrument[]> {
  if (source === 'unconfigured') return [];
  if (catalogue?.source === source && catalogue.until > Date.now()) return catalogue.items;
  const { data, error } = await db().from('fno_instruments').select('symbol,name,category,enabled').eq('source', source).eq('enabled', true).order('symbol').limit(500);
  if (error) throw new Error('Contract discovery unavailable.');
  const items = (data ?? []).filter(row => row.category === 'index' || row.category === 'equity') as Instrument[];
  catalogue = { source, until: Date.now() + 300000, items }; return items;
}
/** Backend-only discovery replacement; only invoked by a provider integration after permission validation. */
export async function persistDiscovery(source: string, instruments: Instrument[]) {
  if (source === 'unconfigured' || !instruments.length || instruments.some(row => !/^[A-Z][A-Z0-9&-]{0,19}$/.test(row.symbol))) throw new Error('Invalid authoritative discovery.');
  const { error } = await db().from('fno_instruments').upsert(instruments.map(row => ({ ...row, source, discovered_at: new Date().toISOString() })), { onConflict: 'source,symbol' });
  if (error) throw new Error('Contract discovery storage failed.');
  catalogue = null;
}