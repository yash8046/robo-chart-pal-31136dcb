import { describe, expect, it, vi } from 'vitest';
import { contractsToLookUp, tradedAt, withLastTrades } from '../../supabase/functions/_shared/fno/lastTrades';
import { MAX_PRICED_CONTRACTS, parseContracts, pickPrices } from '../../supabase/functions/_shared/fno/prices';
import type { SourceAdapter } from '../../supabase/functions/_shared/fno/adapter';
import type { Contract, Snapshot } from '../../supabase/functions/_shared/fno/model';
import { contractKey } from '../../supabase/functions/_shared/options/chain';
import { findInstrument, isFnoMarketOpen, isMcxMarketOpen, sessionCloseMs } from '../../supabase/functions/_shared/options/instruments';
import { contractsByInstrument, isEstimate, withPrices } from '@/lib/fno/contractPrices';
import type { FnoQuote } from '@/lib/fno/api';

const EXPIRY = '2026-12-29';
const ist = (text: string) => Date.parse(`${text}:00+05:30`);
const LAST_TRADE = new Date(ist('2026-12-24T15:44')).toISOString();

const contract = (over: Partial<Contract> = {}): Contract => ({
  id: `NIFTY-${over.strike ?? 25300}-${over.optionType ?? 'PE'}`, underlying: 'NIFTY', expiry: EXPIRY, kind: 'options', strike: 25300, optionType: 'PE',
  ltp: 108.9, previousClose: 58.9, change: 50, changePercent: 84.89, bid: null, ask: null, volume: null, oi: null, oiChange: null, iv: null,
  lotSize: 65, exchangeAt: LAST_TRADE, ingestedAt: LAST_TRADE, source: 'test', quality: 'complete' as Contract['quality'], lastTradeAt: LAST_TRADE, ...over,
});
const snapshot = (contracts: Contract[], kind: Snapshot['kind'] = 'options'): Snapshot => ({
  source: 'test', kind, exchangeAt: LAST_TRADE, ingestedAt: LAST_TRADE, contracts, quality: 'complete' as Snapshot['quality'], rejectedRows: 0,
  underlying: { symbol: 'NIFTY', lastPrice: 25280.4 } as Snapshot['underlying'],
});
const adapterFor = (snap: Snapshot) => ({ id: 'test', fetch: async () => snap }) as unknown as SourceAdapter;
const NIFTY = { symbol: 'NIFTY', name: 'NIFTY 50', category: 'index' as const, enabled: true };

describe('the price after the close', () => {
  it('is the last trade and not the closing average of the exchange', async () => {
    // 24 December 2026: NSE showed 121.15 for this contract, the source sent 108.90.
    const adapter = withLastTrades(adapterFor(snapshot([contract()])), async () => 121.2, null, () => ist('2026-12-24T20:00'));
    const [row] = (await adapter.fetch(NIFTY, 'options', '', EXPIRY)).contracts;
    expect(row.ltp).toBe(121.2);
    expect(row.change).toBe(62.3);
    expect(row.changePercent).toBeCloseTo(105.77, 2);
  });
  it('leaves prices alone while the market trades', async () => {
    const barClose = vi.fn(async () => 1);
    const adapter = withLastTrades(adapterFor(snapshot([contract()])), barClose, null, () => ist('2026-12-24T15:40'));
    expect((await adapter.fetch(NIFTY, 'options', '', EXPIRY)).contracts[0].ltp).toBe(108.9);
    expect(barClose).not.toHaveBeenCalled();
  });
  it('keeps the price it has when the last trade cannot be found', async () => {
    const adapter = withLastTrades(adapterFor(snapshot([contract()])), async () => { throw new Error('down'); }, null, () => ist('2026-12-24T20:00'));
    expect((await adapter.fetch(NIFTY, 'options', '', EXPIRY)).contracts[0].ltp).toBe(108.9);
  });
  it('asks the source once for a finished day, and again after a failure', async () => {
    let up = false;
    const barClose = vi.fn(async () => { if (!up) throw new Error('down'); return 121.2; });
    const store = { read: vi.fn(async () => null), write: vi.fn(async () => {}) };
    const adapter = withLastTrades(adapterFor(snapshot([contract()])), barClose, store, () => ist('2026-12-24T20:00'));
    const price = async () => (await adapter.fetch(NIFTY, 'options', '', EXPIRY)).contracts[0].ltp;
    expect(await price()).toBe(108.9);
    expect(store.write).not.toHaveBeenCalled();
    up = true;
    expect([await price(), await price(), await price()]).toEqual([121.2, 121.2, 121.2]);
    expect(barClose).toHaveBeenCalledTimes(2);
    expect(store.write).toHaveBeenCalledTimes(1);
  });
  it('looks up the strikes around the money and every future', () => {
    const strikes = Array.from({ length: 101 }, (_, i) => contract({ strike: 22800 + i * 50 }));
    const looked = contractsToLookUp(snapshot(strikes)).map(row => row.strike!);
    expect(looked).toHaveLength(31);
    expect([Math.min(...looked), Math.max(...looked)]).toEqual([24550, 26050]);
    expect(contractsToLookUp(snapshot([contract({ kind: 'futures', strike: null, optionType: null })], 'futures'))).toHaveLength(1);
    expect(contractsToLookUp(snapshot([contract({ lastTradeAt: null })]))).toHaveLength(0); // never traded
  });
  it('has no day change without a previous close', () => {
    expect(tradedAt(10, null)).toEqual({ ltp: 10, change: null, changePercent: null });
  });
});

describe('trading hours', () => {
  const nifty = findInstrument('NIFTY')!, reliance = findInstrument('RELIANCE')!, gold = findInstrument('GOLD')!;
  it('follows the closing times of the exchange as they changed', () => {
    expect(sessionCloseMs(nifty, '2026-07-31')).toBe(ist('2026-07-31T15:30'));
    expect(sessionCloseMs(nifty, '2026-08-03')).toBe(ist('2026-08-03T15:40'));
    expect(sessionCloseMs(nifty, '2026-12-04')).toBe(ist('2026-12-04T15:40'));
    expect(sessionCloseMs(nifty, '2026-12-07')).toBe(ist('2026-12-07T15:45'));
    expect([isFnoMarketOpen(ist('2026-12-24T15:44')), isFnoMarketOpen(ist('2026-12-24T15:45'))]).toEqual([true, false]);
  });
  it('ends index contracts, but not shares, at 15:30 on their last day', () => {
    expect(sessionCloseMs(nifty, EXPIRY, EXPIRY)).toBe(ist('2026-12-29T15:30'));
    expect(sessionCloseMs(nifty, EXPIRY, '2027-01-05')).toBe(ist('2026-12-29T15:45'));
    expect(sessionCloseMs(reliance, EXPIRY, EXPIRY)).toBe(ist('2026-12-29T15:45'));
  });
  it('trades commodities until 23:30 in US summer time and until 23:55 in winter', () => {
    expect(sessionCloseMs(gold, '2026-07-15')).toBe(ist('2026-07-15T23:30'));
    expect(sessionCloseMs(gold, '2026-12-24')).toBe(ist('2026-12-24T23:55'));
    expect([isMcxMarketOpen(ist('2026-12-23T23:50')), isMcxMarketOpen(ist('2026-07-15T23:35'))]).toEqual([true, false]);
  });
});

describe('prices of single contracts', () => {
  const put = { kind: 'option' as const, strike: 25300, optionType: 'PE' as const, expiry: EXPIRY };
  it('accepts exact contracts only', () => {
    expect(parseContracts([put, { kind: 'future', expiry: EXPIRY, strike: 1 }])).toEqual([put, { kind: 'future', expiry: EXPIRY }]);
    for (const bad of [null, [], 'x', [{ ...put, strike: -1 }], [{ ...put, optionType: 'XX' }], [{ ...put, expiry: 'soon' }], [{ kind: 'spot', expiry: EXPIRY }], Array(MAX_PRICED_CONTRACTS + 1).fill(put)]) {
      expect(() => parseContracts(bad)).toThrow();
    }
  });
  it('returns what was asked for and leaves out what has no price', () => {
    const prices = pickPrices([snapshot([contract({ ltp: 121.2 }), contract({ strike: 25400, ltp: 90 }), contract({ optionType: 'CE', ltp: null })])], [put, { ...put, optionType: 'CE' }]);
    expect(Object.keys(prices)).toEqual([contractKey(put, EXPIRY)]);
    expect(prices[contractKey(put, EXPIRY)].ltp).toBe(121.2);
  });
  it('asks once for the same contract, in the same order for the same holding', () => {
    const a = { instrument: 'NIFTY', ...put }, b = { ...a, strike: 25200 };
    expect(contractsByInstrument([a, b, a])).toEqual(contractsByInstrument([b, a]));
    expect(contractsByInstrument([a, b, a])[0][1]).toHaveLength(2);
  });
  it('knows an exchange price from a calculated one', () => {
    const quote = { symbol: 'NIFTY', spot: 25280 } as FnoQuote;
    const priced = withPrices(quote, { [contractKey(put, EXPIRY)]: { ltp: 121.2, previousClose: 58.9, changePercent: 105.77 } });
    expect([isEstimate(quote, put, EXPIRY), isEstimate(priced, put, EXPIRY)]).toEqual([true, false]);
    expect(withPrices(quote, {})).toBe(quote);
  });
});
