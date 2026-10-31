import { describe, expect, it } from 'vitest';
import { parseFnoSnapshot } from '../../supabase/functions/fno-live/quotes';

describe('F&O contract snapshots', () => {
  it('parses the current flat derivatives endpoint without mixing futures and options', () => {
    const payload = { timestamp: '30-Oct-2026 15:30:00', data: [{ instrumentType: 'FUTIDX', expiryDate: '24-Nov-2026', lastPrice: '25,234' }, { instrumentType: 'OPTIDX', expiryDate: '03-Nov-2026', strikePrice: '25000', optionType: 'PE', lastPrice: 11.98, underlyingValue: 25000, openInterest: 100 }] };
    expect(parseFnoSnapshot(payload, 'NIFTY', 'futures', 'now').quotes.map(quote => quote.price)).toEqual([25234]);
    expect(parseFnoSnapshot(payload, 'NIFTY', 'options', 'now').quotes[0]).toMatchObject({ price: 11.98, strike: 25000, optionType: 'PE', openInterest: 100 });
  });
  it('uses option premiums, not the underlying price, preserving missing data', () => {
    const result = parseFnoSnapshot({ records: { timestamp: '30-Oct-2026 15:30:00', underlyingValue: 25000, data: [{ strikePrice: 25000, expiryDate: '03-Nov-2026', CE: { lastPrice: 11.98 } }] } }, 'NIFTY', 'options', '2026-10-31T18:00:00Z');
    expect(result.quotes[0]).toMatchObject({ price: 11.98, strike: 25000, optionType: 'CE', lotSize: null, openInterest: null });
  });
  it('includes futures only, not options or spot substitutes', () => {
    const result = parseFnoSnapshot({ fut_timestamp: '30-Oct-2026 15:30:00', stocks: [{ metadata: { instrumentType: 'FUTIDX', expiryDate: '24-Nov-2026', lastPrice: 25234 }, marketDeptOrderBook: { tradeInfo: { marketLot: 65, openInterest: 1234 } } }, { metadata: { instrumentType: 'OPTIDX', lastPrice: 11.98, expiryDate: '03-Nov-2026' } }] }, 'NIFTY', 'futures', '2026-10-31T18:00:00Z');
    expect(result.quotes).toHaveLength(1);
    expect(result.quotes[0]).toMatchObject({ price: 25234, lotSize: 65, openInterest: 1234 });
  });
  it('rejects missing source timestamps or empty contract quotes', () => {
    expect(() => parseFnoSnapshot({ records: { data: [] } }, 'NIFTY', 'options', 'now')).toThrow();
    expect(() => parseFnoSnapshot({ records: { data: [{ strikePrice: 25000, expiryDate: '03-Nov-2026', CE: { lastPrice: 11.98 } }] } }, 'NIFTY', 'options', 'now')).toThrow();
  });
});