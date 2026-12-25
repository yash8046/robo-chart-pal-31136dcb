import { describe, expect, it } from 'vitest';
import { Capacitor } from '@capacitor/core';
import { APPLE_NOT_AVAILABLE, assertAppleReachable, getNativeBridgeCallbackUrl, appleAuthErrorMessage, getAppleAuthRuntime, getWebAppleCallbackUrl, readOAuthParams } from '@/lib/appleAuthFlow';

describe('Apple OAuth callback handling', () => {
  it('uses the public same-origin callback without exposing a client id', () => {
    const callback = getWebAppleCallbackUrl('https://algoinsight.in/');
    expect(callback).toBe('https://algoinsight.in/auth/callback');
    expect(callback).not.toContain('com.algo.insight');
  });

  it('never treats a normal browser as native iOS', () => {
    const nativeSpy = vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(false);
    const platformSpy = vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('ios');
    expect(getAppleAuthRuntime()).toBe('web');
    nativeSpy.mockRestore();
    platformSpy.mockRestore();
  });

  it('uses native Apple authentication only in the installed iOS shell', () => {
    const nativeSpy = vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    const platformSpy = vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('ios');
    expect(getAppleAuthRuntime('capacitor:')).toBe('ios-native');
    nativeSpy.mockRestore();
    platformSpy.mockRestore();
  });

  it('keeps an HTTPS WKWebView on browser OAuth even if Capacitor is misdetected', () => {
    const nativeSpy = vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    const platformSpy = vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('ios');
    expect(getAppleAuthRuntime('https:')).toBe('web');
    nativeSpy.mockRestore();
    platformSpy.mockRestore();
  });

  it('reads authorization codes from hosted callbacks', () => {
    const result = readOAuthParams('https://algoinsight.in/auth/callback?code=one-time-code');
    expect(result.code).toBe('one-time-code');
    expect(result.error).toBeNull();
  });

  it('reads token callbacks used by the Android relay', () => {
    const result = readOAuthParams('https://algoinsight.in/auth/callback#access_token=a&refresh_token=b');
    expect(result.accessToken).toBe('a');
    expect(result.refreshToken).toBe('b');
  });

  it('maps cancellation without masking provider errors', () => {
    expect(appleAuthErrorMessage('access_denied: user cancelled')).toBe('Apple authentication was cancelled.');
    expect(appleAuthErrorMessage('invalid_client')).toBe('invalid_client');
  });

  it('uses a distinct post-authentication setup error', () => {
    expect(appleAuthErrorMessage('profile setup failed')).toBe(
      "Authentication succeeded, but we couldn't finish setting up your account.",
    );
  });
});
describe('native bridge callback', () => {
  it('returns the app to the installed shell through the allow-listed https callback', () => {
    expect(getNativeBridgeCallbackUrl()).toBe('https://algoinsight.in/auth/callback?native=1');
  });
});

describe('before the user leaves for Apple', () => {
  const answer = (response: unknown) => vi.stubGlobal('fetch', vi.fn(async () => {
    if (response instanceof Error) throw response;
    return response;
  }));
  afterEach(() => vi.unstubAllGlobals());

  it('goes on when the backend redirects to Apple', async () => {
    answer({ type: 'opaqueredirect', status: 0 });
    await expect(assertAppleReachable('https://backend/authorize')).resolves.toBeUndefined();
  });

  it('stops with a usable message when the provider is not set up', async () => {
    answer({ type: 'cors', status: 400 });
    await expect(assertAppleReachable('https://backend/authorize')).rejects.toThrow(APPLE_NOT_AVAILABLE);
  });

  it('does not block the sign-in when it cannot ask', async () => {
    answer(new TypeError('Failed to fetch'));
    await expect(assertAppleReachable('https://backend/authorize')).resolves.toBeUndefined();
    answer({ type: 'cors', status: 503 });
    await expect(assertAppleReachable('https://backend/authorize')).resolves.toBeUndefined();
  });
});
