import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }));
vi.mock('@/config/adSystem', () => ({ getAdConfig: vi.fn() }));
vi.mock('@/lib/featureFlags', () => ({ isFeatureEnabled: () => false }));
vi.mock('@/lib/guestMode', () => ({ isGuestMode: () => false }));
vi.mock('@/lib/nativeAdOverlayVisibility', () => ({ blockNativeAdOverlay: () => () => {} }));

import { setOnboardingActive } from '@/services/adDecisionEngine';
import { setAdAuthState, setSplashFinished, subscribeBannerAllowed } from '@/lib/adLifecycle';

afterEach(() => { setOnboardingActive(false); setAdAuthState(false); setSplashFinished(false); });

describe('banner onboarding eligibility', () => {
  it('notifies an eligible signed-in slot when onboarding closes without navigation', () => {
    window.location.hash = '#/stocks';
    setSplashFinished(true);
    setAdAuthState(true);
    setOnboardingActive(true);
    const listener = vi.fn();
    const unsubscribe = subscribeBannerAllowed(listener);
    expect(listener).toHaveBeenLastCalledWith(false);
    setOnboardingActive(false);
    expect(listener).toHaveBeenLastCalledWith(true);
    setOnboardingActive(true);
    expect(listener).toHaveBeenLastCalledWith(false);
    unsubscribe();
  });
});