import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { leveragedBuy, MARGIN_DEFAULTS, MARGIN_FIELDS, marginSettings, readField, stockRule } from '@/lib/tools/customMargin';

const { rpc, row, plan } = vi.hoisted(() => ({ rpc: vi.fn(), row: { current: null as Record<string, unknown> | null }, plan: { current: 'trader' } }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc, from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row.current, error: null }) }) }) }) } }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/hooks/useSubscription', () => ({ useSubscription: () => ({ plan: plan.current }) }));
vi.mock('@/lib/featureFlags', () => ({ useFeatureEnabled: () => true }));
vi.mock('@/stores/tradingStore', () => ({ useTradingStore: (pick: (s: object) => unknown) => pick({ marketRegion: 'IN' }) }));
vi.mock('@/components/tools/ToolLayout', () => ({ default: ({ children }: { children: ReactNode }) => <main>{children}</main> }));

import MarginPage from '@/pages/tools/MarginPage';

const [leverage, interest] = MARGIN_FIELDS.IN;
const [fno] = MARGIN_FIELDS.fno;

describe('custom margin rules', () => {
  it('accepts only numbers inside the limits', () => {
    expect(readField(leverage, '4')).toEqual({ value: 4 });
    expect(readField(leverage, '2,5')).toEqual({ value: 2.5 });
    for (const bad of ['', '0', '11', '-2', 'abc', '1e1', 'Infinity']) expect(readField(leverage, bad).error, bad).toMatch(/1 to 10/);
    expect(readField(interest, '0')).toEqual({ value: 0 });
  });
  it('stores the F&O margin as a fraction, and nothing for "app margin"', () => {
    expect(readField(fno, '12.5')).toEqual({ value: 0.125 });
    expect(readField(fno, '')).toEqual({ value: null });
    expect(readField(fno, '4').error).toBeTruthy();
  });
  it('keeps India and the US apart', () => {
    const s = marginSettings({ stock_leverage: 4, pledge_charge: 20, us_stock_leverage: '2', us_stock_interest_pct: 8 });
    expect(stockRule(s, false)).toEqual({ leverage: 4, interestPct: 0, pledge: 20 });
    expect(stockRule(s, true)).toEqual({ leverage: 2, interestPct: 8, pledge: 0 });
    expect(stockRule(marginSettings({ pledge_charge: 20 }), false).pledge).toBe(0);
  });
  it('turns broken stored values into the defaults', () => {
    expect(marginSettings({ stock_leverage: 99, us_stock_leverage: 'x', fno_margin_pct: 0 })).toEqual(MARGIN_DEFAULTS);
    expect(marginSettings(null)).toEqual(MARGIN_DEFAULTS);
  });
  it('splits an order into cash and loan', () => {
    expect(leveragedBuy(100_000, 4, 12)).toEqual({ own: 25_000, borrowed: 75_000, interestPerDay: 24.66 });
    expect(leveragedBuy(100_000, 1, 12)).toEqual({ own: 100_000, borrowed: 0, interestPerDay: 0 });
  });
});

describe('custom margin page', () => {
  let client: QueryClient;
  const open = () => render(<QueryClientProvider client={client}><MemoryRouter><MarginPage /></MemoryRouter></QueryClientProvider>);
  beforeEach(() => {
    localStorage.clear();
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    plan.current = 'trader';
    row.current = { stock_leverage: 3, us_stock_leverage: 2 };
    rpc.mockReset().mockImplementation(async (_name: string, args: { _settings: object }) => ({ data: { ...row.current, ...args._settings }, error: null }));
  });

  it('saves only what was changed, and shows each market on its own', async () => {
    open();
    const field = await screen.findByLabelText(/Leverage/);
    expect(field).toHaveValue('3');
    fireEvent.click(screen.getByRole('tab', { name: 'US' }));
    expect(screen.getByLabelText(/Leverage/)).toHaveValue('2');
    expect(screen.queryByLabelText(/Pledge/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/Leverage/), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('save_custom_margin', { _settings: { us_stock_leverage: 4 } }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull());
    expect(screen.getByLabelText(/Leverage/)).toHaveValue('4');
    fireEvent.click(screen.getByRole('tab', { name: 'India' }));
    expect(screen.getByLabelText(/Leverage/)).toHaveValue('3');
  });

  it('keeps what is being typed when newer values arrive', async () => {
    open();
    fireEvent.change(await screen.findByLabelText(/Leverage/), { target: { value: '5' } });
    row.current = { stock_leverage: 7 };
    await act(async () => { await client.refetchQueries({ queryKey: ['custom-margin', 'u1'] }); });
    expect(screen.getByLabelText(/Leverage/)).toHaveValue('5');
  });

  it('does not save a value outside the limits', async () => {
    open();
    fireEvent.change(await screen.findByLabelText(/Leverage/), { target: { value: '50' } });
    expect(screen.getByText('Use a number from 1 to 10.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(rpc).not.toHaveBeenCalled();
  });

  it('shows the copy on the device before the server answers', async () => {
    localStorage.setItem('custom-margin:v1:u1', JSON.stringify({ stock_leverage: 6 }));
    row.current = { stock_leverage: 6 };
    open();
    expect(screen.getByLabelText(/Leverage/)).toHaveValue('6'); // on the first paint
    await waitFor(() => expect(client.isFetching()).toBe(0));
  });

  it('offers the plans to everybody else', () => {
    plan.current = 'starter_plus';
    open();
    expect(screen.getByRole('link', { name: 'See plans' })).toHaveAttribute('href', '/credits');
    expect(screen.queryByLabelText(/Leverage/)).toBeNull();
  });
});
