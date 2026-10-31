import type { ReplayBar, ReplayContract, ReplayDataset } from './types.ts';
import { roundMoney, validateDataset } from './engine.ts';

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
  const contracts: ReplayContract[] = [];
  for (const underlying of ['NIFTY', 'BANKNIFTY']) {
    const base = underlying === 'NIFTY' ? 24000 : 52000;
    // Lot sizes must match live F&O specs (fno_instrument_specs): NIFTY 65, BANKNIFTY 30.
    // Real historical datasets must source lotSize/strikeStep/tickSize from that table, not here.
    const lotSize = underlying === 'NIFTY' ? 65 : 30;
    for (const expiry of ['2026-11-24', '2026-12-29']) {
      const common = { underlying, expiry, lotSize, multiplier: 1, tickSize: 0.05 };
      contracts.push({ ...common, id: `${underlying}-${expiry}-FUT-SAMPLE`, symbol: `${underlying} ${expiry} FUT · Sample`, kind: 'futures', bars: bars(base + 75, 1, expiry.endsWith('29') ? 24 : 0) });
      for (const delta of [-100, 0, 100]) {
        const strike = base + delta;
        for (const optionType of ['CE', 'PE'] as const) {
          contracts.push({ ...common, id: `${underlying}-${expiry}-${strike}-${optionType}-SAMPLE`, symbol: `${underlying} ${expiry} ${strike} ${optionType} · Sample`, kind: 'options', strike, optionType, bars: bars(160 + Math.max(0, optionType === 'CE' ? -delta : delta) * 0.5, optionType === 'CE' ? 0.65 : -0.55, expiry.endsWith('29') ? 40 : 0) });
        }
      }
    }
  }
  return validateDataset({ id: SAMPLE_DATASET_ID(date), version: 1, date, source: 'Algo Insight deterministic development fixture', synthetic: true, permission: 'Synthetic development data; not historical exchange data. Contract lot sizes and expiries are illustrative.', intervalSeconds: 60, validatedAt: '2026-10-31T00:00:00Z', contracts, underlyingReference: bars(24000, 1, 0), missingIntervals: [], execution: { feePerOrder: 20, slippageBps: 0, collateral: 'full_notional' } });
}