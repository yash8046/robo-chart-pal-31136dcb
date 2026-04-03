import { useCallback, useRef } from 'react';
import { showRewardedAd } from '@/lib/adService';
import { useCredits } from '@/hooks/useCredits';
import { toast } from 'sonner';

/**
 * Hook to gate a feature behind credits + optional rewarded ad.
 * Accepts a custom credit cost (default 2).
 */
export function useRewardedAd(featureName: string = 'AI Insight', creditCost: number = 2) {
  const pendingRef = useRef(false);
  const { credits, deductCredits, hasEnoughCredits } = useCredits();

  const gateWithAd = useCallback(async (callback: () => void) => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    try {
      if (!hasEnoughCredits(creditCost)) {
        toast.error(`Insufficient credits for ${featureName}. You need ${creditCost} credit${creditCost !== 1 ? 's' : ''}.`, {
          action: { label: 'Get Credits', onClick: () => window.location.href = '/credits' },
        });
        return;
      }

      // Deduct credits server-side first
      const success = await deductCredits(creditCost, featureName);
      if (!success) {
        toast.error('Failed to deduct credits. Please try again.');
        return;
      }

      // Try to show ad after deduction for engagement, but don't block on failure
      try {
        await showRewardedAd(featureName);
      } catch {
        // Ad failed — continue anyway, credits already deducted
      }

      callback();
    } finally {
      pendingRef.current = false;
    }
  }, [featureName, creditCost, deductCredits, hasEnoughCredits]);

  return { gateWithAd, credits };
}

/**
 * Hook to show an interstitial ad (no gating, fire-and-forget).
 */
export function useInterstitialAd() {
  const pendingRef = useRef(false);

  const showInterstitial = useCallback(async () => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    try {
      const { showInterstitialAd } = await import('@/lib/adService');
      await showInterstitialAd();
    } catch {
      // silently ignore
    } finally {
      pendingRef.current = false;
    }
  }, []);

  return { showInterstitial };
}
