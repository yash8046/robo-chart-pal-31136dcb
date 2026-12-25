import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  read: vi.fn(), update: vi.fn(), currency: vi.fn(), setState: vi.fn(),
  auth: { user: { id: 'u1' } as { id: string } | null },
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => h.auth }));
vi.mock('@/lib/exchangeRate', () => ({ setActiveCurrency: h.currency }));
vi.mock('@/stores/tradingStore', () => ({ useTradingStore: { setState: h.setState } }));
vi.mock('@/lib/billingService', () => ({ setBackendAdFreeCached: vi.fn() }));
vi.mock('@/lib/currentUser', () => ({ currentUser: async () => h.auth.user }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: vi.fn(async () => ({ data: null, error: null })),
    auth: { onAuthStateChange: vi.fn() },
    channel: () => ({ on: () => ({ subscribe: () => {} }) }),
    from: (table: string) => ({
      select: () => {
        const run = () => h.read(table);
        return { eq: () => ({ maybeSingle: run }), then: (ok: (v: unknown) => void, no: (e: unknown) => void) => run().then(ok, no) };
      },
      update: (patch: unknown) => ({ eq: () => h.update(table, patch) }),
    }),
  },
}));

const later = <T,>() => { let resolve!: (v: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; };
const india = { data: { user_region: 'INDIA', display_currency: 'INR' }, error: null };

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  h.auth.user = { id: 'u1' };
  h.read.mockReset().mockResolvedValue({ data: null, error: null });
  h.update.mockReset().mockResolvedValue({ error: null });
  h.currency.mockReset();
});

describe('account region', () => {
  const load = async () => (await import('@/hooks/useUserRegion')).useUserRegion;

  it('shows the last known region before the server answers', async () => {
    localStorage.setItem('algoinsight:region:u1', JSON.stringify({ user_region: 'GLOBAL' }));
    h.read.mockReturnValue(new Promise(() => {}));
    const useUserRegion = await load();
    const { result } = renderHook(() => useUserRegion());
    expect(result.current.user_region).toBe('GLOBAL');
    expect(result.current.display_currency).toBe('USD');
  });

  it('keeps a choice made while an older answer is on its way', async () => {
    const answer = later<typeof india>();
    h.read.mockReturnValue(answer.promise);
    const useUserRegion = await load();
    const { result } = renderHook(() => useUserRegion());
    await act(async () => { await result.current.update({ user_region: 'GLOBAL' }); });
    await act(async () => { answer.resolve(india); await answer.promise; });
    expect(result.current.user_region).toBe('GLOBAL');
    expect(h.currency).toHaveBeenLastCalledWith('USD');
    expect(h.update).toHaveBeenCalledWith('profiles', { user_region: 'GLOBAL', display_currency: 'USD' });
  });

  it('does not turn a Global account into India when the server cannot be reached', async () => {
    localStorage.setItem('algoinsight:region:u1', JSON.stringify({ user_region: 'GLOBAL' }));
    h.read.mockResolvedValue({ data: null, error: { message: 'offline' } });
    const useUserRegion = await load();
    const { result } = renderHook(() => useUserRegion());
    await act(async () => { await result.current.refresh(); });
    expect(result.current.user_region).toBe('GLOBAL');
    expect(h.currency).not.toHaveBeenCalledWith('INR');
  });

  it('goes back and reports it when a choice could not be saved', async () => {
    h.read.mockResolvedValue(india);
    h.update.mockResolvedValue({ error: { message: 'offline' } });
    const useUserRegion = await load();
    const { result } = renderHook(() => useUserRegion());
    await waitFor(() => expect(result.current.loading).toBe(false));
    let failed = false;
    await act(async () => { await result.current.update({ user_region: 'GLOBAL' }).catch(() => { failed = true; }); });
    expect(failed).toBe(true);
    expect(result.current.user_region).toBe('INDIA');
  });

  it('never shows the region of another account', async () => {
    h.read.mockResolvedValue({ data: { user_region: 'GLOBAL', display_currency: 'USD' }, error: null });
    const useUserRegion = await load();
    const { result, rerender } = renderHook(() => useUserRegion());
    await waitFor(() => expect(result.current.user_region).toBe('GLOBAL'));
    h.read.mockReturnValue(new Promise(() => {}));
    h.auth.user = { id: 'u2' };
    rerender();
    expect(result.current.user_region).toBe('INDIA');
  });
});

describe('plan and feature switches', () => {
  it('shows the last known plan at once, but never one that has ended', async () => {
    h.read.mockReturnValue(new Promise(() => {}));
    const later1 = new Date(Date.now() + 86_400_000).toISOString();
    localStorage.setItem('algoinsight.subscription:u1', JSON.stringify({ plan: 'trader', billing_cycle_end: later1, monthly_credits: 40 }));
    const { useSubscription } = await import('@/hooks/useSubscription');
    const { result, rerender } = renderHook(() => useSubscription());
    expect(result.current.plan).toBe('trader');
    expect(result.current.monthlyCreditsRemaining).toBe(40);
    localStorage.setItem('algoinsight.subscription:u2', JSON.stringify({ plan: 'pro', billing_cycle_end: '2020-01-01T00:00:00Z' }));
    h.auth.user = { id: 'u2' };
    rerender();
    expect(result.current.plan).toBe('starter');
  });

  it('starts with the switches last seen, then takes over the server\'s', async () => {
    localStorage.setItem('algoinsight:flags:v1', JSON.stringify({ us_market_enabled: { key: 'us_market_enabled', enabled: true } }));
    const answer = later<unknown>();
    h.read.mockReturnValue(answer.promise);
    const { flagStore } = await import('@/lib/featureFlags');
    expect(flagStore.isEnabled('us_market_enabled')).toBe(true);
    answer.resolve({ data: [{ key: 'us_market_enabled', enabled: false }], error: null });
    await waitFor(() => expect(flagStore.isEnabled('us_market_enabled')).toBe(false));
    expect(JSON.parse(localStorage.getItem('algoinsight:flags:v1')!).us_market_enabled.enabled).toBe(false);
  });
});

describe('chart layout of the account', () => {
  const PINNED = 'algoinsight_pinned_tools';
  it('takes over the layout of the account', async () => {
    localStorage.setItem(PINNED, '["hline"]');
    h.read.mockResolvedValue({ data: { chart_ui_prefs: { pinned_tools: ['ray'], dock_order: ['magnet'] } }, error: null });
    const { hydrateChartUiPrefs } = await import('@/lib/chartUiPrefsSync');
    await hydrateChartUiPrefs();
    expect(localStorage.getItem(PINNED)).toBe('["ray"]');
    expect(localStorage.getItem('chart-dock-order-v11')).toBe('["magnet"]');
  });

  it('sends a change that never reached the server instead of losing it', async () => {
    localStorage.setItem(PINNED, '["hline"]');
    localStorage.setItem('algoinsight:chart-prefs-unsaved', '1');
    h.read.mockResolvedValue({ data: { chart_ui_prefs: { pinned_tools: ['ray'] } }, error: null });
    const { hydrateChartUiPrefs } = await import('@/lib/chartUiPrefsSync');
    await hydrateChartUiPrefs();
    await waitFor(() => expect(h.update).toHaveBeenCalledWith('profiles', { chart_ui_prefs: { pinned_tools: ['hline'] } }));
    expect(localStorage.getItem(PINNED)).toBe('["hline"]');
    await waitFor(() => expect(localStorage.getItem('algoinsight:chart-prefs-unsaved')).toBeNull());
  });
});
