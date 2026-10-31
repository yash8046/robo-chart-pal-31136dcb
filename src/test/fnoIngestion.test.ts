import { describe, it, expect, vi } from 'vitest';
import { IngestionService, filterContracts, releaseTime, viewSnapshot } from '../../supabase/functions/_shared/fno/pipeline';
import { normalizeNse, numberOrNull } from '../../supabase/functions/_shared/fno/normalize';
import { boundedFetch, classifyResponse, requireRights } from '../../supabase/functions/_shared/fno/adapter';
import { exchangeTime, isoExpiry, parseRequest, SourceError } from '../../supabase/functions/_shared/fno/model';
import { adapter, instrument, NOW, payload, policy, snapshot, TestStore } from './fnoIngestion.fixture';

describe('normalized F&O data', () => {
  it('preserves negative price and OI changes separately from premiums', () => {
    const result = snapshot(); expect(result.contracts[0]).toMatchObject({ ltp: 11.98, change: -2, changePercent: -14, oiChange: -25, lotSize: 65 });
    expect(result.underlying.lastPrice).toBe(25000); expect(result.exchangeAt).toBe('2026-10-30T10:00:00.000Z');
  });
  it('keeps missing fields null and legitimate zero quotes', () => {
    expect(snapshot().contracts[1]).toMatchObject({ oi: null, iv: null, bid: null, previousClose: null });
    expect(numberOrNull(false)).toBeNull(); expect(numberOrNull('')).toBeNull(); expect(numberOrNull(0)).toBe(0);
  });
  it('does not invent contract identifiers or treat missing LTP as zero', () => {
    const result = normalizeNse({ records: { timestamp: payload.records.timestamp, data: [{ strikePrice: 25000, expiryDate: '03-Nov-2026', CE: { lastPrice: 5 }, PE: { identifier: 'synthetic-no-price' } }] } }, instrument, 'options', 'synthetic-test', new Date(NOW).toISOString());
    expect(result.rejectedRows).toBe(1); expect(result.contracts[0].ltp).toBeNull(); expect(result.quality).toBe('partial');
  });
  it('validates schema changes, timestamps and duplicate identifiers', () => {
    expect(() => normalizeNse({}, instrument, 'options', 'test', new Date(NOW).toISOString())).toThrow();
    expect(() => normalizeNse({ records: { ...payload.records, data: [...payload.records.data, ...payload.records.data] } }, instrument, 'options', 'test', new Date(NOW).toISOString())).toThrow('Duplicate');
    expect(exchangeTime('30-Oct-2026 15:30:00')).toBe('2026-10-30T10:00:00.000Z'); expect(exchangeTime('2026-10-30')).toBeNull();
  });
  it('parses futures without substituting index price', () => {
    const result = normalizeNse({ timestamp: payload.records.timestamp, underlyingValue: 25000, stocks: [{ metadata: { identifier: 'synthetic-fut', instrumentType: 'FUTIDX', expiryDate: '24-Nov-2026', lastPrice: 25234, change: -10 }, marketDeptOrderBook: { tradeInfo: { openInterest: 1234, marketLot: 65 } } }] }, instrument, 'futures', 'synthetic-test', new Date(NOW).toISOString());
    expect(result.contracts[0]).toMatchObject({ ltp: 25234, change: -10, oi: 1234, strike: null, optionType: null });
  });
  it('discovers new strikes, expiries and lot sizes from payloads', () => {
    const result = normalizeNse({ records: { timestamp: payload.records.timestamp, data: [{ strikePrice: 25100, expiryDate: '10-Nov-2026', CE: { identifier: 'new-contract', marketLot: 75, lastPrice: 0 } }] } }, instrument, 'options', 'synthetic-test', new Date(NOW).toISOString());
    expect(result.contracts[0]).toMatchObject({ strike: 25100, expiry: '2026-11-10', lotSize: 75, ltp: 0 });
  });
  it('rejects impossible expiries and arbitrary API symbols or pages', () => {
    expect(isoExpiry('2026-02-30')).toBeNull(); expect(isoExpiry('03-Nov-2026')).toBe('2026-11-03');
    expect(() => parseRequest({ underlying: 'https://evil.test', kind: 'options' })).toThrow();
    expect(() => parseRequest({ underlying: 'NIFTY', expiry: '2026-02-30' })).toThrow();
    expect(() => parseRequest({ underlying: 'NIFTY', limit: 201 })).toThrow();
    expect(parseRequest({ underlying: 'HDFCBANK', kind: 'options' })).toMatchObject({ operation: 'option-chain', limit: 100 });
    expect(() => parseRequest({ operation: 'replay', underlying: 'NIFTY' })).toThrow();
  });
  it('distinguishes expiry day, expired and missing contracts', () => {
    expect(filterContracts(snapshot(), '2026-11-03', Date.parse('2026-11-03T08:00:00Z')).contracts).toHaveLength(2);
    expect(filterContracts(snapshot(), '2026-11-03', Date.parse('2026-11-04T08:00:00Z')).code).toBe('expired_contract');
    expect(filterContracts(snapshot(), '2026-11-10', NOW).code).toBe('missing_expiry');
  });
});
describe('shared snapshot ingestion and cost controls', () => {
  it('deduplicates simultaneous callers and serves memory hits with no extra reads or requests', async () => {
    const store = new TestStore(); const fetcher = vi.fn(async () => snapshot());
    const service = new IngestionService(adapter(fetcher), store, policy, () => NOW, () => true, true);
    const results = await Promise.all(Array.from({ length: 20 }, () => service.read(instrument, 'options')));
    expect(results.every(result => result.status === 'available')).toBe(true); expect(fetcher).toHaveBeenCalledTimes(1); expect(store.writes).toBe(1);
    const reads = service.metrics.databaseReads; await service.read(instrument, 'options'); expect(service.metrics.databaseReads).toBe(reads); expect(service.metrics.memoryHits).toBe(1);
  });
  it('prevents overlapping ingestion across independent service instances', async () => {
    const store = new TestStore(); let resolve: ((value: ReturnType<typeof snapshot>) => void) | undefined;
    const fetcher = vi.fn(() => new Promise<ReturnType<typeof snapshot>>(done => { resolve = done; }));
    const a = new IngestionService(adapter(fetcher), store, policy, () => NOW, () => true, true);
    const b = new IngestionService(adapter(fetcher), store, policy, () => NOW, () => true, true);
    const first = a.read(instrument, 'options'); await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    const second = await b.read(instrument, 'options'); expect(second.status).toBe('unavailable'); resolve?.(snapshot()); await first;
    expect(store.writes).toBe(1); expect(b.metrics.overlaps).toBe(1);
  });
  it('uses persistent cache across cold services without another upstream request', async () => {
    const store = new TestStore(); const fetcher = vi.fn(async () => snapshot());
    await new IngestionService(adapter(fetcher), store, policy, () => NOW, () => true, true).read(instrument, 'options');
    await new IngestionService(adapter(fetcher), store, policy, () => NOW + 40000, () => true, true).read(instrument, 'options');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('does not write duplicate snapshots when only ingestion time changes', async () => {
    const store = new TestStore(); let time = NOW;
    const service = () => new IngestionService(adapter(async () => snapshot(time)), store, policy, () => time, () => true, true);
    await service().read(instrument, 'options'); time += 300001; await service().read(instrument, 'options'); expect(store.writes).toBe(1);
  });
  it('enforces a genuine delay on the entire snapshot including newer contract fields', () => {
    const delayed = { ...policy, mode: 'delayed' as const, delaySeconds: 900, retentionSeconds: 3600 };
    const data = snapshot(); data.contracts[1].exchangeAt = new Date(NOW + 1000).toISOString();
    const releaseAt = releaseTime(data, delayed); expect(releaseAt).toBe(NOW + 901000);
    expect(viewSnapshot({ snapshot: data, fingerprint: 'x', releaseAt }, delayed, NOW + 900000, false).status).toBe('unavailable');
    expect(viewSnapshot({ snapshot: data, fingerprint: 'x', releaseAt }, delayed, NOW + 901000, false).status).toBe('degraded');
  });
  it('serves only released retained snapshots in delayed mode', async () => {
    const store = new TestStore(); const old = snapshot(); const newest = snapshot(NOW + 600000); newest.exchangeAt = new Date(NOW + 600000).toISOString(); newest.contracts = newest.contracts.map(row => ({ ...row, exchangeAt: newest.exchangeAt }));
    store.retained = [{ snapshot: old, fingerprint: 'old', releaseAt: NOW + 900000 }]; store.value = { snapshot: newest, fingerprint: 'new', releaseAt: NOW + 1500000 };
    const service = new IngestionService(adapter(), store, { ...policy, mode: 'delayed', delaySeconds: 900, retentionSeconds: 3600 }, () => NOW + 1000000, () => false, true);
    const result = await service.read(instrument, 'options'); expect('snapshot' in result && result.snapshot.exchangeAt).toBe(old.exchangeAt);
  });
  it('marks stale values and expires snapshots without changing source timestamps', () => {
    const value = { snapshot: snapshot(), fingerprint: 'x', releaseAt: NOW };
    const result = viewSnapshot(value, policy, NOW + 61000, true); expect(result.status).toBe('degraded');
    expect('freshness' in result && result.freshness.ageSeconds).toBe(61); expect('snapshot' in result && result.snapshot.exchangeAt).toBe('2026-10-30T10:00:00.000Z');
    expect(viewSnapshot(value, policy, NOW + 10001000, true).status).toBe('unavailable');
  });
  it('never requests upstream while closed', async () => {
    const fetcher = vi.fn(async () => snapshot());
    await new IngestionService(adapter(fetcher), new TestStore(), policy, () => NOW, () => false, true).read(instrument, 'options'); expect(fetcher).not.toHaveBeenCalled();
  });
  it('preserves last valid snapshot and reports source failure', async () => {
    const store = new TestStore(); store.value = { snapshot: snapshot(), fingerprint: 'old', releaseAt: NOW };
    const fetcher = vi.fn(async () => { throw new SourceError('schema_changed', 'changed'); });
    const result = await new IngestionService(adapter(fetcher), store, policy, () => NOW + 400000, () => true, true).read(instrument, 'options');
    expect(result.status).toBe('degraded'); expect(store.value.fingerprint).toBe('old'); expect(store.writes).toBe(0); expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('stops on access restrictions and never retries 403/429/CAPTCHA', async () => {
    for (const [status, content] of [[403, '{}'],[429,'{}'],[200,'CAPTCHA']] as const) {
      const fetcher = vi.fn(async () => { classifyResponse(status, 'application/json', content); return snapshot(); });
      const store = new TestStore(); const service = new IngestionService(adapter(fetcher), store, policy, () => NOW, () => true, true);
      await service.read(instrument, 'options'); expect(fetcher).toHaveBeenCalledTimes(1); expect(store.status?.restricted).toBe(true);
    }
  });
  it('uses bounded exponential retry only for transient source outages', async () => {
    const load = vi.fn(async () => { throw new SourceError('unavailable', 'timeout'); }); const sleep = vi.fn(async () => {}); const count = vi.fn();
    await expect(boundedFetch(load, sleep, count)).rejects.toThrow(); expect(load).toHaveBeenCalledTimes(3); expect(sleep.mock.calls).toEqual([[250],[500]]);
  });
  it('fails closed on database errors and lost leases', async () => {
    const store = new TestStore(); store.latest = async () => { throw new Error('database failure'); };
    await expect(new IngestionService(adapter(), store, policy, () => NOW, () => true, true).read(instrument, 'options')).rejects.toThrow('database failure');
    const lost = new TestStore(); lost.finish = async () => false;
    await expect(new IngestionService(adapter(), lost, policy, () => NOW, () => true, true).read(instrument, 'options')).rejects.toThrow('lease expired');
  });
  it('never exposes test adapters in production or sources without rights', async () => {
    const source = adapter(); expect(() => requireRights(source, policy)).toThrow('Synthetic');
    source.testOnly = false; source.rights.display = false;
    const result = await new IngestionService(source, new TestStore(), policy, () => NOW, () => true).read(instrument, 'options'); expect(result.status).toBe('unavailable');
    source.rights.display = true; source.rights.historical = false;
    expect(() => requireRights(source, { ...policy, retentionSeconds: 100 })).toThrow('Historical');
  });
});
