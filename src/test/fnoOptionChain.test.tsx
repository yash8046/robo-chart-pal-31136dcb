import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import OptionChainTable from '@/components/fno/OptionChainTable';
import { buildLiveChain } from '@/lib/fno/chainRows';
import { fetchFullChain, priceFrontContract, useOverdue } from '@/lib/fno/liveChain';
import { activeColumns, chainPrefsStore, DEFAULT_CHAIN_PREFS, moveColumn, parseChainPrefs } from '@/lib/fno/chainPrefs';
import { columnCell, isThin, ltpCell, short, type CellContext } from '@/lib/fno/chainCells';
import { filterSymbols } from '@/lib/fno/chainSymbols';
import { fnoContractCode } from '@/lib/fno/contractCode';
import { basketRequired, useFnoBasket, type BasketLeg } from '@/lib/fno/basket';
import { sessionOpenFor } from '@/lib/fno/session';
import { bsPrice, yearsTo } from '../../supabase/functions/_shared/options/math';
import { expiryMs, findInstrument, FNO_INSTRUMENTS, isMonthlyExpiry } from '../../supabase/functions/_shared/options/instruments';
import type { Contract } from '../../supabase/functions/_shared/fno/model';

const EXPIRY = '2026-12-29';
const NOW = Date.parse('2026-12-23T10:00:00+05:30');
const SPOT = 25526;
const contract = (strike: number, optionType: 'CE' | 'PE', patch: Partial<Contract> = {}): Contract => ({
  id: `NIFTY26DEC${strike}${optionType}`, underlying: 'NIFTY', expiry: EXPIRY, kind: 'options', strike, optionType,
  ltp: 100, previousClose: 80, change: 20, changePercent: 25, bid: null, ask: null, volume: 6500, oi: 1000, oiChange: 200, iv: null,
  lotSize: 65, exchangeAt: '', ingestedAt: '', source: 't', quality: 'validated', ...patch,
});
const strikes = Array.from({ length: 41 }, (_, i) => 24500 + i * 50);
const contracts = strikes.flatMap(k => [contract(k, 'CE'), contract(k, 'PE', { oi: k === 25000 ? 9000 : 500 })]);
const build = (over: Partial<Parameters<typeof buildLiveChain>[0]> = {}) => buildLiveChain({ contracts, expiry: EXPIRY, spot: SPOT, nowMs: NOW, fallbackIv: 0.11, range: 5, ...over });

describe('live chain rows', () => {
  it('keeps the totals of the whole expiry when fewer strikes are on screen', () => {
    const near = build({ range: 5 }), wide = build({ range: 40 });
    expect(near.rows).toHaveLength(11);
    expect(wide.rows).toHaveLength(41);
    expect(near.analytics).toEqual(wide.analytics);
    expect(near.analytics.ceOi).toBe(41_000);
    expect(near.analytics.support[0]).toBe(25000);
  });
  it('works out each contract’s own volatility from its price', () => {
    const t = yearsTo(expiryMs(EXPIRY), NOW);
    const price = bsPrice('CE', SPOT, 25600, t, 0.065, 0.19);
    const { rows } = build({ contracts: [contract(25600, 'CE', { ltp: price })], range: 40 });
    expect(rows[0].ce.iv).toBeGreaterThan(0.15);
    expect(rows[0].ce.iv).toBeLessThan(0.23);
    expect((rows[0].ce as { ivEstimated?: boolean }).ivEstimated).toBe(false);
  });
  it('keeps a strike listed on one side only and leaves the other side unpriced', () => {
    const { rows } = build({ contracts: [contract(25500, 'PE')] });
    expect(rows).toHaveLength(1);
    expect(ltpCell(rows[0].ce).value).toBe('—');
    expect(ltpCell(rows[0].pe).value).toBe('₹100.00');
  });
  it('loads every page of a long chain', async () => {
    const page = (n: number, next: number | null) => ({ status: 'available', snapshot: { contracts: [contract(n, 'CE')] }, pagination: { nextOffset: next, total: 400 } });
    const request = vi.fn(async (b: Record<string, unknown>) => (b.offset === 0 ? page(100, 200) : page(300, null)) as never);
    const res = await fetchFullChain('FINNIFTY', EXPIRY, request);
    expect(request).toHaveBeenCalledTimes(2);
    expect(res?.status !== 'unavailable' && res?.snapshot.contracts.map(c => c.strike)).toEqual([100, 300]);
  });
  it('prices only the front commodity contract from the underlying', () => {
    const f = (expiry: string) => ({ expiry, ltp: 0, basis: -5, changePct: null, lotSize: 100 });
    expect(priceFrontContract([f('2027-02-05'), f('2027-04-05')], 123430).map(x => x.ltp)).toEqual([123430, 0]);
    expect(priceFrontContract([f('2027-02-05')], null)[0].ltp).toBe(0);
  });
});

describe('chain settings', () => {
  it('hides Greek columns until Greeks is on and keeps the user’s order', () => {
    expect(activeColumns(DEFAULT_CHAIN_PREFS).map(c => c.id)).toEqual(['oi']);
    const order = moveColumn(DEFAULT_CHAIN_PREFS.order, 1, 0);
    expect(activeColumns({ ...DEFAULT_CHAIN_PREFS, greeks: true, order }).map(c => c.id)).toEqual(['delta', 'oi', 'gamma', 'iv']);
  });
  it('repairs damaged or older saved settings', () => {
    expect(parseChainPrefs('{oops')).toEqual(DEFAULT_CHAIN_PREFS);
    const p = parseChainPrefs(JSON.stringify({ strikes: 999, zoom: 1, columns: ['oi', 'high', 'oi'], order: ['iv'], units: { oi: 'Cr', delta: 'L' } }));
    expect([p.strikes, p.zoom, p.columns, p.units]).toEqual([40, 80, ['oi'], { oi: 'Cr' }]);
    expect(p.order[0]).toBe('iv');
    expect(new Set(p.order).size).toBe(DEFAULT_CHAIN_PREFS.order.length);
  });
});

describe('chain cells', () => {
  const { rows, analytics } = build();
  const ctx: CellContext = { spot: SPOT, units: {}, analytics, oiMultiplier: 65 };
  it('shows open interest in units with its change since yesterday', () => {
    expect(columnCell('oi', rows[0], 'ce', ctx)).toMatchObject({ value: '0.65', sub: '+25.00%', subTone: 'up' });
    expect(columnCell('oi', rows[0], 'ce', { ...ctx, units: { oi: 'Cr' } }).value).toBe('0.01');
    expect(columnCell('oi', rows[0], 'ce', { ...ctx, oiMultiplier: 1, thin: isThin(1000) }).value).toBe('1.0K');
  });
  it('works out change, breakeven and per-strike PCR, and never invents a value', () => {
    expect(columnCell('ltp_chg', rows[0], 'ce', ctx).value).toBe('+20.00');
    expect(columnCell('pcr', rows[0], 'ce', ctx).value).toBe('0.50');
    expect(columnCell('breakeven', rows[0], 'pe', ctx).value).toBe('25,200.00');
    const [bare] = build({ contracts: [contract(25500, 'PE', { oi: null, volume: null, ltp: null })] }).rows;
    for (const id of ['oi', 'volume', 'iv', 'delta', 'ltp_chg', 'breakeven', 'time_value', 'buildup'] as const) expect(columnCell(id, bare, 'pe', ctx).value).toBe('—');
  });
  it('shortens totals the Indian way', () => {
    expect([short(3_020_000), short(32_000_000), short(47_000), short(131)]).toEqual(['30.2L', '3.20Cr', '47.0K', '131']);
  });
});

describe('option chain table', () => {
  beforeEach(() => { localStorage.clear(); });
  afterEach(cleanup);
  const { rows, analytics } = build();
  const table = (props = {}) => <OptionChainTable rows={rows} analytics={analytics} spot={SPOT} source="live" oiMultiplier={65} onPick={() => {}} {...props} />;

  it('opens the tapped contract', () => {
    const onPick = vi.fn();
    render(table({ onPick }));
    fireEvent.click(screen.getByLabelText(/^25500 put/));
    expect(onPick).toHaveBeenCalledWith('PE', 25500);
  });
  it('adds a leg from basket mode without opening the contract', () => {
    const onPick = vi.fn(), onQuickAdd = vi.fn();
    render(table({ onPick, onQuickAdd, basket: true }));
    fireEvent.click(screen.getByLabelText('Add sell 25500 call to basket'));
    expect(onQuickAdd).toHaveBeenCalledWith('CE', 25500, 'sell', 100);
    expect(onPick).not.toHaveBeenCalled();
  });
  it('follows the settings live and switches to one side', () => {
    render(table());
    expect(screen.queryByText('Delta')).toBeNull();
    act(() => chainPrefsStore.set({ greeks: true }));
    expect(screen.getAllByText('Delta')).toHaveLength(2);
    fireEvent.click(screen.getByLabelText('Show only calls'));
    expect(screen.queryByText('Put LTP')).toBeNull();
    fireEvent.click(screen.getByLabelText(/show both sides/));
    expect(screen.getByText('Put LTP')).toBeTruthy();
  });
  it('waits for exchange prices instead of flashing estimates', () => {
    const { rerender } = render(table({ source: 'model', loading: true, expiry: EXPIRY }));
    expect(screen.getByRole('status').textContent).toBe('Loading prices…');
    expect(screen.queryByText(/not exchange quotes/)).toBeNull();
    expect(screen.queryByText('Call LTP')).toBeNull();
    expect(screen.getByLabelText(/^Expiry/)).toBeTruthy(); // another expiry can still be chosen
    rerender(table({ source: 'live', expiry: EXPIRY }));
    expect(screen.getByText('Call LTP')).toBeTruthy();
  });
  it('stops waiting for a stuck feed, separately for each contract month', () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ waiting, key }) => useOverdue(waiting, key, 8_000), { initialProps: { waiting: true, key: 'NIFTY:a' } });
    act(() => { vi.advanceTimersByTime(7_999); });
    expect(result.current).toBe(false);
    act(() => { vi.advanceTimersByTime(1); });
    expect(result.current).toBe(true);
    rerender({ waiting: true, key: 'NIFTY:b' });
    expect(result.current).toBe(false);
    act(() => { vi.advanceTimersByTime(8_000); });
    rerender({ waiting: false, key: 'NIFTY:b' });
    expect(result.current).toBe(false);
    vi.useRealTimers();
  });
  it('says so when prices are not from the exchange', () => {
    const { rerender } = render(table({ source: 'model' }));
    expect(screen.getByRole('status').textContent).toMatch(/not exchange quotes/);
    rerender(table({ source: 'replay' }));
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('contracts, symbols and sessions', () => {
  it('codes weekly, monthly and commodity contracts the way the feed does', () => {
    const base = { symbol: 'NIFTY', type: 'CE' as const, expiry: EXPIRY, strike: 25500 };
    expect(fnoContractCode(base)).toBe('NIFTY26D2925500CE');
    expect(fnoContractCode({ ...base, monthly: true })).toBe('NIFTY26DEC25500CE');
    expect(fnoContractCode({ symbol: 'GOLD', type: 'FUT', expiry: '2027-02-05', mcx: true })).toBe('MCX_GOLD05FEB27FUT');
  });
  it('answers at once when the expiry has not loaded or is malformed', () => {
    const nifty = findInstrument('NIFTY')!;
    expect([isMonthlyExpiry(nifty, ''), isMonthlyExpiry(nifty, '2026-99-99'), isMonthlyExpiry(nifty, EXPIRY)]).toEqual([false, false, true]);
  });
  it('ranks an exact symbol first and keeps favourites in their own order', () => {
    const opts = { filter: 'all' as const, favourites: ['TCS', 'NIFTY'], recents: [] };
    expect(filterSymbols(FNO_INSTRUMENTS, { ...opts, query: 'nifty' })[0].symbol).toBe('NIFTY');
    expect(filterSymbols(FNO_INSTRUMENTS, { ...opts, query: '', filter: 'favourites' }).map(i => i.symbol)).toEqual(['TCS', 'NIFTY']);
  });
  it('treats commodities as open in the evening, after the stock market has shut', () => {
    const evening = Date.parse('2026-12-23T19:00:00+05:30');
    expect(sessionOpenFor('GOLD', evening)).toBe(true);
    expect(sessionOpenFor('NIFTY', evening)).toBe(false);
  });
});

describe('basket', () => {
  const leg = (patch: Partial<BasketLeg> = {}): BasketLeg => ({ id: 'a', symbol: 'NIFTY', expiry: EXPIRY, kind: 'option', optionType: 'CE', strike: 25500, side: 'buy', lots: 1, orderType: 'market', validity: 'DAY', snapPrice: 100, ...patch });
  it('adds a lot to a leg already in a full basket', () => {
    const store = useFnoBasket.getState();
    store.clear();
    for (const strike of [25400, 25500, 25600]) store.addLeg(leg({ strike }));
    expect(store.addLeg(leg({ strike: 25700 })).ok).toBe(false);
    expect(store.addLeg(leg({ strike: 25500 })).ok).toBe(true);
    expect(useFnoBasket.getState().legs.map(l => l.lots)).toEqual([1, 2, 1]);
    store.clear();
  });
  it('costs a bought option its premium and never shows an unknown margin as zero', () => {
    expect(basketRequired([leg()], new Map(), () => null)).toBe(6500);
    const sell = leg({ id: 'b', side: 'sell' });
    expect(basketRequired([sell], new Map(), () => null)).toBeNull();
    expect(basketRequired([sell], new Map([['b', 0]]), () => null)).toBeNull();
    expect(basketRequired([leg(), sell], new Map([['b', 120000]]), () => null)).toBe(126500);
    expect(basketRequired([sell], new Map(), () => ({ spot: SPOT, prevClose: null, iv: 0.12, nowMs: NOW }))).toBeGreaterThan(100000);
  });
});
