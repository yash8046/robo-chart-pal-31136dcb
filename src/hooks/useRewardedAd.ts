import { useCallback, useRef } from 'react';
import { showRewardedAd } from '@/lib/adService';
import { useCredits } from '@/hooks/useCredits';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

/**
 * Hook to gate a feature behind credits + optional rewarded ad.
 * Costs 2 credits per use. If insufficient, redirects to /credits.
 */
export function useRewardedAd(featureName: string = 'AI Insight') {
  const pendingRef = useRef(false);
  const { credits, deductCredits, hasEnoughCredits } = useCredits();

  const gateWithAd = useCallback(async (callback: () => void) => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    try {
      if (!hasEnoughCredits(2)) {
        toast.error(`Insufficient credits for ${featureName}. You need 2 credits.`, {
          action: { label: 'Get Credits', onClick: () => window.location.href = '/credits' },
        });
        return;
      }

      // Try to show ad first for extra engagement, but don't block on failure
      try {
        await showRewardedAd(featureName);
      } catch {
        // Ad failed — continue anyway
      }

      // Deduct credits server-side
      const success = await deductCredits(2, featureName);
      if (success) {
        callback();
      } else {
        toast.error('Failed to deduct credits. Please try again.');
      }
    } finally {
      pendingRef.current = false;
    }
  }, [featureName, deductCredits, hasEnoughCredits]);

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
