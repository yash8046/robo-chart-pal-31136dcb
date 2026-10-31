import type { Instrument, Policy, Snapshot } from '../../supabase/functions/_shared/fno/model';
import { DEFAULT_POLICY } from '../../supabase/functions/_shared/fno/model';
import { normalizeNse } from '../../supabase/functions/_shared/fno/normalize';
import type { SourceAdapter } from '../../supabase/functions/_shared/fno/adapter';
import type { State, Store, Stored } from '../../supabase/functions/_shared/fno/pipeline';
export const NOW = Date.parse('2026-10-30T10:00:00Z');
export const instrument: Instrument = { symbol: 'NIFTY', name: 'NIFTY test fixture', category: 'index', enabled: true };
export const payload = { marketStatus: 'open', records: { timestamp: '30-Oct-2026 15:30:00', underlyingValue: 25000, data: [
  { expiryDate: '03-Nov-2026', strikePrice: 25000, CE: { identifier: 'synthetic-CE', lastPrice: 11.98, change: -2, pChange: -14, changeinOpenInterest: -25, openInterest: 100, totalTradedVolume: 200, marketLot: 65, impliedVolatility: 10 }, PE: { identifier: 'synthetic-PE', lastPrice: 20 } },
] } };
export const snapshot = (time = NOW): Snapshot => normalizeNse(payload, instrument, 'options', 'synthetic-test', new Date(time).toISOString());
export const policy: Policy = { ...DEFAULT_POLICY, staleSeconds: 60, maxAgeSeconds: 10000 };
export function adapter(fetcher = async () => snapshot()): SourceAdapter {
  return { id: 'synthetic-test', testOnly: true, rights: { evidence: 'synthetic unit tests only', automatedAccess: true, display: true, storage: true, delayed: true, historical: true, minIntervalSeconds: 300 }, async discover() { return [instrument]; }, fetch: fetcher };
}
export class TestStore implements Store {
  value: Stored | null = null; retained: Stored[] = []; status: State | null = null;
  owner: string | null = null; writes = 0; claims = 0; requests = 0; commits = 0;
  async latest() { return this.value; }
  async history(_key: string, cutoff: number, now: number) { return [...this.retained].filter(row => Date.parse(row.snapshot.exchangeAt) <= cutoff && row.releaseAt <= now).sort((a,b) => Date.parse(b.snapshot.exchangeAt) - Date.parse(a.snapshot.exchangeAt))[0] ?? null; }
  async state() { return this.status; }
  async claim(_key: string, owner: string) { this.claims++; if (this.owner || this.status?.restricted) return false; this.owner = owner; return true; }
  async finish(input: Parameters<Store['finish']>[0]) {
    if (this.owner !== input.owner) return false;
    this.commits++; this.requests += input.requests;
    if (input.value && this.value?.fingerprint !== input.value.fingerprint) { this.value = input.value; this.writes++; if (input.retentionSeconds) this.retained.push(input.value); }
    this.status = { restricted: input.restricted, lastError: input.error, nextAttemptAt: NOW + input.intervalSeconds * 1000 };
    this.owner = null; return true;
  }
}
