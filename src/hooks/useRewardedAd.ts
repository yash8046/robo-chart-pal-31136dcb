import { useCallback, useRef, useState } from 'react';
import { showRewardedAd } from '@/lib/adService';
import { useCredits } from '@/hooks/useCredits';
import { toast } from 'sonner';

/**
 * Hook to gate a feature behind credits.
 * If user has enough credits → deduct and proceed (NO ad).
 * If credits are low → show a popup with options: Watch Ad or Buy Credits.
 */
export function useRewardedAd(featureName: string = 'AI Insight', creditCost: number = 2) {
  const pendingRef = useRef(false);
  const { credits, deductCredits, hasEnoughCredits, addCredits } = useCredits();
  const [showLowCreditsPopup, setShowLowCreditsPopup] = useState(false);
  const pendingCallbackRef = useRef<(() => void) | null>(null);

  const gateWithAd = useCallback(async (callback: () => void) => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    try {
      if (!hasEnoughCredits(creditCost)) {
        // Show popup instead of just a toast
        pendingCallbackRef.current = callback;
        setShowLowCreditsPopup(true);
        return;
      }

      // Has enough credits → deduct and proceed, NO ad
      const success = await deductCredits(creditCost, featureName);
      if (!success) {
        toast.error('Failed to deduct credits. Please try again.');
        return;
      }

      callback();
    } finally {
      pendingRef.current = false;
    }
  }, [featureName, creditCost, deductCredits, hasEnoughCredits]);

  const handleWatchAd = useCallback(async () => {
    try {
      try {
        await showRewardedAd(featureName);
      } catch {
        // Ad not available on web — grant anyway
      }
      const success = await addCredits(2, 'ad_reward');
      if (success) {
        toast.success('Earned 2 credits!');
      } else {
        toast.error('Please wait before watching another ad.');
      }
    } catch {
      toast.error('Something went wrong. Try again.');
    }
    setShowLowCreditsPopup(false);

    // If now has enough credits, retry the action
    const cb = pendingCallbackRef.current;
    pendingCallbackRef.current = null;
    if (cb && hasEnoughCredits(creditCost)) {
      const success = await deductCredits(creditCost, featureName);
      if (success) cb();
    }
  }, [featureName, creditCost, addCredits, deductCredits, hasEnoughCredits]);

  const dismissPopup = useCallback(() => {
    setShowLowCreditsPopup(false);
    pendingCallbackRef.current = null;
  }, []);

  return {
    gateWithAd,
    credits,
    showLowCreditsPopup,
    handleWatchAd,
    dismissPopup,
    creditCost,
  };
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
