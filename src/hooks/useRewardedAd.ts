import { useCallback, useRef, useState } from 'react';
import { showRewardedAd } from '@/lib/adService';
import { useCredits } from '@/hooks/useCredits';
import { toast } from 'sonner';

/**
 * Hook to gate a feature behind credits.
 * Flow:
 * 1. User clicks action → show confirmation popup ("Use X credits?")
 * 2. User confirms → deduct credits & proceed
 * 3. If credits are insufficient → show low-credits popup (watch ad / buy)
 */
export function useRewardedAd(featureName: string = 'AI Insight', creditCost: number = 2) {
  const pendingRef = useRef(false);
  const { credits, deductCredits, hasEnoughCredits, addCredits } = useCredits();
  const [showLowCreditsPopup, setShowLowCreditsPopup] = useState(false);
  const [showConfirmPopup, setShowConfirmPopup] = useState(false);
  const pendingCallbackRef = useRef<(() => void) | null>(null);

  const gateWithAd = useCallback(async (callback: () => void) => {
    if (pendingRef.current) return;

    if (!hasEnoughCredits(creditCost)) {
      // Not enough credits → show low credits popup
      pendingCallbackRef.current = callback;
      setShowLowCreditsPopup(true);
      return;
    }

    // Has enough credits → show confirmation popup
    pendingCallbackRef.current = callback;
    setShowConfirmPopup(true);
  }, [creditCost, hasEnoughCredits]);

  const handleConfirm = useCallback(async () => {
    setShowConfirmPopup(false);
    const cb = pendingCallbackRef.current;
    pendingCallbackRef.current = null;
    if (!cb) return;

    pendingRef.current = true;
    // Fire callback IMMEDIATELY for instant UI feedback (optimistic)
    cb();
    // Deduct credits in background
    deductCredits(creditCost, featureName).then(success => {
      if (!success) {
        toast.error('Credit deduction failed. Please try again.');
      }
    }).finally(() => {
      pendingRef.current = false;
    });
  }, [featureName, creditCost, deductCredits]);

  const dismissConfirm = useCallback(() => {
    setShowConfirmPopup(false);
    pendingCallbackRef.current = null;
  }, []);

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

    // If now has enough credits, show confirmation
    const cb = pendingCallbackRef.current;
    if (cb && hasEnoughCredits(creditCost)) {
      setShowConfirmPopup(true);
    } else {
      pendingCallbackRef.current = null;
    }
  }, [featureName, creditCost, addCredits, hasEnoughCredits]);

  const dismissPopup = useCallback(() => {
    setShowLowCreditsPopup(false);
    pendingCallbackRef.current = null;
  }, []);

  return {
    gateWithAd,
    credits,
    showLowCreditsPopup,
    showConfirmPopup,
    handleConfirm,
    dismissConfirm,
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
