import { describe, expect, it } from 'vitest';
import { appleAuthErrorMessage, readOAuthParams } from '@/lib/appleAuthFlow';

describe('Apple OAuth callback handling', () => {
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