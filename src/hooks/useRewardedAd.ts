import { useCallback, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { showRewardedAd, trackActionForAd } from '@/lib/adService';
import { AD_CREDITS_USED_UP, adCreditsUsedUp, refreshCredits, useCredits } from '@/hooks/useCredits';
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
  const { credits, hasEnoughCredits, claimAdCredit, deductCredits } = useCredits();
  const [showLowCreditsPopup, setShowLowCreditsPopup] = useState(false);
  const [showConfirmPopup, setShowConfirmPopup] = useState(false);
  const pendingCallbackRef = useRef<(() => void | boolean | string | Promise<void | boolean | string>) | null>(null);

  const gateWithAd = useCallback(async (callback: () => void | boolean | string | Promise<void | boolean | string>) => {
    if (pendingRef.current) return;
    // Guests must sign in before consuming credits (AI insight, backtests, etc.).
    if (!requireAuth(featureName, 'Sign in to use this feature and earn credits.')) return;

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
    if (adCreditsUsedUp()) {
      toast.info(AD_CREDITS_USED_UP);
      return;
    }
    try {
      const ad = await showRewardedAd(featureName).catch(() => null);
      // The website has no ads and keeps its free credit; in the app the credit is for watching one.
      if (Capacitor.isNativePlatform() && !(ad?.granted && ad.adShown)) {
        toast.error(ad?.message === 'closed-early' ? 'Watch the full ad to earn the credit.' : 'No ad is available right now. Please try again in a moment.');
        return;
      }
      const reward = await claimAdCredit();
      if (!reward.ok) {
        toast.error(reward.message ?? 'Could not add reward credit. Please try again.');
        return;
      }
      toast.success('Earned 1 credit!');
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
  }, [featureName, claimAdCredit]);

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

