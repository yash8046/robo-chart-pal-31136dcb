import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { firstTime } from '@/lib/notificationEcho';

type Answer = { data: unknown; error: { code?: string; message: string } | null };
const h = vi.hoisted(() => ({
  user: null as { id: string } | null,
  calls: [] as { table: string; op: string; value?: unknown }[],
  answer: (() => ({ data: null, error: null })) as (table: string, op: string, value: unknown) => unknown,
  toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() },
  permission: 'granted',
}));

vi.mock('sonner', () => ({ toast: h.toast }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: h.user, loading: false }) }));
vi.mock('@/contexts/GamificationContext', () => ({ useGamificationContext: () => ({ trackFeatureUse: async () => {} }) }));
vi.mock('@/lib/pushNotifications', () => ({ getNotificationPermissionStatus: async () => h.permission, requestPushPermission: async () => { h.permission = 'granted'; return true; } }));
vi.mock('@/integrations/supabase/client', () => {
  const from = (table: string) => {
    let op = 'select', value: unknown;
    const run = async () => { h.calls.push({ table, op, value }); return h.answer(table, op, value) as Answer; };
    const q: Record<string, unknown> = {};
    for (const name of ['eq', 'order', 'limit', 'select']) q[name] = () => q;
    for (const name of ['insert', 'upsert']) q[name] = (v: unknown) => { op = name; value = v; return q; };
    q.delete = () => { op = 'delete'; return q; };
    q.in = (_c: string, v: unknown) => { value = v; return q; };
    q.single = run; q.maybeSingle = run;
    q.then = (ok: (a: Answer) => unknown, no: (e: unknown) => unknown) => run().then(ok, no);
    return q;
  };
  return { supabase: { from } };
});

import { usePriceAlerts } from '@/hooks/usePriceAlerts';
import PriceAlertPanel from '@/components/PriceAlertPanel';
import NotificationsMarketsSection from '@/components/settings/NotificationsMarketsSection';
import { flagStore } from '@/lib/featureFlags';

const wrote = (op: string) => h.calls.filter((c) => c.op === op).map((c) => c.value);
const row = (over = {}) => ({ id: 'a1', kind: 'stock', symbol: 'TCS', condition: 'above', price: '110', label: '₹110.00', status: 'active', created_at: '2026-12-24T05:00:00Z', ...over });

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  h.user = null; h.calls = []; h.permission = 'granted';
  h.answer = () => ({ data: [], error: null });
});

describe('one message per event', () => {
  it('shows an event once, whoever reports it first', () => {
    expect([firstTime('k', 0), firstTime('k', 1000), firstTime('k', 11 * 60_000), firstTime(undefined), firstTime(undefined)]).toEqual([true, false, true, true, true]);
  });
});

describe('price alerts', () => {
  const chart = { kind: 'stock' as const, symbol: 'TCS', rate: 1, currency: 'INR' as const };

  it('keeps the alerts of a guest on the device and fires once', async () => {
    const { result } = renderHook(() => usePriceAlerts(chart));
    act(() => result.current.check(100));
    await act(async () => { await result.current.add(110); });
    expect(result.current).toMatchObject({ onServer: false, active: [{ condition: 'above', price: 110, label: '₹110' }] });
    expect(h.calls).toEqual([]);
    act(() => result.current.check(109));
    expect(h.toast.success).not.toHaveBeenCalled();
    act(() => { result.current.check(111); result.current.check(112); });
    expect(h.toast.success).toHaveBeenCalledExactlyOnceWith('TCS rose to ₹110', { description: 'Your price alert was reached. Now ₹111.' });
    expect(result.current.reached).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem('price_alerts')!)[0].triggered).toBe(true);
  });

  it('stores the price of the exchange although the screen shows another currency', async () => {
    h.user = { id: 'u1' };
    h.answer = (_t, op, v) => ({ data: op === 'insert' ? row({ ...(v as object), id: 'n1' }) : [], error: null });
    const { result } = renderHook(() => usePriceAlerts({ kind: 'crypto', symbol: 'BTCUSDT', rate: 85, currency: 'INR' }));
    await waitFor(() => expect(h.calls).toHaveLength(1));
    act(() => result.current.check(100));
    await act(async () => { await result.current.add(7650); });
    expect(wrote('insert')).toEqual([{ kind: 'crypto', symbol: 'BTCUSDT', condition: 'below', price: 90, label: '₹7,650' }]);
  });

  it('moves alerts of an older version to the account, with crypto levels in dollars', async () => {
    localStorage.setItem('price_alerts', JSON.stringify([
      { id: 'alert_1', symbol: 'TCS.NS', price: 3500, condition: 'above', triggered: false, createdAt: 1 },
      { id: 'alert_2', symbol: 'ETHUSDT', price: 300000, condition: 'below', triggered: false, createdAt: 1 },
      { id: 'alert_3', symbol: 'INFY', price: 1500, condition: 'below', triggered: true, createdAt: 1 },
    ]));
    h.user = { id: 'u1' };
    h.answer = (_t, op, v) => ({ data: op === 'insert' ? row({ ...(v as object), id: String(Math.random()) }) : [], error: null });
    const { result } = renderHook(() => usePriceAlerts(chart));
    await waitFor(() => expect(result.current.active).toHaveLength(2));
    const [tcs, eth] = wrote('insert') as { kind: string; price: number; label: string }[];
    expect(tcs).toMatchObject({ kind: 'stock', price: 3500, label: '₹3,500' });
    expect(eth).toMatchObject({ kind: 'crypto', label: '₹3,00,000' });
    expect(eth.price).toBeGreaterThan(1000);
    expect(eth.price).toBeLessThan(6000);
    expect(JSON.parse(localStorage.getItem('price_alerts')!)).toEqual([]);
  });

  it('works on the device while the table does not exist, and keeps the list after a failed load', async () => {
    h.user = { id: 'u1' };
    h.answer = () => ({ data: null, error: { code: 'PGRST205', message: 'no table' } });
    const first = renderHook(() => usePriceAlerts(chart));
    await waitFor(() => expect(first.result.current.onServer).toBe(false));
    first.unmount();

    localStorage.setItem('price_alerts:u1', JSON.stringify([{ id: 'a1', ...chart, condition: 'above', price: 110, label: '₹110', triggered: false, createdAt: 1 }]));
    h.answer = () => ({ data: null, error: { code: '500', message: 'down' } });
    const second = renderHook(() => usePriceAlerts(chart));
    await waitFor(() => expect(second.result.current.failed).toBe(true));
    expect(second.result.current.active).toHaveLength(1);
  });

  it('says in the dialog what will happen, and refuses the price of now', async () => {
    const Chart = () => {
      const alerts = usePriceAlerts(chart);
      return <><button onClick={() => alerts.check(100)}>tick</button><PriceAlertPanel alerts={alerts} /></>;
    };
    render(<Chart />);
    fireEvent.click(screen.getByText('tick'));
    fireEvent.click(screen.getByRole('button', { name: 'Price alerts' }));
    fireEvent.click(screen.getByRole('button', { name: '−5%' }));
    expect(screen.getByText(/falls to ₹95 \(-5\.00%\)/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Alert price'), { target: { value: '100' } });
    expect(screen.getByRole('button', { name: 'Set alert' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Alert price'), { target: { value: '1,250.5' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Set alert' })); });
    expect(screen.getByRole('button', { name: 'Delete alert TCS ₹1,250.5' })).toBeInTheDocument();
    expect(screen.getByText(/Sign in to be told/)).toBeInTheDocument();
  });
});

const plan = vi.hoisted(() => ({ plan: 'trader', loading: false }));
vi.mock('@/hooks/useSubscription', async original => ({ ...(await original<object>()), useSubscription: () => plan }));
const showSettings = () => render(<MemoryRouter><NotificationsMarketsSection /></MemoryRouter>);

describe('notification settings', () => {
  const saved = {
    notifications_enabled: true, limit_filled: true, stop_loss_hit: true, take_profit_hit: true, sip_updates: true, price_alerts: true,
    watchlist_alerts: true, portfolio_updates: true, market_open: false, market_close: true, daily_summary: true, education: true, announcements: true,
    selected_notification_markets: ['IN'], market_schedule_preferences: { IN: { open: false, pre_open_15: true, eod_summary: true } },
  };
  let current: typeof saved;
  beforeEach(() => {
    h.user = { id: 'u1' };
    current = structuredClone(saved);
    h.answer = (_t, op, v) => { if (op === 'upsert') { const { user_id: _u, user_timezone: _z, ...patch } = v as Record<string, unknown>; current = { ...current, ...patch } as typeof saved; } return { data: current, error: null }; };
  });
  const written = () => (wrote('upsert') as Record<string, unknown>[]).map(({ user_id: _u, user_timezone: _z, ...patch }) => patch);

  it('writes only the switch that was used', async () => {
    showSettings();
    fireEvent.click(await screen.findByRole('switch', { name: 'Stop-loss and target' }));
    await waitFor(() => expect(written()).toEqual([{ stop_loss_hit: false, take_profit_hit: false }]));
    expect(screen.getByRole('switch', { name: 'Orders' })).toBeChecked();
  });

  it('takes a switch back when saving fails', async () => {
    showSettings();
    const sip = await screen.findByRole('switch', { name: 'SIP' });
    h.answer = () => ({ data: null, error: { message: 'offline' } });
    fireEvent.click(sip);
    expect(sip).not.toBeChecked();
    await waitFor(() => expect(sip).toBeChecked());
    expect(h.toast.error).toHaveBeenCalled();
  });

  it('never shows defaults as the truth when loading fails', async () => {
    h.answer = () => ({ data: null, error: { message: 'offline' } });
    showSettings();
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(written()).toEqual([]);
  });

  it('switches one market time on without waking the others of its kind', async () => {
    showSettings();
    fireEvent.click(await screen.findByRole('button', { name: /Indian Stocks/ }));
    expect(screen.getByRole('switch', { name: '15 min before open' })).not.toBeChecked(); // the column holds it back
    fireEvent.click(screen.getByRole('switch', { name: 'At market open' }));
    await waitFor(() => expect(written()).toEqual([{ market_open: true, market_schedule_preferences: { IN: { open: true, pre_open_15: false, eod_summary: true } } }]));
  });

  it('hides market times and tips on a backend without those jobs', async () => {
    const off = { market_notices_enabled: { enabled: false } } as never;
    const spy = vi.spyOn(flagStore, 'subscribe').mockImplementation((tell) => { tell(off); return () => {}; });
    showSettings();
    expect(await screen.findByRole('switch', { name: 'App news' })).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'Learning tips' })).toBeNull();
    expect(screen.queryByText('Market times')).toBeNull();
    spy.mockRestore();
  });

  it('a free account cannot switch on a message of the paid plans, and sees what it needs for it', async () => {
    plan.plan = 'starter';
    try {
      showSettings();
      expect(await screen.findByRole('link', { name: 'Holdings: see the plans' })).toBeTruthy();
      expect(screen.queryByRole('switch', { name: 'Holdings' })).toBeNull();
      expect(screen.getByRole('switch', { name: 'Watchlist' })).toBeTruthy();
    } finally { plan.plan = 'trader'; }
  });

  it('does not lock the switch of a paying user while the plan is still loading', async () => {
    Object.assign(plan, { plan: 'starter', loading: true });
    try {
      showSettings();
      expect((await screen.findByRole('switch', { name: 'Holdings' }) as HTMLButtonElement).disabled).toBe(true);
      expect(screen.queryByRole('link', { name: 'Holdings: see the plans' })).toBeNull();
    } finally { Object.assign(plan, { plan: 'trader', loading: false }); }
  });

  it('offers opening and closing of every market', async () => {
    showSettings();
    for (const name of ['Indian Stocks (NSE/BSE)', 'F&O (NSE/BSE)', 'Commodities (MCX)', 'US Stocks']) expect(await screen.findByRole('switch', { name })).toBeTruthy();
  });

  it('offers to turn notifications on only when this device is silent', async () => {
    h.permission = 'default';
    showSettings();
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Turn on' })).toBeNull());
  });
});
