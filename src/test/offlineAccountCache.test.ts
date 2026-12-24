import { expect, it, vi } from 'vitest';

vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  auth: { getSession: async () => ({ data: { session: null }, error: new Error('Failed to fetch') }) },
} }));
vi.mock('@/lib/localDb/tradingRepo', async (original) => ({
  ...await original<object>(),
  ensureLocalBalance: async () => ({ balance: 10000000, locked_balance: 0, initial_balance: 10000000 }),
  listLocalPositions: async () => [],
  listLocalTrades: async () => [],
}));
import { useTradingStore } from '@/stores/tradingStore';

const trade = { id: 't1', symbol: 'TCS', side: 'buy' as const, price: 10, quantity: 1, total: 10, timestamp: 1 };

it('keeps the cached stock account when a signed-in user is offline', async () => {
  localStorage.removeItem('algoinsight_guest_mode');
  useTradingStore.setState({ balance: 4321, initialBalance: 5000, trades: [trade] });
  await useTradingStore.getState().loadFromDB();
  expect(useTradingStore.getState()).toMatchObject({ balance: 4321, initialBalance: 5000, trades: [trade] });
});

it('still loads the device ledger for guests', async () => {
  localStorage.setItem('algoinsight_guest_mode', '1');
  useTradingStore.setState({ balance: 4321, initialBalance: 5000, trades: [trade] });
  await useTradingStore.getState().loadFromDB();
  expect(useTradingStore.getState()).toMatchObject({ balance: 10000000, initialBalance: 10000000, trades: [] });
});
