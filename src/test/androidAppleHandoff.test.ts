import { describe, expect, it, vi } from 'vitest';
import { Capacitor } from '@capacitor/core';
import { buildNativeAppLink, getAppleAuthRuntime, getNativeBridgeCallbackUrl } from '@/lib/appleAuthFlow';

describe('Android Apple sign-in hand-back', () => {
  it('routes the installed Android app through the allow-listed https bridge, never the custom scheme or root', () => {
    const url = getNativeBridgeCallbackUrl();
    expect(url).toBe('https://algoinsight.in/auth/callback?native=1');
    expect(url).not.toMatch(/^com\.algo\.insight:/);
  });

  it('treats the Android shell as native, not as a website', () => {
    const n = vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    const p = vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('android');
    expect(getAppleAuthRuntime('https:')).toBe('android-native');
    n.mockRestore(); p.mockRestore();
  });

  it('builds an Android intent bound to the app package with the tokens', () => {
    const link = buildNativeAppLink({ accessToken: 'a.b.c', refreshToken: 'r1' }, true);
    expect(link.startsWith('intent://auth/callback?')).toBe(true);
    expect(link).toContain('package=com.algo.insight');
    const q = new URLSearchParams(link.split('?')[1].split('#')[0]);
    expect(q.get('access_token')).toBe('a.b.c');
    expect(q.get('refresh_token')).toBe('r1');
  });

  it('hands cancellations back to the app as an error without tokens', () => {
    const link = buildNativeAppLink({ error: 'access_denied' }, true);
    const q = new URLSearchParams(link.split('?')[1].split('#')[0]);
    expect(q.get('error')).toBe('access_denied');
    expect(q.get('access_token')).toBeNull();
  });

  it('uses the custom scheme for non-Android handoff', () => {
    expect(buildNativeAppLink({ error: 'x' }, false)).toBe('com.algo.insight://auth/callback?error=x');
  });
});

describe('Android Apple PKCE handoff', () => {
  it('forwards only a one-time code, never tokens', () => {
    const link = buildNativeAppLink({ code: 'abc-123' }, true);
    const q = new URLSearchParams(link.split('?')[1].split('#')[0]);
    expect(q.get('code')).toBe('abc-123');
    expect(q.get('access_token')).toBeNull();
    expect(q.get('refresh_token')).toBeNull();
  });
});
