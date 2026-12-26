import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBasket, readBaskets } from '@/lib/fno/savedBaskets';
import type { BasketLeg } from '@/lib/fno/basket';

const h = vi.hoisted(() => ({ auth: { user: { id: 'u1' }, isGuest: false }, plan: 'pro', open: vi.fn(), placeLimit: vi.fn(), marketOpen: true, toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('sonner', () => ({ toast: h.toast }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => h.auth }));
vi.mock('@/hooks/useSubscription', () => ({ useSubscription: () => ({ plan: h.plan }), currentPlan: () => h.plan, PLAN_LIMITS: {} }));
vi.mock('@/components/tools/ToolLayout', () => ({ default: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
vi.mock('@/components/fno/BasketSearch', () => ({ default: () => null }));
vi.mock('@/lib/fno/api', async original => ({ ...await original<object>(), useFnoAccount: () => ({ data: undefined, open: { mutateAsync: h.open }, placeLimit: { mutateAsync: h.placeLimit } }), useFnoQuotes: () => new Map() }));
vi.mock('@/lib/fno/contractPrices', () => ({ useContractPrices: () => () => ({ ltp: 120, changePercent: 1 }) }));
vi.mock('@/lib/fno/spanMargin', async original => ({ ...await original<object>(), useSpanMargin: () => ({ data: undefined, isFetching: false }) }));
vi.mock('@/lib/fno/session', () => ({ sessionOpenFor: () => h.marketOpen }));
vi.mock('@/hooks/useLivePrice', () => ({ useLiveStockPrices: () => ({}) }));
vi.mock('@/hooks/useUnifiedFnoCash', () => ({ useUnifiedFnoCash: () => 10_000_000 }));
import BasketsPage from '@/pages/tools/BasketsPage';

const leg = (id: string, patch: Partial<BasketLeg> = {}): BasketLeg => ({ id, symbol: 'NIFTY', expiry: '2099-12-29', kind: 'option', optionType: 'CE', strike: 25300, side: 'buy', lots: 1, orderType: 'market', validity: 'DAY', snapPrice: 100, ...patch });
const page = () => render(<MemoryRouter><BasketsPage /></MemoryRouter>);
const swipe = () => fireEvent.keyDown(screen.getByRole('button', { name: /^Swipe to/ }), { key: 'Enter' });
beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); h.plan = 'pro'; h.marketOpen = true; h.open.mockResolvedValue({}); h.placeLimit.mockResolvedValue({}); });
afterEach(cleanup);

describe('Basket Orders', () => {
  it('asks for a name, saves the basket and opens it', async () => {
    page();
    fireEvent.click(screen.getByRole('button', { name: 'Create basket' }));
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Expiry day' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(readBaskets()).toMatchObject([{ name: 'Expiry day', legs: [] }]);
    expect(await screen.findByText('No orders yet')).toBeInTheDocument();
  });

  it('free accounts see their baskets but cannot open or send them', () => {
    h.plan = 'starter';
    createBasket('Old basket', [leg('a')]);
    page();
    expect(screen.getByText('Your baskets are kept')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Old basket.*1\/10 legs/ })).toBeDisabled();
  });

  it('sends every leg once; after an error a second swipe places only what is left', async () => {
    createBasket('Pair', [leg('a'), leg('b', { optionType: 'PE' })]);
    h.open.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('No price right now.')).mockResolvedValue({});
    page();
    fireEvent.click(screen.getByRole('button', { name: /Pair.*legs/ }));
    await screen.findByRole('dialog');
    swipe();
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith('1 of 2 orders placed. No price right now.'));
    expect(screen.getByText('Placed')).toBeInTheDocument();
    swipe();
    await waitFor(() => expect(h.toast.success).toHaveBeenCalledWith('1 order sent'));
    expect(h.open.mock.calls.map(([order]) => order.legs[0].optionType)).toEqual(['CE', 'PE', 'PE']);
    // The basket is kept for the next time.
    expect(readBaskets()[0].legs).toHaveLength(2);
  });

  it('queues orders while the market is closed', async () => {
    h.marketOpen = false;
    createBasket('Night', [leg('a')]);
    page();
    fireEvent.click(screen.getByRole('button', { name: /Night.*legs/ }));
    await screen.findByRole('dialog');
    swipe();
    await waitFor(() => expect(h.placeLimit).toHaveBeenCalledWith(expect.objectContaining({ amo: true, timeInForce: 'DAY' })));
    expect(h.open).not.toHaveBeenCalled();
  });

  it('changes the side and does not send expired contracts', async () => {
    createBasket('Mixed', [leg('a'), leg('b', { expiry: '2020-01-02' })]);
    page();
    fireEvent.click(screen.getByRole('button', { name: /Mixed.*1 expired/ }));
    const sheet = await screen.findByRole('dialog');
    expect(screen.getByRole('button', { name: 'Remove expired contracts first' })).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Remove' }));
    expect(readBaskets()[0].legs).toHaveLength(1);
    fireEvent.click(within(sheet).getByRole('button', { name: 'Change to sell' }));
    expect(readBaskets()[0].legs[0].side).toBe('sell');
  });
});
