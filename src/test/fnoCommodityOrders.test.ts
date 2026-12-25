// MCX practice orders are checked, priced and settled on the exchange's own contracts.
// Contract ids, prices and expiries below were read from the live feed on 24 Dec 2026.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  // A saved provider login that has expired, as on the live server.
  (globalThis as Record<string, unknown>).Deno = { env: { get: (name: string) => (name === 'UPSTREAM_AUTH_BEARER' ? 'expired' : undefined) } };
  AbortSignal.timeout ??= () => new AbortController().signal; // missing from the test DOM
});
vi.mock('../../supabase/functions/_shared/edgeGuard.ts', () => ({
  adminClient: () => { throw new Error('no database in tests'); },
  fetchWithTimeout: (url: string | URL, init?: RequestInit) => fetch(url, init),
  TimeoutError: class extends Error {},
}));

import { findInstrument, isMonthlyExpiry } from '../../supabase/functions/_shared/options/instruments';
import { analyticalProvider, hasContractPrice, snapshotMarket } from '../../supabase/functions/_shared/options/chain';
import { createFnoAccount, openFnoPosition, priceLeg } from '../../supabase/functions/_shared/options/ledger';
import { placeBracketOrder, placeLimitOrder, runOrderBook } from '../../supabase/functions/_shared/options/orders';
import { settleAccount } from '../../supabase/functions/_shared/options/settlement';
import type { FnoInstrument } from '../../supabase/functions/_shared/options/instruments';
import type { MarketInputs } from '../../supabase/functions/_shared/options/chain';
import type { CloseLookup } from '../../supabase/functions/_shared/options/settlement';
import type { SourceAdapter } from '../../supabase/functions/_shared/fno/adapter';
import type { Contract, Snapshot } from '../../supabase/functions/_shared/fno/model';
import type { LegSpec } from '../../supabase/functions/_shared/options/strategy';
import type { FnoQuote } from '../lib/fno/api';

// These modules use Deno globals, so they are loaded by path and kept out of the app's type check.
interface ServerModules {
  exchangeQuoteFrom(inst: FnoInstrument, options: Snapshot | null, futures: Snapshot | null, now: number): FnoQuote;
  loadQuote(inst: FnoInstrument): Promise<FnoQuote>;
  marketOf(quote: FnoQuote, nowMs?: number): MarketInputs;
  settlementCloses(): CloseLookup;
  commodityContractId(symbol: string, leg: LegSpec, expiry: string): string;
  createStocksAdapter(): SourceAdapter;
}
const { exchangeQuoteFrom, loadQuote, marketOf, settlementCloses, commodityContractId, createStocksAdapter } = Object.assign({}, ...Object.values(
  import.meta.glob(['../../supabase/functions/_shared/options/{exchangeQuote,quote}.ts', '../../supabase/functions/_shared/fno/stocksAdapter.ts'], { eager: true }),
)) as ServerModules;

const GOLD = findInstrument('GOLD')!, NATURALGAS = findInstrument('NATURALGAS')!, GOLDPETAL = findInstrument('GOLDPETAL')!;
const now = Date.parse('2026-12-24T11:00:00+05:30'); // Thu, NSE and MCX both open
const traded = new Date(now - 5_000).toISOString();

const row = (symbol: string, expiry: string, ltp: number | null, lotSize: number, strike: number | null = null, optionType: 'CE' | 'PE' | null = null): Contract => ({
  id: `${symbol}${expiry}${strike ?? 'FUT'}${optionType ?? ''}`, underlying: symbol, expiry, kind: strike === null ? 'futures' : 'options', strike, optionType, ltp,
  previousClose: null, change: null, changePercent: null, bid: null, ask: null, volume: null, oi: null, oiChange: null, iv: null, lotSize,
  exchangeAt: traded, ingestedAt: traded, source: 'upstream-api', quality: 'validated',
});
const snap = (symbol: string, kind: 'options' | 'futures', spot: number, contracts: Contract[], allExpiries?: string[]): Snapshot => ({
  source: 'upstream-api', kind, exchangeAt: traded, ingestedAt: traded, contracts, allExpiries, quality: 'validated', rejectedRows: 0,
  underlying: { exchange: 'MCX', symbol, name: symbol, category: 'commodity', lastPrice: spot, marketStatus: 'unknown', lastSuccessfulUpdate: traded, lastTradeAt: traded },
});

const goldOptions = snap('GOLD', 'options', 124272, [
  row('GOLD', '2026-12-31', 1635.5, 100, 124000, 'CE'), row('GOLD', '2026-12-31', 1372, 100, 124000, 'PE'),
  row('GOLD', '2026-12-31', 1374.5, 100, 124500, 'CE'), row('GOLD', '2026-12-31', null, 100, 125000, 'CE'),
], ['2026-12-31', '2027-01-29']);
const goldFutures = snap('GOLD', 'futures', 124272, [row('GOLD', '2027-02-05', 124272, 100)]);
const gold = exchangeQuoteFrom(GOLD, goldOptions, goldFutures, now);
const call = (strike: number, side: 'buy' | 'sell' = 'buy'): LegSpec => ({ kind: 'option', optionType: 'CE', strike, side, lots: 1 });
const future: LegSpec = { kind: 'future', side: 'buy', lots: 1 };
const account = createFnoAccount(5_000_000);

describe('MCX server quote', () => {
  it('takes price, expiries, lots and strike step from the exchange', () => {
    expect(gold).toMatchObject({ spot: 124272, expiries: ['2026-12-31', '2027-01-29'], futuresExpiries: ['2027-02-05'], lotSize: 100, strikeStep: 500, asOf: Date.parse(traded), marketOpen: true });
    expect(gold.lotSizesByExpiry).toEqual({ '2026-12-31': 100, '2027-01-29': 100, '2027-02-05': 100 });
  });

  it('prices every contract at the last price the chain shows', () => {
    expect(priceLeg(call(124000), GOLD, '2026-12-31', marketOf(gold, now))).toBe(1635.5);
    expect(priceLeg(future, GOLD, '2027-02-05', marketOf(gold, now))).toBe(124272);
  });

  it('gives a future its own price, not the option underlying that belongs to the next month', () => {
    const q = exchangeQuoteFrom(NATURALGAS, snap('NATURALGAS', 'options', 295.7, [row('NATURALGAS', '2027-01-21', 27, 1250, 295, 'CE')], ['2027-01-21']), snap('NATURALGAS', 'futures', 295.7, [row('NATURALGAS', '2026-12-28', 327, 1250)]), now);
    expect(q.spot).toBe(295.7);
    expect(priceLeg(future, NATURALGAS, '2026-12-28', marketOf(q, now))).toBe(327);
  });

  it('serves commodities that only have futures, with the exchange lot size', () => {
    const q = exchangeQuoteFrom(GOLDPETAL, null, snap('GOLDPETAL', 'futures', 12437, [row('GOLDPETAL', '2026-12-31', 12437, 1), row('GOLDPETAL', '2027-01-29', 12540, 1)]), now);
    expect(q).toMatchObject({ spot: 12437, expiries: [], futuresExpiries: ['2026-12-31', '2027-01-29'], lotSize: 1 });
    expect(GOLDPETAL.lotSize).toBe(1);
  });

  it('drops contracts that have expired and has no quote without a price', () => {
    expect(exchangeQuoteFrom(GOLD, goldOptions, goldFutures, Date.parse('2027-01-02T11:00:00+05:30')).expiries).toEqual(['2027-01-29']);
    expect(() => exchangeQuoteFrom(GOLD, null, snap('GOLD', 'futures', 0, [row('GOLD', '2027-02-05', null, 100)]), now)).toThrow('no_spot');
  });

  it('matches the chain estimate on a listed month the feed has no strikes for', () => {
    // The app prices this month from the same exchange underlying and default volatility.
    const shown = analyticalProvider.computeChain(GOLD, '2027-01-29', snapshotMarket({ spot: 124272, prevClose: null, iv: GOLD.fallbackIv, asOf: now, pricedAt: now, optionTick: GOLD.tickSize }), 1);
    const strike = shown[1].strike;
    expect(hasContractPrice(call(strike), '2027-01-29', marketOf(gold, now))).toBe(true);
    expect(priceLeg(call(strike), GOLD, '2027-01-29', marketOf(gold, now))).toBe(shown[1].ce.ltp);
  });

  it('marks positions in the app at the price the server would fill at', () => {
    expect(priceLeg(call(124000), GOLD, '2026-12-31', snapshotMarket(gold))).toBe(1635.5);
  });

  it('never invents a price for a contract the exchange did not price', () => {
    const market = marketOf(gold, now);
    expect(hasContractPrice(call(125000), '2026-12-31', market)).toBe(false);
    expect(hasContractPrice(call(126000), '2026-12-31', market)).toBe(false);
    expect(hasContractPrice(future, '2027-01-28', market)).toBe(false); // the old weekday guess
    expect(hasContractPrice(future, '2027-01-28', { listed: undefined })).toBe(true); // other exchanges unchanged
  });

  it('treats every MCX month as monthly, on any weekday', () => {
    expect(isMonthlyExpiry(GOLD, '2027-02-05')).toBe(true);
    expect(isMonthlyExpiry(GOLD, '')).toBe(false);
  });
});

describe('MCX practice orders', () => {
  const ctx = (market = marketOf(gold, now)) => ({ nowMs: market.nowMs, market: () => market, marginPct: 0.12 });
  const limitInput = (leg: LegSpec, limitPrice: number, market = marketOf(gold, now)) => ({ id: crypto.randomUUID(), inst: GOLD, expiry: '2026-12-31', leg, limitPrice, timeInForce: 'DAY' as const, market });

  it('fills a marketable limit at the exchange price', () => {
    const r = placeLimitOrder(account, [], limitInput(call(124000), 1700), ctx());
    expect(r.orders[0]).toMatchObject({ status: 'filled', executed_price: 1635.5 });
    expect(r.account.positions[0]).toMatchObject({ expiry: '2026-12-31', lotSize: 100, entrySpot: 124272 });
  });

  it('keeps a limit waiting while the exchange sends no price, then fills it', () => {
    const waiting = placeLimitOrder(account, [], limitInput(call(125000), 1200), ctx());
    expect(waiting.orders[0].status).toBe('open');
    const priced = exchangeQuoteFrom(GOLD, snap('GOLD', 'options', 124272, [row('GOLD', '2026-12-31', 1157, 100, 125000, 'CE')], ['2026-12-31']), null, now + 60_000);
    expect(runOrderBook(waiting.account, waiting.orders, ctx(marketOf(priced, now + 60_000))).orders[0]).toMatchObject({ status: 'filled', executed_price: 1157 });
  });

  it('keeps working after the stock market closes, until 23:55 in the American winter', () => {
    const at = (time: string, ltp = 1157) => { const ms = Date.parse(`2026-12-24T${time}:00+05:30`); return { ms, market: marketOf(exchangeQuoteFrom(GOLD, snap('GOLD', 'options', 124272, [row('GOLD', '2026-12-31', ltp, 100, 125000, 'CE')], ['2026-12-31']), null, ms), ms) }; };
    const evening = at('19:00', 1300);
    const waiting = placeLimitOrder(account, [], { ...limitInput(call(125000), 1200, evening.market) }, ctx(evening.market));
    expect(waiting.orders[0]).toMatchObject({ status: 'open', trading_day: '2026-12-24' });
    expect(runOrderBook(waiting.account, waiting.orders, ctx(at('21:00').market)).orders[0]).toMatchObject({ status: 'filled', executed_price: 1157 });
    expect(runOrderBook(waiting.account, waiting.orders, ctx(at('23:54', 1300).market)).orders[0]).toMatchObject({ status: 'open' });
    expect(runOrderBook(waiting.account, waiting.orders, ctx(at('23:55').market)).orders[0]).toMatchObject({ status: 'cancelled', cancel_reason: 'day_expired' });
    expect(placeLimitOrder(account, [], limitInput(call(125000), 1200, at('23:57').market), ctx(at('23:57').market)).orders[0]).toMatchObject({ status: 'pending', trading_day: '2026-12-28' });
    const placed = placeBracketOrder(account, [], { entryOrderId: crypto.randomUUID(), positionId: crypto.randomUUID(), inst: GOLD, expiry: '2026-12-31', leg: call(125000), stopLoss: 1100, target: 2000, market: at('20:00').market }, ctx(at('20:00').market));
    expect(runOrderBook(placed.account, placed.orders, ctx(at('22:00', 1050).market)).account.history[0]).toMatchObject({ reason: 'stop_loss', exitPrices: [1050] });
  });

  it('does not trigger a stop-loss on a missing price', () => {
    const placed = placeBracketOrder(account, [], { entryOrderId: crypto.randomUUID(), positionId: crypto.randomUUID(), inst: GOLD, expiry: '2026-12-31', leg: call(124000), stopLoss: 1300, target: 2200, market: marketOf(gold, now) }, ctx());
    const at = (ltp: number | null) => marketOf(exchangeQuoteFrom(GOLD, snap('GOLD', 'options', 123000, [row('GOLD', '2026-12-31', ltp, 100, 124000, 'CE'), row('GOLD', '2026-12-31', 900, 100, 124500, 'CE')], ['2026-12-31']), null, now + 60_000), now + 60_000);
    expect(runOrderBook(placed.account, placed.orders, ctx(at(null))).account.positions).toHaveLength(1);
    const stopped = runOrderBook(placed.account, placed.orders, ctx(at(1150)));
    expect(stopped.account.positions).toHaveLength(0);
    expect(stopped.account.history[0]).toMatchObject({ reason: 'stop_loss', exitPrices: [1150] });
  });
});

describe('MCX feed calls', () => {
  const calls: string[] = [], bodies: string[] = [];
  let routes: [RegExp, unknown][] = [];
  const day = (ymd: string, close: number) => [Date.parse(`${ymd}T00:00:00+05:30`) / 1000, close, close, close, close, 1];
  beforeEach(() => {
    calls.length = bodies.length = 0;
    vi.stubGlobal('fetch', async (url: string | URL, init?: RequestInit) => {
      calls.push(String(url));
      if (init?.body) bodies.push(String(init.body));
      if (new Headers(init?.headers).has('Authorization')) return new Response('{"errorCode":401}', { status: 401 });
      const hit = routes.find(([pattern]) => pattern.test(String(url)));
      return new Response(JSON.stringify(hit ? hit[1] : { error: 'not found' }), { status: hit ? 200 : 503, headers: { 'Content-Type': 'application/json' } });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('builds the exchange contract ids', () => {
    expect(commodityContractId('GOLD', future, '2027-02-05')).toBe('MCX_GOLD05FEB27FUT');
    expect(commodityContractId('COPPER', call(1150), '2027-01-21')).toBe('MCX_COPPER21JAN271150CE');
  });

  it('reports the quote as unavailable when the feed is down, without trying another source', async () => {
    routes = [];
    await expect(loadQuote(findInstrument('SILVER')!)).rejects.toThrow();
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.some(url => /yahoo/i.test(url))).toBe(false);
  });

  it('asks for a future by its exchange number, without the saved login', async () => {
    routes = [
      [/option_chain\/derivatives/, { livePrice: { ltp: 295.7, lastTradeTime: 1798050299 }, futureDtos: [{ growwContractId: 'x', contract: 'MCX_NATURALGAS28DEC26FUT', expiry: '2026-12-28', token: '578249', livePrice: null }] }],
      [/latest_prices_batch/, { 578249: { ltp: 327, close: 332, dayChange: -5, lastTradeTime: 1798050299 } }],
    ];
    const adapter = createStocksAdapter(), instrument = { symbol: 'NATURALGAS', name: 'Natural Gas', category: 'commodity' as const, enabled: true };
    const [result] = await Promise.all([adapter.fetch(instrument, 'futures', traded), adapter.fetch(instrument, 'options', traded).catch(() => null)]);
    expect(calls.filter(url => /option_chain\/derivatives/.test(url))).toHaveLength(1); // one download for both
    expect(bodies).toContain('["578249"]');
    expect(result.contracts.map(c => [c.expiry, c.ltp, c.change])).toEqual([['2026-12-28', 327, -5]]);
    expect(result.underlying.lastTradeAt).toBe(new Date(1798050299_000).toISOString());
  });

  it('settles an option on the future it is written on, once that session is over', async () => {
    routes = [
      [/product\/searchId\/mcx_gold31dec26124000ce/, { contractDetails: { token: 579121, equityType: 'OPTION' }, underlyingDetails: { contractId: 'MCX_GOLD05FEB27FUT', token: 559933 } }],
      [/COMMODITY\/559933/, { candles: [day('2026-12-30', 124800), day('2026-12-31', 125100), day('2027-01-01', 126000)] }],
    ];
    const open = openFnoPosition(account, { id: crypto.randomUUID(), inst: GOLD, expiry: '2026-12-31', legs: [{ ...call(124000), id: 'l', entryPrice: 1635.5 }], market: marketOf(gold, now) });
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(Date.parse('2026-12-31T18:00:00+05:30')); // NSE closed, MCX still trading
      expect((await settleAccount(open, [], Date.now(), settlementCloses())).account.positions).toHaveLength(1);
      vi.setSystemTime(Date.parse('2027-01-01T08:00:00+05:30'));
      const done = await settleAccount(open, [], Date.now(), settlementCloses());
      expect(done.account.positions).toHaveLength(0);
      expect(done.account.history[0].exitPrices).toEqual([1100]);
      expect(done.trades[0].settle_spot).toBe(125100);
    } finally { vi.useRealTimers(); }
  });
});
