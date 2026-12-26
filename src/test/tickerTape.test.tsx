import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  plan: 'trader', region: 'IN', watchlist: [] as object[], nseOpen: true,
  stocks: {} as Record<string, object>, coins: {} as Record<string, object>, asked: [] as string[][], indices: vi.fn(), yahoo: vi.fn(), stream: vi.fn(),
}));
vi.mock('@/hooks/useSubscription', () => ({ useSubscription: () => ({ plan: m.plan }) }));
vi.mock('@/hooks/useSupabaseAccessToken', () => ({ useSupabaseAccessToken: () => null }));
vi.mock('@/hooks/useLiveCadence', () => ({ useLiveCadence: () => ({ advanced: true }) }));
vi.mock('@/hooks/useLivePrice', () => ({
  useLiveStockPrices: (entries: { key: string }[]) => { m.asked.push(entries.map(e => e.key)); return m.stocks; },
  useLiveCryptoPrices: () => m.coins,
}));
vi.mock('@/stores/tradingStore', () => ({ useTradingStore: (pick: (s: object) => unknown) => pick({ marketRegion: m.region, watchlist: m.watchlist }) }));
vi.mock('@/lib/stocks/marketClient', () => ({ getIndicesBatch: m.indices }));
vi.mock('@/lib/stocks/indicesStream', async original => ({ ...await original<object>(), openIndicesStream: m.stream }));
vi.mock('@/lib/yahooFinance', () => ({ fetchYahooFinanceData: m.yahoo }));
vi.mock('@/lib/exchangeRate', async original => ({ ...await original<object>(), getUsdToInrRate: async () => 85.5, getActiveCurrency: () => (m.region === 'US' ? 'USD' : 'INR'), subscribeToRate: () => () => {} }));
vi.mock('../../supabase/functions/_shared/tradingCalendar', async original => ({ ...await original<object>(), isStockSessionOpen: () => m.nseOpen }));
vi.mock('@/lib/symbolDirectory', async original => ({
  ...await original<object>(), getSymbolDirectory: async () => ({ TCS: 'TCS.NS' }),
  searchListings: (q: string) => [{ symbol: 'TCS', name: 'Tata Consultancy', yahooSymbol: 'TCS.NS' }, { symbol: 'NIFTY', name: 'Nifty', yahooSymbol: '^NSEI' }].filter(s => s.symbol.startsWith(q)),
}));
vi.mock('@/components/tools/ToolLayout', () => ({ default: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
vi.mock('@/components/settings/NotificationsMarketsSection', () => ({
  SwitchRow: ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) => <button role="switch" aria-label={label} aria-checked={checked} onClick={() => onChange(!checked)} />,
}));

import MarketIndices, { MarketTicker } from '@/components/MarketIndices';
import { tickerPrice, type TickerItem } from '@/hooks/useTickerItems';
import { findTickerSymbols } from '@/lib/tickerSearch';
import TickerTapePage from '@/pages/tools/TickerTapePage';
import { DEFAULT_TICKER, MAX_OWN_SYMBOLS, setTicker, tickerIndices, tickerPace, tickerPrefs, toggleOwnSymbol, type OwnSymbol } from '@/lib/tickerTape';

// jsdom has none, and the slider measures its grip.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

const share = (symbol: string): OwnSymbol => ({ market: 'stock', symbol, name: symbol, yahoo: `${symbol}.NS` });
const btc: OwnSymbol = { market: 'crypto', symbol: 'BTCUSDT', name: 'BTC/USDT' };
const saved = () => JSON.parse(localStorage.getItem('app_ticker_tape:v3')!);
const show = async (node: ReactNode) => { const view = render(<MemoryRouter>{node}</MemoryRouter>); await act(async () => {}); return view; };
/** The names and prices of the strip, without the second copy that closes the loop. */
const strip = () => within(screen.getByRole('group', { name: 'Market ticker' })).getAllByRole('button').map(b => b.textContent);

beforeEach(() => {
  localStorage.clear();
  Object.assign(m, { plan: 'trader', region: 'IN', watchlist: [], nseOpen: false, stocks: {}, coins: {}, asked: [] });
  setTicker(DEFAULT_TICKER);
  m.indices.mockReset().mockImplementation(async (_: string[], exchange: string) => ({ missing: [], indices: exchange === 'NSE' ? { NIFTY: { ltp: 25_000.4, close: 25_000, dayChangePerc: 0.5 } } : { SENSEX: { ltp: 82_000, close: 82_820, dayChangePerc: null } } }));
  m.yahoo.mockReset().mockResolvedValue({ regularMarketPrice: 4_000, previousClose: 4_000, candles: [] });
  m.stream.mockReset().mockReturnValue({ close: vi.fn(), ready: () => true });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('ticker settings', () => {
  it('takes over what an earlier version saved', () => {
    const prefs = tickerPrefs({ enabled: false, symbols: ['^BSESN', 'GONE'], includeWatchlist: true, speedSeconds: 180 });
    expect(prefs).toEqual({ ...DEFAULT_TICKER, enabled: false, indices: ['^BSESN'], includeWatchlist: true, speed: 1 });
    expect(tickerPrefs({ speedSeconds: 60 }).speed).toBe(DEFAULT_TICKER.speed);
  });
  it('keeps an empty choice and repairs broken values', () => {
    expect(tickerPrefs({ indices: [] }).indices).toEqual([]);
    expect(tickerPrefs({ speed: 99, size: 'huge', own: [null, {}, { market: 'stock', symbol: 'X', name: 'X' }, btc, btc] })).toEqual({ ...DEFAULT_TICKER, own: [btc] });
    expect(tickerPrefs('nonsense')).toEqual(DEFAULT_TICKER);
  });
  it('allows twelve symbols of your own, on Pro and Elite only', () => {
    expect(toggleOwnSymbol('starter_plus', btc)?.upgrade).toBe(true);
    for (let i = 0; i < MAX_OWN_SYMBOLS; i++) expect(toggleOwnSymbol(i % 2 ? 'trader' : 'pro', share(`S${i}`))).toBeNull();
    expect(MAX_OWN_SYMBOLS).toBe(12);
    expect(toggleOwnSymbol('pro', btc)).toMatchObject({ upgrade: false });
    expect(toggleOwnSymbol('pro', share('S3'))).toBeNull(); // removing always works
    expect(toggleOwnSymbol('pro', btc)).toBeNull();
    expect(saved().own.map((o: OwnSymbol) => o.symbol)).toEqual(['S0', 'S1', 'S2', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9', 'S10', 'S11', 'BTCUSDT']);
  });
  it('offers each market its own indices', () => {
    expect(tickerIndices('IN').some(i => i.group === 'us')).toBe(false);
    expect(tickerIndices('US').map(i => i.symbol)).toEqual(['^GSPC', '^IXIC', '^DJI', '^RUT', '^VIX', 'GC=F', 'SI=F']);
  });
});

describe('ticker strip', () => {
  it('shows your symbols first, then indices, metals per gram in rupees and the watchlist once', async () => {
    m.stocks = { TCS: { price: 3_100, changePct: 1.234 } };
    m.coins = { BTCUSDT: { price: 100_000, changePct: -2 } };
    m.watchlist = [{ symbol: 'TCS', yahooSymbol: 'TCS.NS', price: 3_100, changePercent: 1.2 }, { symbol: 'INFY', yahooSymbol: 'INFY.NS', price: 1_500, changePercent: 0 }];
    setTicker({ own: [share('TCS'), btc], indices: ['^NSEI', '^BSESN', '^NSEBANK', 'GC=F'], includeWatchlist: true });
    await show(<MarketIndices />);
    expect(strip()).toEqual([
      'TCS₹3,100.00+1.23%', 'BTC₹85,50,000.00-2.00%', 'NIFTY 5025,000.40+0.50%', 'SENSEX82,000.00-0.99%',
      'BANK NIFTY—', 'GOLD /g₹10,995.56' + '0.00%', 'INFY₹1,500.00' + '0.00%',
    ]);
  });
  it('names gold per ounce where it is priced per ounce', async () => {
    m.region = 'US';
    setTicker({ indices: ['^GSPC', 'GC=F'] });
    await show(<MarketIndices />);
    expect(strip()).toEqual(['S&P 5004,000.000.00%', 'GOLD /oz$4,000.000.00%']);
    expect(m.stream).not.toHaveBeenCalled();
  });
  it('neither shows nor asks for your symbols without Pro, and keeps them for later', async () => {
    m.plan = 'starter_plus';
    m.stocks = { TCS: { price: 3_100, changePct: 1 } };
    setTicker({ own: [share('TCS')], indices: ['^NSEI'] });
    await show(<MarketIndices />);
    expect(strip()).toHaveLength(1);
    expect(m.asked.flat()).toEqual([]);
    expect(saved().own).toHaveLength(1);
  });
  it('opens no connection while it is switched off', async () => {
    setTicker({ enabled: false });
    const { container } = await show(<MarketIndices />);
    expect(container).toBeEmptyDOMElement();
    expect([m.stream, m.indices, m.yahoo].map(f => f.mock.calls.length)).toEqual([0, 0, 0]);
  });
  it('moves only the decimals of NIFTY, on paid plans while NSE is open', async () => {
    setTicker({ indices: ['^NSEI', '^BSESN'] });
    m.nseOpen = true;
    vi.spyOn(Math, 'random').mockReturnValue(0.999);
    await show(<MarketIndices />);
    expect(strip()).toEqual(['NIFTY 5025,000.95+0.50%', 'SENSEX82,000.00-0.99%']);
    cleanup();
    m.plan = 'starter_plus';
    await show(<MarketIndices />);
    expect(strip()[0]).toBe('NIFTY 5025,000.40+0.50%');
    vi.restoreAllMocks();
  });
  it('gives small coins enough decimals', () => {
    expect(tickerPrice('USD')(0.001)).toBe('₹0.0855');
    expect(tickerPrice('USD')(1)).toBe('₹85.50');
  });

  const item = (key: string): TickerItem => ({ key, name: key, price: 1, changePct: 1, format: String, to: '/' });
  it.each([2, 20])('runs at the chosen pace with %i symbols', count => {
    let now = 0, queue: { at: number; run: () => void }[] = [];
    vi.stubGlobal('IntersectionObserver', undefined);
    delete (window as { IntersectionObserver?: unknown }).IntersectionObserver;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.spyOn(window, 'setTimeout').mockImplementation(((run: () => void, ms: number) => queue.push({ at: now + Math.max(1, ms), run })) as never);
    vi.stubGlobal('requestAnimationFrame', (run: (t: number) => void) => queue.push({ at: now + 8, run: () => run(now) }));
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(count * 100);
    render(<MarketTicker items={Array.from({ length: count }, (_, i) => item(`S${i}`))} pace={tickerPace(3)} />);
    let moved = 0, before = 0;
    for (let turn = 0; now < 5_000 && queue.length && turn < 10_000; turn++) {
      queue.sort((a, b) => a.at - b.at);
      const next = queue.shift()!;
      now = next.at; next.run();
      const at = screen.getByRole('group', { name: 'Market ticker' }).scrollLeft;
      moved += at >= before ? at - before : at + count * 100 - before;
      before = at;
    }
    queue = [];
    expect(moved / 5).toBeGreaterThan(24);
    expect(moved / 5).toBeLessThan(28);
    vi.restoreAllMocks();
  });
  it('stands still and shows every symbol once without auto-scroll', () => {
    const raf = vi.fn();
    vi.stubGlobal('requestAnimationFrame', raf);
    render(<MarketTicker items={[item('A'), item('B')]} pace={0} />);
    expect(screen.getAllByText('A')).toHaveLength(1);
    expect(raf).not.toHaveBeenCalled();
  });
});

describe('ticker page', () => {
  it('puts a coin before stocks when its code is typed, and leaves indices to their switches', () => {
    expect(findTickerSymbols('btc')[0]).toMatchObject({ market: 'crypto', symbol: 'BTCUSDT' });
    expect(findTickerSymbols('TCS')).toEqual([{ market: 'stock', symbol: 'TCS', name: 'Tata Consultancy', yahoo: 'TCS.NS' }]);
    expect(findTickerSymbols('NIFTY')).toEqual([]);
    expect(findTickerSymbols('  ')).toEqual([]);
  });
  it('adds a searched stock, moves it with the keyboard and removes it', async () => {
    setTicker({ own: [btc] });
    await show(<TickerTapePage />);
    expect(screen.getByLabelText('1 of 12 used')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add symbol' }));
    fireEvent.change(await screen.findByLabelText('Search stocks and coins'), { target: { value: 'tcs' } });
    fireEvent.click(await screen.findByRole('button', { name: 'TCS, Tata Consultancy' }));
    expect(screen.getByRole('button', { name: 'TCS, Tata Consultancy' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.keyDown(await screen.findByRole('button', { name: /^Move TCS/ }), { key: 'ArrowUp' });
    expect(saved().own.map((o: OwnSymbol) => o.symbol)).toEqual(['TCS', 'BTCUSDT']);
    fireEvent.click(screen.getByRole('button', { name: 'Remove BTC' }));
    expect(saved().own.map((o: OwnSymbol) => o.symbol)).toEqual(['TCS']);
  });
  it('shows the plans instead of the list to everybody else; the indices stay free', async () => {
    m.plan = 'starter';
    await show(<TickerTapePage />);
    expect(screen.getByRole('link', { name: 'See plans' })).toHaveAttribute('href', '/credits');
    expect(screen.queryByRole('button', { name: /Add/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'FINNIFTY' }));
    expect(saved().indices).toContain('^CNXFIN');
  });
  it('says so when nothing is selected, and hides the rest while the strip is off', async () => {
    setTicker({ indices: [] });
    await show(<TickerTapePage />);
    expect(screen.getByText(/Nothing is selected/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: 'Show ticker tape' }));
    expect(screen.queryByText('Your symbols')).toBeNull();
    expect(saved().enabled).toBe(false);
  });
});
