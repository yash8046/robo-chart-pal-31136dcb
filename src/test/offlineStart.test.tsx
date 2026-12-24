import { act, cleanup, render, screen } from '@testing-library/react';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The real auth client runs against a fake server, so its retry timing and the
// order of its events are the real ones.
type Server = 'offline' | 'auth-down' | 'rejects-token' | 'online';
const h = vi.hoisted(() => ({
  client: null as unknown, detach: vi.fn(async () => {}), loadStocks: vi.fn(async () => {}), loadCrypto: vi.fn(async () => {}),
}));
vi.mock('@/integrations/supabase/client', () => ({ get supabase() { return h.client; } }));
vi.mock('@/stores/tradingStore', async () => {
  const { create } = await import('zustand');
  return { useTradingStore: create(() => ({ marketRegion: 'IN', setMarketRegion: () => {}, loadFromDB: h.loadStocks })) };
});
vi.mock('@/stores/cryptoStore', async () => {
  const { create } = await import('zustand');
  return { useCryptoStore: create(() => ({ loadFromDB: h.loadCrypto })) };
});
vi.mock('@/lib/exchangeRate', () => ({ setActiveCurrency: vi.fn() }));
vi.mock('@/lib/adService', () => ({ setAuthenticatedForAds: vi.fn(), suppressAdsFor: vi.fn(), skipStartupAdsFor: vi.fn() }));
vi.mock('@/lib/pushNotifications', () => ({ detachPushNotifications: h.detach, ensurePushRegistration: vi.fn(), initPushNotifications: vi.fn(), refreshPushTokenForUser: vi.fn() }));
vi.mock('@/lib/accountCurrency', () => ({ syncAccountCurrency: vi.fn() }));
vi.mock('@/lib/iosPrivacy', () => ({ usesLocalIosPreferences: () => false }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' } }));
vi.mock('@capacitor/app', () => ({ App: { addListener: async () => ({ remove: () => {} }) } }));

import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import GuestRegionPicker from '@/components/GuestRegionPicker';
import { useOnboardingStatus } from '@/hooks/useOnboardingStatus';
import { isGuestMode, setGuestMode } from '@/lib/guestMode';

const SESSION_KEY = 'sb-unit-auth-token';
const DEVICE_CACHES = ['algoinsight_learning_progress', 'trading-store', 'crypto-store'];
const user = { id: 'account-a', email: 'a@example.test' };
const nowSeconds = () => Math.floor(Date.now() / 1000);
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

let server: Server;
let requests: string[];

async function respond(input: RequestInfo | URL): Promise<Response> {
  const path = new URL(String(input instanceof Request ? input.url : input)).pathname;
  if (server === 'offline') throw new TypeError('Failed to fetch');
  requests.push(path);
  if (path.endsWith('/token')) {
    if (server === 'auth-down') return json({ message: 'unavailable' }, 503);
    if (server === 'rejects-token') return json({ code: 'refresh_token_not_found', message: 'Invalid Refresh Token' }, 400);
    return json({ access_token: 'new', refresh_token: 'new', token_type: 'bearer', expires_in: 3600, expires_at: nowSeconds() + 3600, user });
  }
  if (path.endsWith('/check_my_ban_status')) return json({ is_banned: false });
  if (path.endsWith('/profiles')) return json(server === 'online' ? [{ onboarding_completed: true }] : []);
  return json(null);
}

function saveSession(expiresInSeconds: number) {
  localStorage.setItem(SESSION_KEY, JSON.stringify({
    access_token: 'old', refresh_token: 'old', token_type: 'bearer', expires_in: 3600, expires_at: nowSeconds() + expiresInSeconds, user,
  }));
  for (const key of DEVICE_CACHES) localStorage.setItem(key, 'kept');
}

let auth: ReturnType<typeof useAuth>;
function Screen() {
  auth = useAuth();
  const { needsOnboarding } = useOnboardingStatus();
  return <>{needsOnboarding && <p>Onboarding wizard</p>}</>;
}

const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); await vi.dynamicImportSettled(); });

async function startApp() {
  const client = createClient('https://unit.supabase.co', 'anon', { global: { fetch: respond } }) as SupabaseClient;
  const channel = { on: () => channel, subscribe: () => channel };
  Object.assign(client, { channel: () => channel, removeChannel: () => {}, removeAllChannels: () => {} });
  h.client = client;
  render(<><GuestRegionPicker /><AuthProvider><Screen /></AuthProvider></>);
  await wait(1000);
}

const picker = () => screen.queryByText('Choose your market');
const expectDeviceState = (kept: boolean) => {
  for (const key of DEVICE_CACHES) expect(localStorage.getItem(key), key).toBe(kept ? 'kept' : null);
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv('VITE_SUPABASE_URL', 'https://unit.supabase.co');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  localStorage.clear();
  requests = [];
  server = 'online';
});
afterEach(async () => {
  cleanup();
  await (h.client as SupabaseClient).auth.stopAutoRefresh();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('native start with an expired token and no connection', () => {
  it('keeps the account and device state, then signs back in when the connection returns', async () => {
    saveSession(-60);
    server = 'offline';
    await startApp();
    // The auth client is still retrying: nothing may treat this as a guest yet.
    expect(auth.loading).toBe(true);
    expect(isGuestMode()).toBe(false);
    expect(picker()).toBeNull();

    await wait(60_000);
    expect(auth).toMatchObject({ loading: false, isGuest: false, session: null });
    expect(auth.user?.id).toBe(user.id);
    expect(picker()).toBeNull();
    expectDeviceState(true);

    server = 'online';
    await wait(60_000);
    expect(auth.session?.access_token).toBe('new');
    expect(auth).toMatchObject({ loading: false, isGuest: false });
    expect(picker()).toBeNull();
    expectDeviceState(true);
    expect(h.detach).not.toHaveBeenCalled();
    expect(requests.some(path => path.endsWith('/check_my_ban_status'))).toBe(true);
    expect(h.loadStocks).toHaveBeenCalledTimes(1);
    expect(h.loadCrypto).toHaveBeenCalledTimes(1);
  });

  it('never opens the market picker when the connection returns during the first retries', async () => {
    saveSession(-60);
    server = 'offline';
    await startApp();
    await wait(19_000);
    expect(picker()).toBeNull();
    server = 'online';
    await wait(10_000);
    expect(auth.session?.access_token).toBe('new');
    expect(picker()).toBeNull();
    expectDeviceState(true);
  });

  it('enters guest mode if the server rejects the saved session after reconnecting', async () => {
    saveSession(-60);
    server = 'offline';
    await startApp();
    await wait(60_000);
    server = 'rejects-token';
    await wait(60_000);
    expect(auth).toMatchObject({ user: null, session: null, loading: false, isGuest: true });
    expect(picker()).not.toBeNull();
    expectDeviceState(false);
  });

  it('stays signed out after signing out before the connection returns', async () => {
    saveSession(-60);
    server = 'offline';
    await startApp();
    await wait(60_000);
    await act(async () => { void auth.signOut(); });
    await wait(60_000);
    expect(auth).toMatchObject({ user: null, isGuest: true });
    server = 'online';
    await wait(60_000);
    expect(auth.user).toBeNull();
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
  });

  it('does not open onboarding while only the sign-in service is down', async () => {
    saveSession(-60);
    server = 'auth-down';
    await startApp();
    await wait(60_000);
    expect(auth.user?.id).toBe(user.id);
    expect(screen.queryByText('Onboarding wizard')).toBeNull();
    expect(picker()).toBeNull();
  });
});

describe('other native starts', () => {
  it('opens a first launch as a guest and asks for a market', async () => {
    await startApp();
    expect(auth).toMatchObject({ user: null, loading: false, isGuest: true });
    expect(picker()).not.toBeNull();
  });

  it('opens as a guest when the server rejects the saved refresh token', async () => {
    saveSession(-60);
    server = 'rejects-token';
    await startApp();
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
    expect(auth).toMatchObject({ user: null, loading: false, isGuest: true });
    expect(picker()).not.toBeNull();
  });

  it('never passes through guest mode with a valid saved session', async () => {
    saveSession(3600);
    await startApp();
    expect(auth.user?.id).toBe(user.id);
    expect(auth.isGuest).toBe(false);
    expect(picker()).toBeNull();
    expectDeviceState(true);
  });

  it('closes the market picker when guest mode turns off', async () => {
    await startApp();
    expect(picker()).not.toBeNull();
    await act(async () => { setGuestMode(false); });
    await wait(1000);
    expect(picker()).toBeNull();
  });
});
