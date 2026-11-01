import type { ReplayBar, ReplayContract, ReplayDataset } from './types.ts';
import { roundMoney, validateDataset } from './engine.ts';
import { bsPrice, DEFAULT_RATE, yearsTo } from '../options/math.ts';

export const SAMPLE_REPLAY_DATES = ['2026-10-28', '2026-10-29'];
export const SAMPLE_DATASET_ID = (date: string) => `sample-india-v1-${date}`;

/** Explicitly synthetic prices and contract specifications, not exchange records. */
export function sampleReplayDataset(date: string): ReplayDataset {
  if (!SAMPLE_REPLAY_DATES.includes(date)) throw new Error('No sample dataset is available for that date.');
  const start = Date.parse(`${date}T09:15:00+05:30`) / 1000;
  const wave = (index: number) => Math.sin(index / 17) * 42 + Math.sin(index / 5) * 13 + index * 0.09;
  function bars(base: number, factor: number, offset: number): ReplayBar[] {
    return Array.from({ length: 375 }, (_, index) => {
      const open = roundMoney(Math.max(1, base + wave(index) * factor + offset));
      const close = roundMoney(Math.max(1, base + wave(index + 1) * factor + offset));
      return { time: start + (index + 1) * 60, open, high: roundMoney(Math.max(open, close) + Math.abs(factor) * 3 + 0.5), low: roundMoney(Math.max(0.05, Math.min(open, close) - Math.abs(factor) * 3 - 0.5)), close, volume: 1000 + (index % 19) * 73 };
    });
  }
  // Option premiums are Black-Scholes of the underlying spot bar (same model as the live chain),
  // so the replay option chain and each option's own chart stay consistent and track the
  // underlying. Still synthetic sample data, not exchange records.
  function optionBars(spotSeries: ReplayBar[], strike: number, optionType: 'CE' | 'PE', expiryMs: number, iv: number): ReplayBar[] {
    return spotSeries.map(u => {
      const T = yearsTo(expiryMs, u.time * 1000);
      const px = (S: number) => roundMoney(Math.max(0.05, bsPrice(optionType, S, strike, T, DEFAULT_RATE, iv)));
      const open = px(u.open), close = px(u.close);
      const hi = optionType === 'CE' ? px(u.high) : px(u.low);
      const lo = optionType === 'CE' ? px(u.low) : px(u.high);
      return { time: u.time, open, high: Math.max(open, close, hi), low: Math.max(0.05, Math.min(open, close, lo)), close, volume: u.volume };
    });
  }
  const contracts: ReplayContract[] = [];
  for (const underlying of ['NIFTY', 'BANKNIFTY']) {
    const base = underlying === 'NIFTY' ? 24000 : 52000;
    // Lot sizes must match live F&O specs (fno_instrument_specs): NIFTY 65, BANKNIFTY 30.
    // Real historical datasets must source lotSize/strikeStep/tickSize from that table, not here.
    const lotSize = underlying === 'NIFTY' ? 65 : 30;
    const strikeStep = underlying === 'NIFTY' ? 50 : 100;
    const iv = underlying === 'NIFTY' ? 0.15 : 0.18;
    // The underlying spot path; the near future tracks it with zero synthetic basis so the
    // option chain can read spot per-underlying from that future.
    const spotSeries = bars(base, 1, 0);
    for (const expiry of ['2026-11-24', '2026-12-29']) {
      const common = { underlying, expiry, lotSize, multiplier: 1, tickSize: 0.05 };
      const expiryMs = Date.parse(`${expiry}T15:30:00+05:30`);
      contracts.push({ ...common, id: `${underlying}-${expiry}-FUT-SAMPLE`, symbol: `${underlying} ${expiry} FUT · Sample`, kind: 'futures', bars: spotSeries });
      for (const step of [-2, -1, 0, 1, 2]) {
        const strike = base + step * strikeStep;
        for (const optionType of ['CE', 'PE'] as const) {
          contracts.push({ ...common, id: `${underlying}-${expiry}-${strike}-${optionType}-SAMPLE`, symbol: `${underlying} ${expiry} ${strike} ${optionType} · Sample`, kind: 'options', strike, optionType, bars: optionBars(spotSeries, strike, optionType, expiryMs, iv) });
        }
      }
    }
  }
  return validateDataset({ id: SAMPLE_DATASET_ID(date), version: 1, date, source: 'Algo Insight deterministic development fixture', synthetic: true, permission: 'Synthetic development data; not historical exchange data. Contract lot sizes and expiries are illustrative.', intervalSeconds: 60, validatedAt: '2026-10-31T00:00:00Z', contracts, underlyingReference: bars(24000, 1, 0), missingIntervals: [], execution: { feePerOrder: 20, slippageBps: 0, collateral: 'full_notional' } });
}