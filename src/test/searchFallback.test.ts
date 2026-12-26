import { describe, expect, it, vi } from 'vitest';
import { firstHits, readGrowwHits, readUpstoxHits, type StockSearchHit } from '../../supabase/functions/_shared/stocksData/searchHits';
import { matchInstruments, parseFnoQuery, readContract, searchResults } from '@/lib/fno/contractSearch';
import { activeInstruments } from '../../supabase/functions/_shared/options/instruments';

const hit = (title: string) => ({ title }) as StockSearchHit;
// Rows as Upstox sent them on 25 December 2026.
const upstox = { success: true, data: { searchList: [
  { type: 'SCRIP', attributes: { instrumentKey: 'NSE_FO|63922', tradingSymbol: 'NIFTY 25300 PE 29 DEC 26', segment: 'NSE_FO', expiry: '29 Dec 26', instrumentType: 'PE', assetSymbol: 'NIFTY', strikePrice: 25300, exchange: 'NSE' } },
  { type: 'SCRIP', attributes: { instrumentKey: 'NSE_FO|58875', tradingSymbol: 'NIFTY FUT 29 DEC 26', segment: 'NSE_FO', expiry: '29 Dec 26', instrumentType: 'FUT', assetSymbol: 'NIFTY', strikePrice: 0, exchange: 'NSE' } },
  { type: 'SCRIP', attributes: { instrumentKey: 'NSE_COM|1', segment: 'NSE_COM', expiry: '05 Feb 27', instrumentType: 'FUT', assetSymbol: 'GOLD', strikePrice: 0, exchange: 'NSE' } },
  { type: 'SCRIP', attributes: { instrumentKey: 'NSE_EQ|INE002A01018', segment: 'NSE_EQ', instrumentType: 'EQ' } },
] } };

describe('search services', () => {
  it('asks the next service after an error or an empty answer, and stops at the first that finds something', async () => {
    const third = vi.fn(async () => [hit('third')]);
    expect(await firstHits([async () => { throw new Error('down'); }, async () => [], third])).toEqual([hit('third')]);
    third.mockClear();
    expect(await firstHits([async () => [hit('first')], third])).toEqual([hit('first')]);
    expect(third).not.toHaveBeenCalled();
  });
  it('finds nothing without an error when a service answered, and fails when none did', async () => {
    const down = async () => { throw new Error('down'); };
    expect(await firstHits([down, async () => []])).toEqual([]);
    await expect(firstHits([down, down])).rejects.toThrow('down');
  });
  it('reads futures and options of Upstox and leaves out shares and NSE commodities', () => {
    const hits = readUpstoxHits(upstox);
    expect(hits.map(h => [h.symbol, h.entityType, h.expiry, h.strike])).toEqual([['NIFTY', 'Option', '2026-12-29', 25300], ['NIFTY', 'Future', '2026-12-29', null]]);
    const q = parseFnoQuery('nifty 25300');
    expect(searchResults(matchInstruments(activeInstruments(), q.text), q, hits, [], 25280, '2026-12-25').map(i => i.key)).toEqual(['NIFTY:PE:2026-12-29:25300']);
  });
  it('broken answers are empty, not an error', () => {
    for (const body of [null, {}, { data: null }, { data: { content: 'x', searchList: [null, { attributes: {} }] } }]) {
      expect(readGrowwHits(body)).toEqual([]);
      expect(readUpstoxHits(body)).toEqual([]);
    }
    expect(readContract({ symbol: 'NIFTY', entityType: 'Option', expiry: '2026-12-29' })).toBeNull();
  });
});
