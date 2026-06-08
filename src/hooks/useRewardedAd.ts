import { useCallback, useRef, useState } from 'react';
import { showRewardedAd, showAdAfterAction, trackActionForAd } from '@/lib/adService';
import { useCredits } from '@/hooks/useCredits';
import { refreshCredits } from '@/hooks/useCredits';
import { toast } from 'sonner';
import { requireAuth } from '@/lib/guestMode';

/**
 * Hook to gate a feature behind credits.
 * Flow:
 * 1. User clicks action → show confirmation popup ("Use X credits?")
 * 2. User confirms → deduct credits & proceed
 * 3. If credits are insufficient → show low-credits popup (watch ad / buy)
 */
export function useRewardedAd(featureName: string = 'AI Insight', creditCost: number = 2) {
  const pendingRef = useRef(false);
  const { credits, hasEnoughCredits, addCredits, deductCredits } = useCredits();
  const [showLowCreditsPopup, setShowLowCreditsPopup] = useState(false);
  const [showConfirmPopup, setShowConfirmPopup] = useState(false);
  const pendingCallbackRef = useRef<(() => void | boolean | string | Promise<void | boolean | string>) | null>(null);

  const gateWithAd = useCallback(async (callback: () => void | boolean | string | Promise<void | boolean | string>) => {
    if (pendingRef.current) return;
    // Guests must sign in before consuming credits (AI insight, backtests, etc.).
    if (!requireAuth(featureName, 'Sign in to use this feature and earn daily credits.')) return;

    if (!hasEnoughCredits(creditCost)) {
      pendingCallbackRef.current = callback;
      setShowLowCreditsPopup(true);
      return;
    }

    pendingCallbackRef.current = callback;
    setShowConfirmPopup(true);
  }, [creditCost, featureName, hasEnoughCredits]);

  const handleConfirm = useCallback(async () => {
    setShowConfirmPopup(false);
    const cb = pendingCallbackRef.current;
    pendingCallbackRef.current = null;
    if (!cb) return;

    pendingRef.current = true;
    try {
      // Callback return-value convention:
      //   false             -> cancelled / failed, do NOT charge
      //   true              -> success, client should deduct credits here
      //                        (local-only ops: backtests, cached AI hits)
      //   'server' | other  -> server already deducted (or nothing to charge);
      //                        just refresh balance from server
      const result = await Promise.resolve(cb());
      if (result === false) return;

      if (result === true) {
        const ok = await deductCredits(creditCost, featureName);
        if (!ok) refreshCredits().catch(() => {});
      } else {
        refreshCredits().catch(() => {});
      }
      trackActionForAd(featureName);
    } finally {
      pendingRef.current = false;
    }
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
        // Ad not available on web — continue
      }
      const success = await addCredits(1, 'ad_reward');
      if (success) {
        toast.success('Earned 1 credit!');
      } else {
        toast.error('Could not add reward credit. Please try again.');
      }
    } catch {
      toast.error('Something went wrong. Try again.');
    }
    setShowLowCreditsPopup(false);

    const cb = pendingCallbackRef.current;
    if (cb) {
      setShowConfirmPopup(true);
    } else {
      pendingCallbackRef.current = null;
    }
  }, [featureName, addCredits]);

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

/**
 * Hook to show an ad after a non-core action (trade, SIP, backtest completion).
 * Returns a fire-and-forget function.
 */
export function usePostActionAd() {
  const pendingRef = useRef(false);

  const triggerPostActionAd = useCallback(async (delayMs = 2500) => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    try {
      await showAdAfterAction(delayMs);
    } catch {
      // silently ignore — never block UX
    } finally {
      pendingRef.current = false;
    }
  }, []);

  return { triggerPostActionAd };
}
