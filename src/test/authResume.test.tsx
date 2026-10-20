import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Session } from '@supabase/supabase-js';

const mocks = vi.hoisted(() => ({
  listener: null as null | ((event: string, session: unknown) => void),
  unsubscribe: vi.fn(), getSession: vi.fn(), rpc: vi.fn(), ensure: vi.fn(), guest: false,
}));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  auth: { onAuthStateChange: (fn: typeof mocks.listener) => { mocks.listener = fn; return { data: { subscription: { unsubscribe: mocks.unsubscribe } } }; }, getSession: mocks.getSession },
  rpc: mocks.rpc, channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel: vi.fn(), removeAllChannels: vi.fn(),
} }));
vi.mock('@/stores/tradingStore', () => ({ useTradingStore: { setState: vi.fn() } }));
vi.mock('@/stores/cryptoStore', () => ({ useCryptoStore: { setState: vi.fn() } }));
vi.mock('@/lib/guestMode', () => ({ isGuestMode: () => mocks.guest, setGuestMode: vi.fn(), subscribeGuestMode: () => () => {} }));
vi.mock('@/lib/exchangeRate', () => ({ setActiveCurrency: vi.fn() }));
vi.mock('@/lib/smcStorage', () => ({ setSmcStorageUserId: vi.fn() }));
vi.mock('@/lib/tradingEducation', () => ({ setLearningStorageUserId: vi.fn() }));
vi.mock('@/lib/appleAuthFlow', () => ({ ensureAuthenticatedAccount: mocks.ensure }));
vi.mock('@/lib/adService', () => ({ setAuthenticatedForAds: vi.fn() }));
vi.mock('@/lib/pushNotifications', () => ({ ensurePushRegistration: vi.fn() }));
vi.mock('@/lib/accountCurrency', () => ({ syncAccountCurrency: vi.fn() }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));
vi.mock('@/components/AppSkeleton', () => ({ default: () => <div data-testid="initial-loading" /> }));
vi.mock('@/pages/AuthPage', () => ({ default: () => <div>Sign in</div> }));
vi.mock('@/pages/LandingPage', () => ({ default: () => <div>Signed out</div> }));
import { AuthProvider } from '@/contexts/AuthContext';
import ProtectedRoute from '@/components/ProtectedRoute';
const session = { user: { id: 'account-a' }, access_token: 'unit-test-token' } as Session;
function mount() { return render(<AuthProvider><MemoryRouter><ProtectedRoute><input aria-label="Current screen state" defaultValue="kept" /></ProtectedRoute></MemoryRouter></AuthProvider>); }
afterEach(() => { cleanup(); mocks.listener = null; mocks.guest = false; vi.clearAllMocks(); });

describe('authenticated resume rendering', () => {
  it('preserves the same DOM and local state during repeated SIGNED_IN even if ban revalidation is slow', async () => {
    mocks.getSession.mockResolvedValue({ data: { session } });
    mocks.rpc.mockResolvedValue({ data: { is_banned: false } });
    mocks.ensure.mockResolvedValue(undefined);
    mount();
    const input = await screen.findByLabelText('Current screen state');
    (input as HTMLInputElement).value = 'scroll/tab state surrogate';
    mocks.rpc.mockImplementation(() => new Promise(() => {}));
    act(() => { mocks.listener?.('SIGNED_IN', session); });
    expect(screen.getByLabelText('Current screen state')).toBe(input);
    expect(input).toHaveValue('scroll/tab state surrogate');
    expect(screen.queryByTestId('initial-loading')).not.toBeInTheDocument();
  });
  it('settles a failed initial hydration without an infinite loading state', async () => {
    mocks.getSession.mockRejectedValue(new Error('offline'));
    mount();
    await screen.findByText('Signed out');
    expect(screen.queryByTestId('initial-loading')).not.toBeInTheDocument();
  });
  it('keeps guest screens mounted on visibility resume and unsubscribes once on teardown', async () => {
    mocks.guest = true;
    mocks.getSession.mockResolvedValue({ data: { session: null } });
    const view = mount();
    const input = await screen.findByLabelText('Current screen state');
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(screen.getByLabelText('Current screen state')).toBe(input);
    view.unmount();
    expect(mocks.unsubscribe).toHaveBeenCalledTimes(1);
  });
  it('removes authenticated content on an actual sign-out', async () => {
    mocks.getSession.mockResolvedValue({ data: { session } });
    mocks.rpc.mockResolvedValue({ data: { is_banned: false } });
    mocks.ensure.mockResolvedValue(undefined);
    mount();
    await screen.findByLabelText('Current screen state');
    act(() => { mocks.listener?.('SIGNED_OUT', null); });
    await waitFor(() => expect(screen.queryByLabelText('Current screen state')).not.toBeInTheDocument());
  });
  it('does not let a late startup hydration restore a signed-out account', async () => {
    let resolveCheck: (value: { data: { is_banned: boolean } }) => void = () => {};
    mocks.getSession.mockResolvedValue({ data: { session } });
    mocks.rpc.mockImplementation(() => new Promise(resolve => { resolveCheck = resolve; }));
    mount();
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalled());
    act(() => { mocks.listener?.('SIGNED_OUT', null); });
    await act(async () => { resolveCheck({ data: { is_banned: false } }); });
    expect(screen.queryByLabelText('Current screen state')).not.toBeInTheDocument();
    expect(screen.getByText('Signed out')).toBeInTheDocument();
  });
});