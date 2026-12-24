// The cash that stocks, crypto and F&O share: what F&O screens show, and who hears about a change.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFnoAccount } from '../../supabase/functions/_shared/options/ledger';

const m = vi.hoisted(() => ({ ledger: 'cloud' as 'cloud' | 'device', row: { balance: 0, locked_balance: 0 } as { balance: number; locked_balance: number } | null, reads: 0 }));
vi.mock('@/integrations/supabase/client', () => {
  const chain: Record<string, unknown> = {};
  for (const name of ['select', 'eq', 'in', 'order', 'limit']) chain[name] = () => chain;
  chain.maybeSingle = async () => { m.reads++; return { data: m.row, error: null }; };
  chain.then = (done: (v: unknown) => void) => done({ data: [], count: 0, error: null });
  return { supabase: { from: () => chain, rpc: async () => ({ data: null, error: null }), auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) } } };
});
vi.mock('@/lib/localDb/storeAdapter', async orig => ({ ...(await orig<typeof import('@/lib/localDb/storeAdapter')>()), tradingLedger: async () => m.ledger }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/lib/fno/config', () => ({ useFnoSettings: () => ({ enabled: true }) }));

import FnoOrderWatcher from '@/components/fno/FnoOrderWatcher';
import { useUnifiedFnoCash } from '@/hooks/useUnifiedFnoCash';
import { syncSharedCash } from '@/lib/fno/api';
import { useCryptoStore } from '@/stores/cryptoStore';
import { useTradingStore } from '@/stores/tradingStore';

const cash = (balance: number, lockedBalance = 0) => useTradingStore.setState({ balance, lockedBalance });
let version = 100;

beforeEach(() => { m.ledger = 'cloud'; m.reads = 0; });

describe('available cash on F&O screens', () => {
  const shown = (account: Parameters<typeof useUnifiedFnoCash>[0]) => renderHook(() => useUnifiedFnoCash(account)).result.current;

  it('leaves out cash that is held for waiting stock orders', () => {
    cash(1_000_000, 300_000);
    expect(shown(null)).toBe(700_000);
    expect(shown({ ...createFnoAccount(1_000_000), cash: 1_000_000 })).toBe(700_000);
  });
  it('never shows more than the F&O account can use, and takes its margin off once', () => {
    cash(1_000_000, 200_000); // the reserved part is the F&O margin
    expect(shown({ ...createFnoAccount(1_000_000), cash: 1_000_000, blocked: 200_000 })).toBe(800_000);
    expect(shown({ ...createFnoAccount(1_000_000), cash: 500_000, blocked: 200_000 })).toBe(300_000);
  });
  it('shows zero, not a negative amount', () => {
    cash(-5_000);
    expect(shown(null)).toBe(0);
  });
});

describe('after an F&O change', () => {
  it('every screen gets the new shared cash, once per version', async () => {
    cash(1_000_000);
    m.row = { balance: 950_000, locked_balance: 120_000 };
    act(() => syncSharedCash({ version: ++version }));
    await waitFor(() => expect(useTradingStore.getState()).toMatchObject({ balance: 950_000, lockedBalance: 120_000 }));
    expect(useCryptoStore.getState().balance).toBe(950_000);
    const reads = m.reads;
    act(() => syncSharedCash({ version }));
    await new Promise(r => setTimeout(r, 20));
    expect(m.reads).toBe(reads);
  });
  it('an account that trades on the device keeps its own cash', async () => {
    m.ledger = 'device';
    cash(777);
    m.row = { balance: 1, locked_balance: 0 };
    act(() => syncSharedCash({ version: ++version }));
    await new Promise(r => setTimeout(r, 20));
    expect(m.reads).toBe(0);
    expect(useTradingStore.getState().balance).toBe(777);
  });
  it('a failed read keeps the last known cash', async () => {
    cash(888);
    m.row = null;
    act(() => syncSharedCash({ version: ++version }));
    await waitFor(() => expect(m.reads).toBe(1));
    expect(useTradingStore.getState().balance).toBe(888);
  });
});

describe('after a stock or crypto trade', () => {
  it('F&O loads its account again, but not after its own changes', () => {
    const client = new QueryClient();
    const reload = vi.spyOn(client, 'invalidateQueries');
    render(<QueryClientProvider client={client}><FnoOrderWatcher /></QueryClientProvider>);
    const send = (detail?: object) => act(() => { window.dispatchEvent(new CustomEvent('portfolio-balance-updated', { detail })); });
    send({ market: 'fno', balance: 5, lockedBalance: 0 });
    send(); // the region switch sends no amount
    expect(reload).not.toHaveBeenCalled();
    send({ balance: 5 });
    expect(reload).toHaveBeenCalledWith({ queryKey: ['fno-account'] });
  });
});
