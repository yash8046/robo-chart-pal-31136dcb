import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { FnoContractItem } from '@/lib/fno/explore';

const h = vi.hoisted(() => ({ invoke: vi.fn(), chain: vi.fn(), futures: vi.fn() }));
const quote = { status: 'available' as const, quote: { symbol: 'NIFTY', spot: 25280, strikeStep: 50, expiries: ['2098-12-29', '2099-01-05'], futuresExpiries: ['2098-12-29'] } };
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke: h.invoke } } }));
vi.mock('@/lib/fno/api', () => ({ useFnoQuote: (symbol: string) => ({ data: symbol === 'NIFTY' ? quote : undefined, isLoading: false }), fmtExpiry: (e: string) => e }));
vi.mock('@/lib/fno/liveChain', () => ({ fetchFullChain: h.chain, fetchFutures: h.futures }));
vi.mock('@/hooks/useWatchlist', () => ({ useWatchlist: () => ({ has: () => false, toggle: vi.fn() }) }));
vi.mock('@/components/StockLogo', () => ({ default: () => null }));
import FnoSearch from '@/components/fno/FnoSearch';
import FnoSearchSheet from '@/components/fno/FnoSearchSheet';
import { activeInstruments } from '../../supabase/functions/_shared/options/instruments';

const option = (strike: number, optionType: 'CE' | 'PE', expiry: string) => ({ id: `NIFTY-${expiry}-${strike}${optionType}`, expiry, strike, optionType, ltp: 100, changePercent: 1 });
const answer = (contracts: object[]) => ({ status: 'available', snapshot: { contracts } });
beforeEach(() => {
  vi.clearAllMocks();
  h.chain.mockImplementation(async (_symbol: string, expiry: string) => answer([25250, 25300, 25350, 25500].flatMap(s => [option(s, 'CE', expiry), option(s, 'PE', expiry)])));
  h.futures.mockResolvedValue(answer([{ id: 'NIFTY98DECFUT', expiry: '2098-12-29', strike: null, optionType: null, ltp: 25300, changePercent: 1 }]));
});
afterEach(cleanup);
const show = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } })}>{ui}</QueryClientProvider>);
const type = (text: string) => fireEvent.change(screen.getByLabelText('Search F&O contracts'), { target: { value: text } });

it('still finds real contracts when every search service is down', async () => {
  h.invoke.mockResolvedValue({ data: null, error: new Error('502') });
  const pick = vi.fn();
  show(<FnoSearch instruments={activeInstruments()} onPick={pick} />);
  type('nifty 25500 ce');
  fireEvent.click(await screen.findByText('NIFTY 2098-12-29 25500 Call'));
  expect(pick).toHaveBeenCalledWith(expect.objectContaining<Partial<FnoContractItem>>({ symbol: 'NIFTY', type: 'CE', strike: 25500, contractId: 'NIFTY-2098-12-29-25500CE', ltp: 100 }));
  type('nifty');
  expect(await screen.findByText('NIFTY 2098-12-29 Fut')).toBeInTheDocument();
  expect(await screen.findByText('NIFTY 2098-12-29 25300 Put')).toBeInTheDocument();
});

it('leaves the exchange lists alone while the search service answers', async () => {
  h.invoke.mockResolvedValue({ data: { hits: [{ entityType: 'Option', title: 'NIFTY 29 Dec 25500 Call', symbol: 'NIFTY', exchange: 'NSE', upstreamContractId: 'NIFTY98DEC25500CE' }] }, error: null });
  show(<FnoSearch instruments={activeInstruments()} onPick={vi.fn()} />);
  type('nifty 25500 ce');
  expect(await screen.findByText('NIFTY 2098-12-29 25500 Call')).toBeInTheDocument();
  expect(h.invoke).toHaveBeenCalledWith('market-data', { body: { action: 'search', query: 'nifty 25500 ce', limit: 25 } });
  expect(h.chain).not.toHaveBeenCalled();
  expect(h.futures).not.toHaveBeenCalled();
});

it('says so when nothing at all can be loaded', async () => {
  h.invoke.mockResolvedValue({ data: null, error: new Error('502') });
  h.chain.mockResolvedValue({ status: 'unavailable' });
  h.futures.mockResolvedValue({ status: 'unavailable' });
  show(<FnoSearch instruments={activeInstruments()} onPick={vi.fn()} />);
  type('nifty 25500 ce');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument(), { timeout: 3000 });
});

it('chart and option chain use the same search: a contract opens as contract, an index as symbol', async () => {
  h.invoke.mockResolvedValue({ data: null, error: new Error('502') });
  const symbol = vi.fn(), contract = vi.fn();
  show(<FnoSearchSheet open onOpenChange={vi.fn()} instruments={activeInstruments()} symbol="NIFTY" onSymbol={symbol} onContract={contract} />);
  fireEvent.click(screen.getByText('Nifty Bank'));
  expect(symbol).toHaveBeenCalledWith('BANKNIFTY');
  type('nifty 25500 pe');
  fireEvent.click(await screen.findByText('NIFTY 2098-12-29 25500 Put'));
  expect(contract).toHaveBeenCalledWith(expect.objectContaining({ type: 'PE', strike: 25500 }));
});
