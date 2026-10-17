import { describe, it, expect } from 'vitest';
import { useAdSystem } from '@/config/adSystem';
import { canShowAd } from '@/services/adDecisionEngine';

describe('rewarded ads for paid ad-free plans (Pro/Elite)', () => {
  it('allows a rewarded ad for an ad-free user even if saved config says block premium', () => {
    useAdSystem.getState().updatePlacement('reward_credits', { requirePremiumUserFalse: true, enabled: true });
    const res = canShowAd('reward_credits', { isAdFree: true });
    expect(res.reason).not.toBe('premium-user');
  });

  it('still blocks interstitials for ad-free users', () => {
    useAdSystem.getState().updatePlacement('post_trade', { requirePremiumUserFalse: true, enabled: true });
    const res = canShowAd('post_trade', { isAdFree: true });
    expect(res).toEqual({ allow: false, reason: 'premium-user' });
  });
});
