import { describe, it, expect } from 'vitest';
import { currencyForRegion } from '@/lib/accountCurrency';
import { normalizeDeepLink, notificationLink } from '@/lib/deepLink';

describe('account currency follows region', () => {
  it('India accounts always use rupees', () => {
    expect(currencyForRegion('INDIA')).toBe('INR');
  });
  it('Global accounts use dollars', () => {
    expect(currencyForRegion('GLOBAL')).toBe('USD');
  });
  it('missing region falls back to rupees', () => {
    expect(currencyForRegion(null)).toBe('INR');
  });
});

describe('notification links open the named asset', () => {
  it('reads deep_link when url is missing', () => {
    expect(notificationLink({ deep_link: '/stock/ORCL' })).toBe('/stock/ORCL');
  });
  it('fixes old hash-style stock links', () => {
    expect(notificationLink({ url: '/#/stocks/LALPATHLAB' })).toBe('/stock/LALPATHLAB');
  });
  it('treats home links as not openable', () => {
    expect(notificationLink({ deep_link: '/' })).toBeNull();
  });
  it('normalizes full URLs with a hash route', () => {
    expect(normalizeDeepLink('https://algoinsight.in/#/crypto/NEARUSDT')).toBe('/crypto/NEARUSDT');
  });
});
