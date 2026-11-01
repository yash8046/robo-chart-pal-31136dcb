import { afterEach, describe, expect, it } from 'vitest';
import { assertReplaySpecs, buildReplayDataset, fmtReplayExpiry, historicalDatasetId, parseReplayDatasetId, REPLAY_PAYLOAD_FORMAT, replayContractLabel, replayMarket, replayStartCursor, REPLAY_WARMUP_BARS, type ReplayUnderlyingPayload } from '../../supabase/functions/_shared/replay/historical';
import { candidateReplayDates, normalizeSessionBars, replayIntervalFor } from '../../supabase/functions/_shared/replay/calendar';
import { sampleReplayDataset, sampleReplayPayload } from '../../supabase/functions/_shared/replay/fixtures';
import { applyReplayAction, createReplayLedger, exactReplayBar, replayTimeline } from '../../supabase/functions/_shared/replay/engine';
import { analyticalProvider, optionPremium, strikeIv } from '../../supabase/functions/_shared/options/chain';
import { bsPrice, DEFAULT_RATE, roundTick, yearsTo } from '../../supabase/functions/_shared/options/math';
import { expiryMs } from '../../supabase/functions/_shared/options/instruments';
import { FNO_INSTRUMENTS, findInstrument, setFnoInstruments, type FnoInstrument, type FnoInstrumentSpecRow } from '../../supabase/functions/_shared/options/instruments';
import { dedupeSessions } from '@/lib/replay/repository';

const specRow = (inst: FnoInstrument, patch: Partial<FnoInstrumentSpecRow> = {}): FnoInstrumentSpecRow => ({
  symbol: inst.symbol, name: inst.name, kind: inst.kind, exchange: inst.exchange, underlying_yahoo: inst.underlyingYahoo,
  lot_size: inst.lotSize, strike_step: inst.strikeStep, tick_size: inst.tickSize, expiry_weekday: inst.expiry.weekday,
  weekly_expiry: inst.expiry.weekly, iv_factor: inst.ivFactor, fallback_iv: inst.fallbackIv, is_active: true, ...patch,
});
afterEach(() => setFnoInstruments(null));

/** Real-format payload (synthetic=false) built from the sample candles, as stored by ingestion. */
const realPayload = (symbol = 'NIFTY', date = '2026-10-28'): ReplayUnderlyingPayload => ({
  ...sampleReplayPayload(symbol, date), id: historicalDatasetId(symbol, date), synthetic: false, ivSource: 'india_vix', ivAsOf: '2026-10-27',
  source: `Yahoo Finance 1-minute ${symbol} candles`, permission: 'Real underlying candles; model-derived derivative prices.',
});

describe('replay contract specs follow live F&O specs', () => {
  it('uses fno_instrument_specs lot sizes (NIFTY 65, BANKNIFTY 30, FINNIFTY 60, MIDCPNIFTY 120, SENSEX 20)', () => {
    const expected: Record<string, number> = { NIFTY: 65, BANKNIFTY: 30, FINNIFTY: 60, MIDCPNIFTY: 120, SENSEX: 20 };
    for (const [symbol, lot] of Object.entries(expected)) {
      const dataset = sampleReplayDataset('2026-10-28', symbol);
      expect(new Set(dataset.contracts.map(c => c.lotSize))).toEqual(new Set([lot]));
      expect(dataset.contracts.every(c => c.multiplier === 1 && c.underlying === symbol)).toBe(true);
    }
  });

  it('an admin spec edit changes replay lots, steps and ticks too (no hardcoded values)', () => {
    setFnoInstruments(FNO_INSTRUMENTS.map(inst => specRow(inst, inst.symbol === 'NIFTY' ? { lot_size: 75, strike_step: 100, tick_size: 0.1 } : {})));
    const dataset = sampleReplayDataset('2026-10-28', 'NIFTY');
    expect(new Set(dataset.contracts.map(c => c.lotSize))).toEqual(new Set([75]));
    expect(dataset.contracts.filter(c => c.kind === 'options').every(c => Number(c.strike) % 100 === 0 && c.tickSize === 0.1)).toBe(true);
  });

  it('uses per-expiry contract-month metadata for stock contracts', () => {
    const stock: FnoInstrument = { symbol: 'RELIANCE', name: 'Reliance', kind: 'stock', underlyingYahoo: 'RELIANCE.NS', lotSize: 500, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 2, weekly: false }, ivFactor: 1, fallbackIv: 0.25, contractMonths: { '2026-11': { lot_size: 250, strike_step: 10 }, '2026-12': { lot_size: 500, strike_step: 20 } } };
    const payload: ReplayUnderlyingPayload = { ...sampleReplayPayload('NIFTY', '2026-10-28'), symbol: 'RELIANCE', id: historicalDatasetId('RELIANCE', '2026-10-28'), bars: sampleReplayPayload('NIFTY', '2026-10-28').bars.map(b => ({ ...b, open: b.open / 17, high: b.high / 17, low: b.low / 17, close: b.close / 17 })), optionTick: 0.05, futureTick: 0.1 };
    const dataset = buildReplayDataset(payload, stock);
    for (const c of dataset.contracts) expect(c.lotSize).toBe(c.expiry.startsWith('2026-11') ? 250 : 500);
    expect(dataset.contracts.find(c => c.kind === 'futures')?.tickSize).toBe(0.1);
  });

  it('rejects datasets whose contract specs differ from the live spec', () => {
    const dataset = sampleReplayDataset('2026-10-28', 'NIFTY');
    const nifty = findInstrument('NIFTY')!;
    expect(() => assertReplaySpecs(dataset, nifty)).not.toThrow();
    dataset.contracts[0] = { ...dataset.contracts[0], lotSize: 25 };
    expect(() => assertReplaySpecs(dataset, nifty)).toThrow(/differ from live F&O specs/);
  });
});

describe('real historical replay datasets', () => {
  it('replays the stored underlying candles and labels them as real, not illustrative', () => {
    const payload = realPayload();
    const dataset = buildReplayDataset(payload, findInstrument('NIFTY')!);
    expect(dataset.synthetic).toBe(false);
    expect(dataset.underlyingReference).toEqual(payload.bars);
    expect(`${dataset.source} ${dataset.permission}`).not.toMatch(/illustrative/i);
    expect(dataset.contracts.some(c => c.kind === 'futures') && dataset.contracts.some(c => c.kind === 'options')).toBe(true);
    expect(dataset.contracts.length).toBeLessThanOrEqual(100);
  });

  it('the shared option chain at the replayed bar shows exactly the premiums replay fills at', () => {
    const inst = findInstrument('NIFTY')!;
    const dataset = buildReplayDataset(realPayload(), inst);
    const index = 120;
    const ref = dataset.underlyingReference[index];
    const option = dataset.contracts.find(c => c.kind === 'options')!;
    const rows = analyticalProvider.computeChain(inst, option.expiry, replayMarket(dataset.market!, ref.close, ref.time), 40);
    for (const contract of dataset.contracts.filter(c => c.kind === 'options' && c.expiry === option.expiry)) {
      const row = rows.find(r => r.strike === contract.strike)!;
      const quote = contract.optionType === 'CE' ? row.ce : row.pe;
      expect(quote.ltp).toBe(exactReplayBar(contract, ref.time)!.close);
    }
  });

  it('derived contract bars are valid OHLC and fills use the cursor bar close', () => {
    const dataset = buildReplayDataset(realPayload(), findInstrument('NIFTY')!);
    for (const c of dataset.contracts) for (const b of c.bars) { expect(b.high).toBeGreaterThanOrEqual(Math.max(b.open, b.close)); expect(b.low).toBeLessThanOrEqual(Math.min(b.open, b.close)); expect(b.low).toBeGreaterThan(0); }
    const future = dataset.contracts.find(c => c.kind === 'futures')!;
    const cursor = replayStartCursor(replayTimeline(dataset).length);
    const ledger = applyReplayAction(createReplayLedger(10_000_000), { id: 'a', type: 'open', index: cursor, contractId: future.id, side: 'buy', lots: 1 }, dataset);
    expect(ledger.positions[0].entry).toBe(exactReplayBar(future, replayTimeline(dataset)[cursor])!.close);
    expect(ledger.positions[0].quantity).toBe(65);
  });

  it('opens after a warm-up block instead of a lone first candle', () => {
    expect(REPLAY_WARMUP_BARS).toBeGreaterThanOrEqual(20);
    expect(replayStartCursor(375)).toBe(REPLAY_WARMUP_BARS);
    expect(replayStartCursor(10)).toBe(9);
  });
});

describe('historical ingestion helpers', () => {
  const at = (iso: string) => Date.parse(iso);
  it('chooses 1-minute, then 5-minute bars, then nothing as sessions age', () => {
    const now = at('2026-11-01T06:00:00Z');
    expect(replayIntervalFor('2026-10-30', now)).toBe(60);
    expect(replayIntervalFor('2026-09-20', now)).toBe(300);
    expect(replayIntervalFor('2026-08-01', now)).toBeNull();
    expect(replayIntervalFor('2026-11-02', now)).toBeNull();
  });
  it('lists only completed trading sessions, newest first', () => {
    const sunday = candidateReplayDates(at('2026-11-01T06:00:00Z'));
    expect(sunday[0]).toBe('2026-10-30');
    expect(sunday.every(d => ![0, 6].includes(new Date(`${d}T12:00:00Z`).getUTCDay()))).toBe(true);
    expect([...sunday].sort().reverse()).toEqual(sunday);
    expect(candidateReplayDates(at('2026-10-30T08:00:00Z'))[0]).toBe('2026-10-29'); // 13:30 IST: today not complete
    expect(candidateReplayDates(at('2026-10-30T10:30:00Z'))[0]).toBe('2026-10-30'); // 16:00 IST
  });
  it('stamps provider candles at completion, keeps only the session and reports gaps without filling them', () => {
    const open = Date.parse('2026-10-30T09:15:00+05:30') / 1000;
    const timestamps = [open - 60, ...Array.from({ length: 375 }, (_, i) => open + i * 60)];
    const series = timestamps.map((_, i) => 100 + i * 0.1);
    const raw = { timestamps, open: series, high: series.map(v => v + 1), low: series.map(v => v - 1), close: series.map(v => v + 0.5), volume: series.map(() => 0) };
    raw.close[10] = null as unknown as number; // missing candle
    raw.high[20] = raw.open[20] - 5;           // inconsistent candle
    const { bars, missingIntervals } = normalizeSessionBars(raw, '2026-10-30', 60);
    expect(bars).toHaveLength(373);
    expect(bars[0].time).toBe(open + 60);
    expect(bars.at(-1)!.time).toBe(open + 375 * 60);
    expect(bars[0].volume).toBeUndefined();
    expect(missingIntervals).toHaveLength(2);
    expect(() => normalizeSessionBars({ ...raw, timestamps: timestamps.slice(0, 100) }, '2026-10-30', 60)).toThrow(/candles are available/);
  });
});

describe('saved replay sessions', () => {
  it('parses dataset ids and labels contracts readably', () => {
    expect(parseReplayDatasetId('hist-v1-BAJAJ-AUTO-2026-10-30')).toEqual({ kind: 'historical', symbol: 'BAJAJ-AUTO', date: '2026-10-30' });
    expect(parseReplayDatasetId('sample-v2-NIFTY-2026-10-28')?.kind).toBe('sample');
    expect(parseReplayDatasetId('sample-india-v1-2026-10-28')).toBeNull();
    expect(replayContractLabel('NIFTY-FUT-2026-11-24')).toBe(`NIFTY ${fmtReplayExpiry('2026-11-24')} FUT`);
    expect(replayContractLabel('NIFTY-2026-11-03-24000-CE')).toBe('NIFTY 03 Nov 24000 CE');
    expect(replayContractLabel('NIFTY-2026-11-24-24000-PE-SAMPLE')).toBe('NIFTY 24 Nov 24000 PE');
  });
  it('renders one row per session id, newest first', () => {
    const rows = dedupeSessions([{ id: 'a', updated_at: '2026-10-30T10:00:00Z' }, { id: 'b', updated_at: '2026-10-31T10:00:00Z' }, { id: 'a', updated_at: '2026-10-30T10:00:00Z' }]);
    expect(rows.map(r => r.id)).toEqual(['b', 'a']);
  });
});

/** Rebuilds the replay chain exactly as ReplayPanel does: shared Black-Scholes model at the
 *  replayed underlying bar, filtered to the dataset's listed strikes. */
function replayChainAt(dataset: ReturnType<typeof buildReplayDataset>, expiry: string, cursor: number) {
  const inst = findInstrument(dataset.market!.symbol)!;
  const ref = dataset.underlyingReference[cursor];
  const strikes = new Set(dataset.contracts.filter(c => c.kind === 'options' && c.expiry === expiry).map(c => Number(c.strike)));
  return { ref, rows: analyticalProvider.computeChain(inst, expiry, replayMarket(dataset.market!, ref.close, ref.time), 40).filter(r => strikes.has(r.strike)) };
}
const optExpiry = (dataset: ReturnType<typeof buildReplayDataset>) => dataset.contracts.find(c => c.kind === 'options')!.expiry;

describe('replay option chain = live chain, for every underlying', () => {
  it('resolves spot from THIS underlying\'s reference bar and centers ATM there (not a shared ~24000 series)', () => {
    for (const [symbol, approx] of [['NIFTY', 24000], ['BANKNIFTY', 52000], ['SENSEX', 80000]] as const) {
      const dataset = sampleReplayDataset('2026-10-28', symbol);
      const { ref, rows } = replayChainAt(dataset, optExpiry(dataset), 150);
      expect(ref.close).toBeGreaterThan(approx * 0.9);
      expect(ref.close).toBeLessThan(approx * 1.1);
      const atm = rows.find(r => r.ce.moneyness === 'ATM')!;
      const step = findInstrument(symbol)!.strikeStep;
      expect(Math.abs(atm.strike - ref.close)).toBeLessThanOrEqual(step / 2);
    }
  });

  it('prices every strike with the SAME Black-Scholes model/greeks the live chain uses', () => {
    const inst = findInstrument('BANKNIFTY')!;
    const dataset = sampleReplayDataset('2026-10-28', 'BANKNIFTY');
    const expiry = optExpiry(dataset);
    const { ref, rows } = replayChainAt(dataset, expiry, 100);
    const market = replayMarket(dataset.market!, ref.close, ref.time);
    const T = yearsTo(expiryMs(expiry), market.nowMs);
    for (const row of rows) {
      for (const q of [row.ce, row.pe]) {
        const iv = strikeIv(q.strike, market);
        expect(q.ltp).toBe(roundTick(bsPrice(q.type, ref.close, q.strike, T, DEFAULT_RATE, iv), inst.tickSize, T > 0));
        expect(q.ltp).toBe(optionPremium(q.type, q.strike, expiry, market, inst.tickSize));
      }
      expect(typeof row.ce.delta).toBe('number');
      expect(typeof row.ce.theta).toBe('number');
    }
  });

  it('marks ITM/OTM relative to the replayed spot (CE ITM below spot, PE ITM above)', () => {
    const dataset = sampleReplayDataset('2026-10-28', 'NIFTY');
    const { ref, rows } = replayChainAt(dataset, optExpiry(dataset), 150);
    for (const row of rows) {
      if (row.ce.moneyness === 'ATM') continue; // the ATM strike may sit just above or below spot
      if (row.strike < ref.close) { expect(row.ce.moneyness).toBe('ITM'); expect(row.pe.moneyness).toBe('OTM'); }
      else { expect(row.ce.moneyness).toBe('OTM'); expect(row.pe.moneyness).toBe('ITM'); }
    }
  });

  it('tracks the replaying underlying bar-by-bar: as spot rises, CE premiums rise and PE fall, and ATM/CHG follow', () => {
    const dataset = sampleReplayDataset('2026-10-28', 'NIFTY');
    const expiry = optExpiry(dataset);
    // find two cursors with a clear spot difference
    const closes = dataset.underlyingReference.map(b => b.close);
    const lo = closes.indexOf(Math.min(...closes.slice(0, 200)));
    const hi = closes.indexOf(Math.max(...closes.slice(0, 200)));
    const low = replayChainAt(dataset, expiry, lo);
    const high = replayChainAt(dataset, expiry, hi);
    expect(high.ref.close).toBeGreaterThan(low.ref.close);
    const atmStrike = low.rows.find(r => r.ce.moneyness === 'ATM')!.strike;
    const ceLow = low.rows.find(r => r.strike === atmStrike)!.ce.ltp;
    const ceHigh = high.rows.find(r => r.strike === atmStrike)!.ce.ltp;
    const peLow = low.rows.find(r => r.strike === atmStrike)!.pe.ltp;
    const peHigh = high.rows.find(r => r.strike === atmStrike)!.pe.ltp;
    expect(ceHigh).toBeGreaterThan(ceLow);
    expect(peHigh).toBeLessThan(peLow);
    // CHG is a live number that moves with spot (not null, differs between bars)
    const chgLow = low.rows.find(r => r.strike === atmStrike)!.ce.changePct;
    const chgHigh = high.rows.find(r => r.strike === atmStrike)!.ce.changePct;
    expect(chgLow).not.toBeNull();
    expect(chgHigh).not.toBe(chgLow);
  });

  it('works for a stock underlying with its own spot and per-month lot/step', () => {
    const stock: FnoInstrument = { symbol: 'RELIANCE', name: 'Reliance', kind: 'stock', underlyingYahoo: 'RELIANCE.NS', lotSize: 500, tickSize: 0.05, strikeStep: 20, exchange: 'NSE', expiry: { weekday: 2, weekly: false }, ivFactor: 1, fallbackIv: 0.25, contractMonths: { '2026-11': { lot_size: 250, strike_step: 20 }, '2026-12': { lot_size: 500, strike_step: 20 } } };
    const base = sampleReplayPayload('NIFTY', '2026-10-28');
    const payload: ReplayUnderlyingPayload = { ...base, symbol: 'RELIANCE', id: historicalDatasetId('RELIANCE', '2026-10-28'), synthetic: false, ivSource: 'historical_realized', ivAsOf: '2026-10-27', bars: base.bars.map(b => ({ ...b, open: b.open / 17, high: b.high / 17, low: b.low / 17, close: b.close / 17 })), optionTick: 0.05, futureTick: 0.05, source: 'Yahoo Finance 1-minute RELIANCE candles', permission: 'Real underlying candles; model-derived derivative prices.' };
    // Register the stock the way the app does from fno_instrument_specs, so findInstrument resolves it.
    setFnoInstruments([...FNO_INSTRUMENTS.map(i => specRow(i)), specRow(stock, { contract_months: { '2026-11': { lot_size: 250, strike_step: 20 }, '2026-12': { lot_size: 500, strike_step: 20 } } })]);
    const dataset = buildReplayDataset(payload, stock);
    const { ref, rows } = replayChainAt(dataset, optExpiry(dataset), 120);
    expect(ref.close).toBeGreaterThan(1300);
    expect(ref.close).toBeLessThan(1500);
    expect(rows.length).toBeGreaterThan(0);
    const atm = rows.find(r => r.ce.moneyness === 'ATM')!;
    expect(Math.abs(atm.strike - ref.close)).toBeLessThanOrEqual(20 / 2);
  });
});
