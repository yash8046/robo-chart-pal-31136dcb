import { afterEach, describe, expect, it, vi } from 'vitest';
import { chainForStrikes, futurePrice, futuresBoard, optionPremium, snapshotMarket } from '../../supabase/functions/_shared/options/chain';
import { buildReplayDataset } from '../../supabase/functions/_shared/replay/historical';
import { sampleReplayPayload } from '../../supabase/functions/_shared/replay/fixtures';
import { exactReplayBar, visibleReplayBars } from '../../supabase/functions/_shared/replay/engine';
import { findInstrument } from '../../supabase/functions/_shared/options/instruments';
import { replayChartTimestamps } from '@/lib/replay/chartData';

afterEach(() => vi.useRealTimers());
const inst = findInstrument('NIFTY');
if (!inst) throw new Error('NIFTY test instrument missing');
const sourceTime = Date.parse('2026-11-03T09:15:00+05:30');
const pricingTime = Date.parse('2026-11-03T15:29:00+05:30');
const snapshot = { spot: 24000, prevClose: 23900, iv: 0.15, asOf: sourceTime, pricedAt: pricingTime };

describe('F&O snapshot pricing consistency', () => {
  it('chain, ticket and futures share pricing time independently of device clock', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-01-01T00:00:00Z'));
    const market = snapshotMarket(snapshot);
    expect(market.nowMs).toBe(pricingTime);
    const row = chainForStrikes(inst, '2026-11-03', market, [24000])[0];
    expect(row.ce.ltp).toBe(optionPremium('CE', 24000, '2026-11-03', snapshotMarket(snapshot)));
    expect(row.ce.ltp).not.toBe(optionPremium('CE', 24000, '2026-11-03', snapshotMarket(snapshot, sourceTime)));
    const future = futuresBoard(inst, market)[0];
    expect(future.ltp).toBe(futurePrice(future.expiry, snapshotMarket(snapshot)));
    expect(snapshotMarket(snapshot).nowMs).not.toBe(Date.now());
  });
  it('legacy quotes use the observation timestamp, never zero or a guessed current time', () => {
    expect(snapshotMarket({ ...snapshot, pricedAt: undefined }).nowMs).toBe(sourceTime);
    expect(() => snapshotMarket({ ...snapshot, pricedAt: undefined, asOf: 0 })).toThrow(/pricing time/);
  });
});

describe('Replay chain / chart consistency', () => {
  it('explicit contracts remain in the chain when spot moves beyond the old recentered range', () => {
    const rows = chainForStrikes(inst, '2026-11-09', { spot: 30000, prevClose: null, iv: 0.15, nowMs: pricingTime }, [24000, 24050, 24000]);
    expect(rows.map(row => row.strike)).toEqual([24000, 24050]);
  });
  it('locks effective ticks into replay metadata and matches every option chart close', () => {
    const custom = { ...inst, tickSize: 0.1 };
    const payload = { ...sampleReplayPayload('NIFTY', '2026-10-28'), optionTick: undefined, futureTick: undefined };
    const dataset = buildReplayDataset(payload, custom);
    expect(dataset.market?.optionTick).toBe(0.1);
    expect(dataset.market?.futureTick).toBe(0.1);
    for (const index of [0, 120, 374]) {
      const ref = dataset.underlyingReference[index];
      for (const expiry of new Set(dataset.contracts.filter(c => c.kind === 'options').map(c => c.expiry))) {
        const options = dataset.contracts.filter(c => c.kind === 'options' && c.expiry === expiry);
        const market = { spot: ref.close, prevClose: null, iv: payload.iv, nowMs: ref.time * 1000, optionTick: dataset.market?.optionTick };
        const rows = chainForStrikes(inst, expiry, market, options.map(c => Number(c.strike)));
        for (const contract of options) {
          const row = rows.find(r => r.strike === contract.strike);
          expect(row).toBeDefined();
          expect(contract.optionType === 'CE' ? row?.ce.ltp : row?.pe.ltp).toBe(exactReplayBar(contract, ref.time)?.close);
          for (const timeframe of [60, 300, 900]) {
            expect(visibleReplayBars(contract, ref.time, timeframe, 60).at(-1)?.close).toBe(exactReplayBar(contract, ref.time)?.close);
          }
        }
      }
    }
  });
  it('native and aggregated candles label session-open times without changing execution timestamps', () => {
    const dataset = buildReplayDataset(sampleReplayPayload('NIFTY', '2026-10-28'), inst);
    const contract = dataset.contracts[0];
    const first = contract.bars[0];
    const native = replayChartTimestamps(visibleReplayBars(contract, first.time, 60, 60), 60, 60);
    const aggregate = replayChartTimestamps(visibleReplayBars(contract, first.time, 300, 60), 300, 60);
    expect(native[0].time).toBe(Date.parse('2026-10-28T09:15:00+05:30') / 1000);
    expect(aggregate[0].time).toBe(native[0].time);
    expect(first.time).toBe(native[0].time + 60);
    expect(native[0].close).toBe(first.close);
  });
});