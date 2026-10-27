import { describe, expect, it } from 'vitest';
import { STORE_LINKS, WEB_APP_URL } from '@/lib/storeLinks';

describe('official website app destinations', () => {
  it('uses the supplied Apple listing without changing its app ID', () => {
    expect(STORE_LINKS.apple).toBe('https://apps.apple.com/us/app/algoinsight-ai-stock-crypto/id6808922826');
  });
  it('preserves the existing Google Play package listing', () => {
    expect(STORE_LINKS.google).toBe('https://play.google.com/store/apps/details?id=com.algo.insight');
  });
  it('preserves the established web app fallback', () => {
    expect(WEB_APP_URL).toBe('/?app=1#/');
  });
});