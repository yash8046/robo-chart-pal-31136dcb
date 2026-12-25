import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { Capacitor } from '@capacitor/core';

const mocks = vi.hoisted(() => ({
  user: { id: 'ios-owner', email: 'private@example.test', user_metadata: { full_name: 'Apple Name' } },
  rpc: vi.fn(), from: vi.fn(), maybeSingle: vi.fn(), setCurrency: vi.fn(),
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: mocks.user, loading: false }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: mocks.rpc, from: mocks.from } }));
vi.mock('@/lib/exchangeRate', () => ({ setActiveCurrency: mocks.setCurrency }));
vi.mock('@/stores/tradingStore', () => ({ useTradingStore: { setState: vi.fn() } }));

import { iosDisplayName, readIosPreferences, saveIosPreferences, usesLocalIosPreferences } from '@/lib/iosPrivacy';
import { resolveDisplayName, loadCanonicalName } from '@/lib/displayName';
import { useOnboardingStatus } from '@/hooks/useOnboardingStatus';
import { useUserRegion } from '@/hooks/useUserRegion';
import { syncAccountCurrency } from '@/lib/accountCurrency';
import { trackEvent, initProductAnalytics } from '@/lib/productAnalytics';
import { trackUpdateEvent } from '@/lib/updateAnalytics';
import { hydrateChartUiPrefs, startChartUiPrefsSync } from '@/lib/chartUiPrefsSync';

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
  vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('ios');
  mocks.rpc.mockResolvedValue({ error: null });
  mocks.maybeSingle.mockResolvedValue({ data: { onboarding_completed: false }, error: null });
  mocks.from.mockImplementation(() => ({ select: () => ({ eq: () => ({ maybeSingle: mocks.maybeSingle }) }) }));
});
afterEach(() => { vi.restoreAllMocks(); });

describe('native iOS privacy', () => {
  it('applies only to installed iOS, not Android or browsers', () => {
    expect(usesLocalIosPreferences()).toBe(true);
    vi.mocked(Capacitor.getPlatform).mockReturnValue('android');
    expect(usesLocalIosPreferences()).toBe(false);
    vi.mocked(Capacitor.getPlatform).mockReturnValue('ios');
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(false);
    expect(usesLocalIosPreferences()).toBe(false);
  });

  it('stores Apple name locally, keeps it across reload reads and isolates owners', () => {
    saveIosPreferences('ios-owner', { appleName: 'Apple First Name' });
    expect(iosDisplayName('ios-owner', '')).toBe('Apple First Name');
    expect(JSON.parse(localStorage.getItem('algoinsight:ios-preferences:ios-owner') || '{}').appleName).toBe('Apple First Name');
    expect(readIosPreferences('other-owner')).toEqual({});
    expect(iosDisplayName('other-owner', '')).toBe('Trader');
    expect(mocks.from).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('uses provider name without uploading it or using a private email as a fallback', async () => {
    await loadCanonicalName(mocks.user as never);
    expect(resolveDisplayName(mocks.user as never)).toBe('Apple Name');
    expect(resolveDisplayName({ ...mocks.user, user_metadata: {} } as never)).toBe('Trader');
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('completes setup without personal fields but retains the server authorization flag', async () => {
    const { result } = renderHook(() => useOnboardingStatus());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.needsOnboarding).toBe(false);
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('complete_minimal_account_setup');
    expect(mocks.from).toHaveBeenCalledExactlyOnceWith('profiles');
  });

  it('does not authorize onboarding when minimal setup fails', async () => {
    mocks.rpc.mockResolvedValue({ error: { message: 'unavailable' } });
    const { result, unmount } = renderHook(() => useOnboardingStatus());
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalled());
    expect(result.current.loading).toBe(true);
    unmount();
  });

  it('keeps region/currency preferences local, restores them and never changes server balances', async () => {
    const { result } = renderHook(() => useUserRegion());
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => { await result.current.completeRegionSelection('GLOBAL', ['US_STOCKS']); });
    expect(readIosPreferences('ios-owner').user_region).toBe('GLOBAL');
    await syncAccountCurrency('ios-owner');
    expect(mocks.setCurrency).toHaveBeenLastCalledWith('USD');
    // Only the one-time read of the existing saved region; nothing written.
    expect(mocks.from).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('keeps an existing Global account on USD after updating, without writing to the server', async () => {
    mocks.maybeSingle.mockResolvedValue({ data: { user_region: 'GLOBAL', region_chosen_at: '2026-01-01T00:00:00Z' }, error: null });
    mocks.user = { ...mocks.user, id: 'ios-existing' };
    const { result } = renderHook(() => useUserRegion());
    await waitFor(() => expect(result.current.user_region).toBe('GLOBAL'));
    expect(result.current.display_currency).toBe('USD');
    expect(mocks.setCurrency).toHaveBeenLastCalledWith('USD');
    expect(readIosPreferences('ios-existing').user_region).toBe('GLOBAL');
    await syncAccountCurrency('ios-existing');
    expect(mocks.setCurrency).toHaveBeenLastCalledWith('USD');
    expect(mocks.from).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('does not upload chart preferences or optional product/update telemetry', async () => {
    startChartUiPrefsSync();
    await hydrateChartUiPrefs();
    initProductAnalytics();
    trackEvent('ios-test-event', { age: 20 });
    await trackUpdateEvent('update_prompt_shown');
    expect(mocks.from).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(sessionStorage.getItem('pa:session')).toBeNull();
  });
});