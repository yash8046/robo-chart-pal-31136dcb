import { boundedFetch, requireRights, type SourceAdapter } from './adapter.ts';
import { contractExpired, SourceError, validSnapshot, type ContractKind, type DataResult, type Instrument, type Policy, type Snapshot } from './model.ts';
export interface Stored { snapshot: Snapshot; fingerprint: string; releaseAt: number }
export interface State { restricted: boolean; nextAttemptAt: number; lastError: string | null }
export interface Store {
  latest(key: string): Promise<Stored | null>;
  history(key: string, cutoff: number, now: number): Promise<Stored | null>;
  state(key: string): Promise<State | null>;
  claim(key: string, owner: string): Promise<boolean>;
  finish(input: { key: string; owner: string; value: Stored | null; evidence: string; retentionSeconds: number; intervalSeconds: number; requests: number; durationMs: number; error: string | null; restricted: boolean }): Promise<boolean>;
}
export function releaseTime(snapshot: Snapshot, policy: Policy): number {
  const newest = Math.max(Date.parse(snapshot.exchangeAt), ...snapshot.contracts.map(row => Date.parse(row.exchangeAt)));
  return newest + (policy.mode === 'delayed' ? policy.delaySeconds * 1000 : 0);
}
export function viewSnapshot(value: Stored | null, policy: Policy, now: number, marketClosed: boolean, lastError?: string | null): DataResult {
  if (!value || value.releaseAt > now || (policy.mode === 'delayed' && releaseTime(value.snapshot, policy) > now)) return { status: 'unavailable', code: 'no_released_snapshot', message: 'No approved contract snapshot is available yet.', retryAfterSeconds: policy.refreshSeconds };
  const ageSeconds = Math.max(0, Math.floor((now - Date.parse(value.snapshot.exchangeAt)) / 1000));
  if (ageSeconds > policy.maxAgeSeconds) return { status: 'unavailable', code: 'expired_snapshot', message: 'The last contract snapshot is too old to display.', retryAfterSeconds: policy.refreshSeconds };
  const stale = ageSeconds > policy.staleSeconds;
  return { status: stale || !!lastError || value.snapshot.quality === 'partial' ? 'degraded' : 'available', snapshot: value.snapshot,
    freshness: { ageSeconds, stale, delayed: policy.mode === 'delayed', marketClosed }, retryAfterSeconds: policy.refreshSeconds,
    ...(lastError ? { message: 'Source update failed; showing the last validated snapshot.' } : {}) };
}
export class IngestionService {
  private pending = new Map<string, Promise<DataResult>>();
  private memory = new Map<string, { until: number; result: DataResult }>();
  readonly metrics = { memoryHits: 0, databaseReads: 0, upstreamRequests: 0, failures: 0, overlaps: 0 };
  constructor(private adapter: SourceAdapter, private store: Store, private policy: Policy, private clock: () => number = Date.now,
    private marketOpen: (now: number) => boolean = () => false, private test = false,
    private log: (data: Record<string, unknown>) => void = () => {}, private sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))) {}
  /** `expiry` picks the option month; without it the source sends the nearest one. */
  async read(instrument: Instrument, kind: ContractKind, replayAt?: number, expiry?: string): Promise<DataResult> {
    try { requireRights(this.adapter, this.policy, this.test); } catch (error) { return { status: 'unavailable', code: 'not_configured', message: error instanceof Error ? error.message : 'Source not configured.', retryAfterSeconds: this.policy.refreshSeconds }; }
    if (!instrument.enabled) return { status: 'unavailable', code: 'unsupported_instrument', message: 'This instrument is not available from the approved source.', retryAfterSeconds: this.policy.refreshSeconds };
    if ((replayAt !== undefined && (!this.adapter.rights.historical || replayAt > this.clock())) || (this.policy.mode === 'replay' && replayAt === undefined)) return { status: 'unavailable', code: 'replay_unavailable', message: 'Recorded snapshots are unavailable for that time.', retryAfterSeconds: this.policy.refreshSeconds };
    const month = kind === 'options' ? expiry : undefined;
    const key = `${this.adapter.id}:${instrument.symbol}:${kind}${month ? `:${month}` : ''}`;
    const viewKey = `${key}:${replayAt ?? 'latest'}`;
    const cached = this.memory.get(viewKey);
    if (cached && cached.until > this.clock()) {
      this.metrics.memoryHits++;
      if ('snapshot' in cached.result) return viewSnapshot({ snapshot: cached.result.snapshot, releaseAt: releaseTime(cached.result.snapshot, this.policy), fingerprint: '' }, this.policy, this.clock(), !this.marketOpen(this.clock()), cached.result.message);
      return cached.result;
    }
    const pending = this.pending.get(viewKey); if (pending) return pending;
    const work = this.load(key, instrument, kind, replayAt, month).then(result => {
      if (this.memory.size >= 100) this.memory.delete(this.memory.keys().next().value ?? '');
      this.memory.set(viewKey, { until: this.clock() + this.policy.memorySeconds * 1000, result }); return result;
    }).finally(() => this.pending.delete(viewKey));
    this.pending.set(viewKey, work); return work;
  }
  private async load(key: string, instrument: Instrument, kind: ContractKind, replayAt?: number, expiry?: string): Promise<DataResult> {
    const started = this.clock(); const closed = !this.marketOpen(started);
    this.metrics.databaseReads += 2;
    const [latest, state] = await Promise.all([this.store.latest(key), this.store.state(key)]);
    const selected = async (fallback: Stored | null) => {
      if (replayAt !== undefined || this.policy.mode === 'delayed' && (!fallback || fallback.releaseAt > this.clock())) {
        this.metrics.databaseReads++;
        const historical = await this.store.history(key, replayAt ?? this.clock() - this.policy.delaySeconds * 1000, this.clock());
        if (historical && replayAt !== undefined && releaseTime(historical.snapshot, { ...this.policy, mode: 'snapshot' }) > replayAt) return null;
        return historical;
      }
      return fallback;
    };
    if (replayAt !== undefined || closed || state?.restricted || (state && state.nextAttemptAt > started) || (latest && started - Date.parse(latest.snapshot.ingestedAt) < this.policy.refreshSeconds * 1000)) {
      return viewSnapshot(await selected(latest), this.policy, started, closed, state?.lastError);
    }
    const owner = crypto.randomUUID();
    if (!await this.store.claim(key, owner)) { this.metrics.overlaps++; return viewSnapshot(await selected(latest), this.policy, started, closed, 'Another update is in progress.'); }
    let requests = 0; let value: Stored | null = null; let error: string | null = null; let restricted = false;
    try {
      const snapshot = await boundedFetch(() => this.adapter.fetch(instrument, kind, new Date(this.clock()).toISOString(), expiry), this.sleep, () => { requests++; this.metrics.upstreamRequests++; });
      // Provider identity and timestamp checks apply even to replacement adapters.
      if (!validSnapshot(snapshot, this.adapter.id, instrument.symbol, kind)) throw new SourceError('schema_changed', 'Invalid normalized source snapshot.');
      if (releaseTime(snapshot, { ...this.policy, mode: 'snapshot' }) > this.clock() + 60000) throw new SourceError('schema_changed', 'Future exchange timestamp.');
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify({ ...snapshot, ingestedAt: '', underlying: { ...snapshot.underlying, lastSuccessfulUpdate: '' }, contracts: snapshot.contracts.map(row => ({ ...row, ingestedAt: '' })) })));
      value = { snapshot, fingerprint: Array.from(new Uint8Array(digest)).map(byte => byte.toString(16).padStart(2,'0')).join(''), releaseAt: releaseTime(snapshot, this.policy) };
    } catch (failure) {
      this.metrics.failures++; error = failure instanceof SourceError ? failure.code : 'unavailable';
      restricted = error === 'restricted' || error === 'rate_limited';
    }
    const intervalSeconds = Math.max(this.policy.refreshSeconds, this.adapter.rights.minIntervalSeconds, error ? 300 : 0);
    const committed = await this.store.finish({ key, owner, value, evidence: this.adapter.rights.evidence, retentionSeconds: this.policy.retentionSeconds,
      intervalSeconds, requests, durationMs: this.clock() - started, error, restricted });
    if (!committed) throw new Error('Ingestion lease expired before commit.');
    this.log({ key, upstream_requests: requests, duration_ms: this.clock() - started, outcome: error ?? 'validated', contract_count: value?.snapshot.contracts.length ?? 0 });
    const newest = value && (!latest || Date.parse(value.snapshot.exchangeAt) >= Date.parse(latest.snapshot.exchangeAt)) ? value : latest;
    return viewSnapshot(await selected(newest), this.policy, this.clock(), closed, error);
  }
}
export function filterContracts(snapshot: Snapshot, expiry: string | undefined, now: number, replay = false) {
  if (expiry && !replay && contractExpired(expiry, now)) return { code: 'expired_contract', contracts: [] };
  const contracts = snapshot.contracts.filter(row => (replay || !contractExpired(row.expiry, now)) && (!expiry || row.expiry === expiry));
  return { code: contracts.length ? null : 'missing_expiry', contracts };
}