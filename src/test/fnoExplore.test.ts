import { describe, expect, it } from 'vitest';
import { absChange, daysToExpiry, liveContract, popularContracts, pushRecent, topMovers, updateContractNote } from '@/lib/fno/explore';
import type { OptionQuote } from '../../supabase/functions/_shared/options/chain';

const q = (strike: number, type: 'CE' | 'PE', ltp: number, changePct: number | null) => ({ strike, type, ltp, changePct, iv: 0.1 } as OptionQuote);
const rows = [100, 200, 300].map(s => ({ strike: s, ce: q(s, 'CE', s === 100 ? 0 : s / 10, s === 300 ? 12 : -3), pe: q(s, 'PE', s / 20, s === 200 ? null : 5) }));
const board = [{ expiry: '2026-12-31', ltp: 210, basis: 10, changePct: 1, lotSize: 65 }];

describe('F&O explore', () => {
  it('popular contracts skip unpriced legs', () => {
    const p = popularContracts('NIFTY', '2026-12-10', rows, board, 200);
    expect(p.map(x => x.type)).toEqual(['FUT', 'CE', 'PE', 'CE', 'PE']);
    expect(popularContracts('NIFTY', 'e', rows, board, 100).some(x => x.type === 'CE' && x.strike === 100)).toBe(false);
  });
  it('movers exclude unknown changes and sort by direction', () => {
    const g = topMovers('NIFTY', 'e', rows, board, 'gainers');
    expect(g[0].changePct).toBe(12);
    expect(g.every(x => x.changePct! > 0)).toBe(true);
    expect(topMovers('NIFTY', 'e', rows, board, 'losers').every(x => x.changePct! < 0)).toBe(true);
  });
  it('abs change and days to expiry', () => {
    expect(absChange(110, 10)).toBeCloseTo(10);
    expect(absChange(110, null)).toBeNull();
    expect(daysToExpiry('2026-12-10', Date.parse('2026-12-02T10:00:00Z'))).toBe(8);
  });
  it('recent list dedupes and caps', () => {
    const it = { key: 'a', symbol: 'NIFTY', type: 'IDX' as const, ltp: 1, changePct: 0 };
    let l = pushRecent([], it); l = pushRecent(l, { ...it, key: 'b' }); l = pushRecent(l, it);
    expect(l.map(x => x.key)).toEqual(['a', 'b']);
    expect(pushRecent(l, { ...it, key: 'c' }, 2).length).toBe(2);
  });
  it('rehydrates the selected option with live depth and contract facts', () => {
    const selected = { key: 'NIFTY:CE:e:200', symbol: 'NIFTY', type: 'CE' as const, strike: 200, expiry: 'e', ltp: 1, changePct: null };
    const liveRows = [{ strike: 200, ce: { ...q(200, 'CE', 25, 2), bid: 24.9, ask: 25.1, oi: 1200 }, pe: q(200, 'PE', 20, -1) }];
    expect(liveContract(selected, 'e', liveRows, [])).toMatchObject({ ltp: 25, bid: 24.9, ask: 25.1, oi: 1200 });
  });
  it('keeps notes local-sized and removes blank notes', () => {
    expect(updateContractNote({}, 'contract', '  observed liquidity  ').contract).toBe('observed liquidity');
    expect(updateContractNote({ contract: 'old' }, 'contract', '   ')).toEqual({});
    expect(updateContractNote({}, 'contract', 'x'.repeat(401)).contract).toHaveLength(400);
  });
});
