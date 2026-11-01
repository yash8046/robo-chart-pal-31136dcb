// Development fallback only: deterministic SYNTHETIC underlying candles, offered when no real
// historical dataset exists for an instrument. They run through the same builder as real
// days, so contract specs still come from fno_instrument_specs.
import { findInstrument, type FnoInstrument } from '../options/instruments.ts';
import { roundMoney } from './engine.ts';
import { buildReplayDataset, REPLAY_PAYLOAD_FORMAT, sampleDatasetId, type ReplayUnderlyingPayload } from './historical.ts';
import type { ReplayBar, ReplayDataset } from './types.ts';

export const SAMPLE_REPLAY_DATES = ['2026-10-28', '2026-10-29'];
const SAMPLE_BASE: Record<string, number> = { NIFTY: 24000, BANKNIFTY: 52000, FINNIFTY: 23500, MIDCPNIFTY: 12500, SENSEX: 80000 };

export const hasSampleReplay = (symbol: string) => symbol in SAMPLE_BASE;

export function sampleReplayPayload(symbol: string, date: string): ReplayUnderlyingPayload {
  const base = SAMPLE_BASE[symbol];
  if (!base || !SAMPLE_REPLAY_DATES.includes(date)) throw new Error('No sample dataset is available for that date.');
  const start = Date.parse(`${date}T09:15:00+05:30`) / 1000;
  const scale = base / 24000;
  const wave = (index: number) => (Math.sin(index / 17) * 42 + Math.sin(index / 5) * 13 + index * 0.09) * scale + (date.endsWith('29') ? 60 * scale : 0);
  const bars: ReplayBar[] = Array.from({ length: 375 }, (_, index) => {
    const open = roundMoney(base + wave(index));
    const close = roundMoney(base + wave(index + 1));
    const pad = 3 * scale + 0.5;
    return { time: start + (index + 1) * 60, open, high: roundMoney(Math.max(open, close) + pad), low: roundMoney(Math.min(open, close) - pad), close };
  });
  return {
    format: REPLAY_PAYLOAD_FORMAT, id: sampleDatasetId(symbol, date), symbol, date, intervalSeconds: 60, bars,
    prevClose: base, iv: 0.14, ivSource: 'synthetic', ivAsOf: null, synthetic: true,
    source: 'Synthetic development sample (not market data)',
    permission: 'Synthetic development data used only when no real historical day exists. Not exchange or market records.',
    validatedAt: '2026-10-31T00:00:00Z',
  };
}

/** Synthetic sample dataset; contract specs come from the live registry (or `inst`). */
export function sampleReplayDataset(date: string, symbol = 'NIFTY', inst: FnoInstrument | undefined = findInstrument(symbol)): ReplayDataset {
  if (!inst) throw new Error('Unknown instrument.');
  return buildReplayDataset(sampleReplayPayload(symbol, date), inst);
}
