import { describe, expect, it, vi } from 'vitest';
import { validSnapshot } from '../../supabase/functions/_shared/fno/model';
import { IngestionService } from '../../supabase/functions/_shared/fno/pipeline';
import { adapter, instrument, NOW, policy, snapshot, TestStore } from './fnoIngestion.fixture';
describe('provider-neutral validation and recorded data', () => {
 it('rejects nonnumeric fields, impossible expiries and duplicated contract IDs', () => {
  const data = snapshot(); expect(validSnapshot(data, 'synthetic-test', 'NIFTY', 'options')).toBe(true);
  data.contracts[0].oi = NaN; expect(validSnapshot(data, 'synthetic-test', 'NIFTY', 'options')).toBe(false);
  data.contracts[0].oi = null; data.contracts[0].expiry = '2026-02-30'; expect(validSnapshot(data, 'synthetic-test', 'NIFTY', 'options')).toBe(false);
  data.contracts[0].expiry = '2026-11-03'; data.contracts[1].id = data.contracts[0].id; expect(validSnapshot(data, 'synthetic-test', 'NIFTY', 'options')).toBe(false);
 });
 it('never ingests when replay mode lacks a selected historical time', async () => {
  const fetcher = vi.fn(async () => snapshot()); const service = new IngestionService(adapter(fetcher), new TestStore(), { ...policy, mode: 'replay' }, () => NOW, () => true, true);
  expect((await service.read(instrument, 'options')).status).toBe('unavailable'); expect(fetcher).not.toHaveBeenCalled();
 });
 it('does not reveal future contract fields through recorded snapshots', async () => {
  const data = snapshot(); data.contracts[0].exchangeAt = new Date(NOW + 1000).toISOString();
  const store = new TestStore(); store.retained = [{ snapshot: data, fingerprint: 'x', releaseAt: NOW }];
  const result = await new IngestionService(adapter(), store, { ...policy, mode: 'replay' }, () => NOW + 10000, () => true, true).read(instrument, 'options', NOW);
  expect(result.status).toBe('unavailable'); expect(store.claims).toBe(0);
 });
});
