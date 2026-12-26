import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readLists } from '@/lib/watchlists';
import { loadFavorites, saveFavorites } from '@/lib/cryptoWatchlist';

const h = vi.hoisted(() => ({ auth: { user: { id: 'u1' }, isGuest: false }, plan: 'pro', toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('sonner', () => ({ toast: h.toast }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => h.auth }));
vi.mock('@/hooks/useSubscription', () => ({ useSubscription: () => ({ plan: h.plan }), currentPlan: () => h.plan }));
vi.mock('@/stores/tradingStore', () => ({ useTradingStore: (pick: (s: object) => unknown) => pick({ watchlist: [], watchlistLoaded: true, loadUserWatchlist: vi.fn() }) }));
import WatchlistTabs from '@/components/watchlist/WatchlistTabs';
import WatchlistStar from '@/components/home/WatchlistStar';

beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); h.plan = 'pro'; saveFavorites(['BTCUSDT']); });
afterEach(cleanup);
const page = () => render(<><WatchlistTabs market="crypto" /><WatchlistStar symbol="SOLUSDT" name="Solana" crypto /></>);

it('Pro: a star adds to the list that is open, and each list keeps its own symbols', async () => {
  page();
  fireEvent.click(screen.getByRole('button', { name: 'New watchlist' }));
  fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Layer 1' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(screen.getByRole('tab', { name: 'Layer 1' })).toHaveAttribute('aria-selected', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'Add Solana to watchlist' }));
  expect(await screen.findByRole('button', { name: 'Remove Solana from watchlist' })).toBeInTheDocument();
  expect(readLists('crypto').lists[0].items).toEqual(['SOLUSDT']);
  expect(loadFavorites()).toEqual(['BTCUSDT']);
  fireEvent.click(screen.getByRole('tab', { name: 'Watchlist 1' }));
  expect(screen.getByRole('button', { name: 'Add Solana to watchlist' })).toBeInTheDocument();
});

it('Free: no second list, and the sixth symbol is refused with a way to upgrade', async () => {
  h.plan = 'starter';
  saveFavorites(['A', 'B', 'C', 'D', 'E']);
  page();
  fireEvent.click(screen.getByRole('button', { name: 'New watchlist' }));
  expect(screen.queryByLabelText('Name')).toBeNull();
  expect(h.toast.error).toHaveBeenLastCalledWith('More than one watchlist is part of Pro and Elite.', expect.objectContaining({ action: expect.anything() }));
  fireEvent.click(screen.getByRole('button', { name: 'Add Solana to watchlist' }));
  await vi.waitFor(() => expect(h.toast.error).toHaveBeenLastCalledWith(expect.stringContaining('5 symbols'), expect.anything()));
  expect(loadFavorites()).toHaveLength(5);
});
