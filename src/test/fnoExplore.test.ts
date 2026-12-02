import { describe, expect, it } from 'vitest';
import { absChange, daysToExpiry, popularContracts, pushRecent, topMovers } from '@/lib/fno/explore';

const q = (strike: number, type: 'CE' | 'PE', ltp: number, changePct: number | null) => ({ strike, type, ltp, changePct, iv: 0.1 } as never);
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
});
