import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ user: { id: 'u1' } as { id: string } | null, plan: 'starter', plans: [] as { status: string }[], mutate: vi.fn(), pending: false, currency: 'INR' }));

vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: vi.fn(), storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: 'logo.png' } }) }) } } }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: state.user }) }));
vi.mock('@/hooks/useSipData', () => ({ useCreateSip: () => ({ mutate: state.mutate, isPending: state.pending }), useSipPlans: () => ({ data: state.plans }) }));
vi.mock('@/hooks/useSubscription', async original => ({ ...(await original<object>()), useSubscription: () => ({ plan: state.plan }) }));
vi.mock('@/hooks/useUserRegion', () => ({ useUserRegion: () => ({ user_region: 'INDIA', display_currency: state.currency, notification_timezone: 'Asia/Kolkata' }) }));
vi.mock('@/lib/fno/config', () => ({ useTradingHolidays: () => true }));
vi.mock('@/lib/adService', () => ({ trackActionForAd: vi.fn() }));
vi.mock('@/lib/yahooFinance', () => ({ fetchYahooFinanceData: vi.fn(() => new Promise(() => {})) }));

import SipCreateModal from '@/components/SipCreateModal';

const show = (props: Partial<React.ComponentProps<typeof SipCreateModal>> = {}) =>
  render(<MemoryRouter><SipCreateModal open onClose={vi.fn()} defaultSymbol="TCS" name="Tata Consultancy Services" priceInr={2500} defaultMarketRegion="IN" {...props} /></MemoryRouter>);
const value = (label: string) => screen.getByText(label).nextElementSibling?.textContent;

beforeEach(() => {
  Object.assign(state, { user: { id: 'u1' }, plan: 'starter', plans: [], pending: false, currency: 'INR' });
  state.mutate.mockClear();
  localStorage.clear();
  localStorage.setItem('symbol-directory-v2', JSON.stringify({ ts: Date.now(), map: { TCS: 'TCS.NS', AAPL: 'AAPL', TATASTEEL: 'TATASTEEL.NS' }, names: { TCS: 'Tata Consultancy Services', AAPL: 'Apple', TATASTEEL: 'Tata Steel' } }));
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-23T11:00:00+05:30')); // Wednesday, NSE open
});
afterEach(() => vi.useRealTimers());

describe('SIP popup', () => {
  it('looks the same for a share and a coin, apart from the asset', () => {
    const labels = () => [...document.querySelectorAll('dt')].map(e => e.textContent);
    const share = show();
    expect(screen.getByText('Tata Consultancy Services')).toBeTruthy();
    expect(labels()).toEqual(['Charges, about', 'Invested each time', 'Shares, about', 'First buy', 'Free practice cash']);
    const shareClass = document.querySelector('[role="dialog"]')!.className;
    share.unmount();
    show({ defaultAssetType: 'crypto', defaultSymbol: 'BTCUSDT', name: undefined, defaultMarketRegion: undefined });
    expect(screen.getByText('BTC/USDT')).toBeTruthy();
    expect(labels()).toEqual(['Charges, about', 'Invested each time', 'Coins, about', 'First buy', 'Free practice cash']);
    expect(document.querySelector('[role="dialog"]')!.className).toBe(shareClass);
  });

  it('has no colour of its own, so it follows the light and the dark theme', () => {
    show();
    expect(document.querySelector('[role="dialog"]')!.outerHTML).not.toMatch(/#[0-9A-F]{6}\b|text-white|bg-white|border-white/);
  });

  it('saves the date that the popup names', () => {
    show();
    expect(value('First buy')).toBe('Now');
    fireEvent.click(screen.getByText('On the 23rd of every month'));
    fireEvent.click(screen.getByRole('button', { name: 'Day 5' }));
    expect(value('First buy')).toMatch(/Tue.*5 Jan.*2027.*9:30 am IST/);
    fireEvent.click(screen.getByRole('button', { name: 'Start SIP' }));
    expect(state.mutate.mock.calls[0][0]).toMatchObject({
      asset_type: 'stock', symbol: 'TCS', monthly_budget: 5000, strategy: 'market:IN',
      start_date: '2027-01-05', next_target_date: '2027-01-05', next_run_at: '2027-01-05T04:00:00.000Z', original_sip_day: 5,
    });
  });

  it('asks a guest to sign in instead of failing after the tap', () => {
    state.user = null;
    show();
    expect(screen.queryByRole('button', { name: 'Start SIP' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Sign in to start a SIP' })).toBeTruthy();
  });

  it('keeps the limit of the plan', () => {
    state.plans = Array.from({ length: 5 }, () => ({ status: 'active' }));
    const free = show();
    expect(screen.getByText(/all 5 SIPs of your plan/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start SIP' })).toBeNull();
    free.unmount();
    state.plan = 'trader';
    show();
    expect(screen.getByRole('button', { name: 'Start SIP' })).toBeTruthy();
  });

  it('keeps dollars as pegged account rupees', () => {
    state.currency = 'USD';
    show();
    fireEvent.click(screen.getByRole('button', { name: '$100' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start SIP' }));
    expect(state.mutate.mock.calls[0][0].monthly_budget).toBe(10_000);
  });

  it('on the SIP page only listed assets can be chosen, and a coin is saved as its pair', async () => {
    show({ allowSymbolInput: true, defaultSymbol: '', name: undefined, defaultMarketRegion: undefined });
    const start = () => screen.getByRole('button', { name: 'Start SIP' }) as HTMLButtonElement;
    expect(start().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Search a stock'), { target: { value: 'NOSUCHSTOCK' } });
    expect(start().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Search a stock'), { target: { value: 'tata' } });
    fireEvent.click(await screen.findByText('Tata Steel'));
    expect(start().disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Crypto' }));
    fireEvent.change(screen.getByLabelText('Search a coin'), { target: { value: 'btc' } });
    fireEvent.click(screen.getByText('BTC/USDT'));
    fireEvent.click(start());
    expect(state.mutate.mock.calls[0][0]).toMatchObject({ asset_type: 'crypto', symbol: 'BTCUSDT', strategy: undefined });
  });
});
