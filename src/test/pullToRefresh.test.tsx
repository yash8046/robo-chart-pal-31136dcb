import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({ getUser: vi.fn(), getSession: vi.fn(), stocks: vi.fn(async () => {}), coins: vi.fn(async () => {}) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { auth: { getUser: mock.getUser, getSession: mock.getSession } } }));
vi.mock('@/stores/tradingStore', () => ({ useTradingStore: { getState: () => ({ loadFromDB: mock.stocks }) } }));
vi.mock('@/stores/cryptoStore', () => ({ useCryptoStore: { getState: () => ({ loadFromDB: mock.coins }) } }));

import GlobalPullToRefresh from '@/components/GlobalPullToRefresh';
import PageTransition from '@/components/PageTransition';
import { currentUser } from '@/lib/currentUser';

afterEach(() => { cleanup(); vi.useRealTimers(); });

const pull = (el: Element, distance: number) => {
  fireEvent.touchStart(el, { touches: [{ clientX: 100, clientY: 200 }] });
  fireEvent.touchMove(el, { touches: [{ clientX: 100, clientY: 200 + distance }] });
  fireEvent.touchEnd(el);
};

it('pulling down renews the data on screen without restarting the app', async () => {
  vi.useFakeTimers();
  const query = vi.fn(async () => 'x'), mounted = vi.fn();
  const Page = () => { useQuery({ queryKey: ['page'], queryFn: query }); useEffect(() => { mounted(); }, []); return <p>page</p>; };
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, refetchOnMount: false } } });
  render(<QueryClientProvider client={client}><GlobalPullToRefresh /><MemoryRouter><PageTransition><Page /></PageTransition></MemoryRouter></QueryClientProvider>);
  await act(async () => { await vi.advanceTimersByTimeAsync(50); });
  expect([query.mock.calls.length, mounted.mock.calls.length]).toEqual([1, 1]);

  pull(screen.getByText('page'), 40); // too short
  await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
  expect(mock.stocks).not.toHaveBeenCalled();

  pull(screen.getByText('page'), 320);
  await act(async () => { await vi.advanceTimersByTimeAsync(100); });
  expect(document.querySelector('.animate-spin')).not.toBeNull();
  await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
  expect([query.mock.calls.length, mounted.mock.calls.length]).toEqual([2, 2]);
  expect([mock.stocks.mock.calls.length, mock.coins.mock.calls.length]).toEqual([1, 1]);
  expect(document.querySelector('.animate-spin')).toBeNull();
});

it('reads the signed-in user from the device instead of asking the server', async () => {
  mock.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } });
  expect((await currentUser())?.id).toBe('u1');
  mock.getSession.mockResolvedValue({ data: { session: null } });
  expect(await currentUser()).toBeNull();
  expect(mock.getUser).not.toHaveBeenCalled();
});
