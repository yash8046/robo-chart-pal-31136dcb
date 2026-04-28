/**
 * Google Play Billing Service — wraps native BillingPlugin via Capacitor bridge.
 * Provides subscription state, purchase flows, and ad-free entitlement checks.
 */

import { Capacitor, registerPlugin } from '@capacitor/core';
import { supabase } from '@/integrations/supabase/client';

// ============ Types ============

interface PlayBillingPlugin {
  getActiveSubscriptions(): Promise<{ subscriptions: string }>;
  getInAppPurchases(): Promise<{ purchases: string }>;
  purchaseSubscription(opts: { productId: string; offerToken?: string }): Promise<PurchaseResult>;
  purchaseInApp(opts: { productId: string }): Promise<PurchaseResult>;
  consumePurchase(opts: { purchaseToken: string }): Promise<{ consumed: boolean }>;
}

interface PurchaseResult {
  productId: string;
  purchaseToken: string;
  orderId: string;
  state?: number;
  purchaseTime?: string | number;
}

interface ActiveSubscription {
  productId: string;
  purchaseToken: string;
  orderId: string;
  isAcknowledged: boolean;
  purchaseTime?: string | number;
}

interface InAppPurchase {
  productId: string;
  purchaseToken: string;
  orderId: string;
  state?: number;
  isAcknowledged: boolean;
  purchaseTime?: string | number;
}

// ============ Plugin ============

const PlayBilling = registerPlugin<PlayBillingPlugin>('PlayBilling');

// ============ State ============

let cachedSubscriptions: ActiveSubscription[] = [];
let lastFetchedAt = 0;
const CACHE_TTL = 5 * 60 * 1000; // 5 min
const BACKEND_AD_FREE_KEY = '__backend_ad_free_entitlement';

// Product IDs that grant ad-free experience
const AD_FREE_PRODUCT_IDS = ['algo_499'];
const AD_FREE_PLANS = ['pro'];

// ============ API ============

function isNative() {
  return Capacitor.isNativePlatform();
}

/**
 * Fetch active subscriptions from Google Play.
 * Caches result for 5 minutes.
 */
export async function fetchActiveSubscriptions(force = false): Promise<ActiveSubscription[]> {
  if (!isNative()) return [];

  if (!force && cachedSubscriptions.length > 0 && Date.now() - lastFetchedAt < CACHE_TTL) {
    return cachedSubscriptions;
  }

  try {
    const result = await PlayBilling.getActiveSubscriptions();
    cachedSubscriptions = JSON.parse(result.subscriptions || '[]');
    lastFetchedAt = Date.now();

    // Persist locally for offline checks
    try {
      localStorage.setItem('__billing_subs', JSON.stringify({
        subs: cachedSubscriptions,
        ts: Date.now(),
      }));
    } catch {}

    return cachedSubscriptions;
  } catch (err) {
    console.warn('Failed to fetch subscriptions:', err);

    // Fallback to local cache
    try {
      const raw = localStorage.getItem('__billing_subs');
      if (raw) {
        const { subs, ts } = JSON.parse(raw);
        if (Date.now() - ts < 24 * 60 * 60 * 1000) {
          cachedSubscriptions = subs;
          return subs;
        }
      }
    } catch {}

    return [];
  }
}

/**
 * Check if user has an ad-free subscription (₹499 Pro plan).
 */
export async function isAdFreeUser(): Promise<boolean> {
  const subs = await fetchActiveSubscriptions();
  return subs.some(s => AD_FREE_PRODUCT_IDS.includes(s.productId)) || await refreshAdFreeEntitlementFromBackend();
}

export function setBackendAdFreeCached(adFree: boolean, userId?: string): void {
  try {
    localStorage.setItem(BACKEND_AD_FREE_KEY, JSON.stringify({ adFree, userId, ts: Date.now() }));
  } catch {}
}

function isBackendAdFreeCached(): boolean {
  try {
    const raw = localStorage.getItem(BACKEND_AD_FREE_KEY);
    if (!raw) return false;
    const { adFree, ts } = JSON.parse(raw);
    return Boolean(adFree) && Date.now() - ts < 24 * 60 * 60 * 1000;
  } catch {
    return false;
  }
}

export async function refreshAdFreeEntitlementFromBackend(): Promise<boolean> {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const userId = session?.user?.id;
    if (!userId) return isBackendAdFreeCached();

    const [{ data: entitlement }, { data: subscription }] = await Promise.all([
      supabase
        .from('user_entitlements')
        .select('plan,status,current_period_end')
        .eq('user_id', userId)
        .maybeSingle(),
      supabase
        .from('user_subscriptions')
        .select('plan,billing_cycle_end')
        .eq('user_id', userId)
        .maybeSingle(),
    ]);

    const now = new Date();
    const entitlementActive = entitlement?.status === 'active' || entitlement?.status === 'grace';
    const entitlementValid = Boolean(entitlement?.current_period_end) && new Date(entitlement.current_period_end) > now;
    const subscriptionValid = Boolean(subscription?.billing_cycle_end) && new Date(subscription.billing_cycle_end) > now;
    const adFree = (entitlementActive && entitlementValid && AD_FREE_PLANS.includes(entitlement?.plan ?? ''))
      || (subscriptionValid && AD_FREE_PLANS.includes(subscription?.plan ?? ''));

    setBackendAdFreeCached(adFree, userId);
    return adFree;
  } catch {
    return isBackendAdFreeCached();
  }
}

/**
 * Quick synchronous check using cached state. Use after initial fetch.
 */
export function isAdFreeCached(): boolean {
  if (isBackendAdFreeCached()) return true;

  // Check memory cache first
  if (cachedSubscriptions.some(s => AD_FREE_PRODUCT_IDS.includes(s.productId))) {
    return true;
  }

  // Check localStorage fallback
  try {
    const raw = localStorage.getItem('__billing_subs');
    if (raw) {
      const { subs, ts } = JSON.parse(raw);
      if (Date.now() - ts < 24 * 60 * 60 * 1000) {
        return subs.some((s: ActiveSubscription) => AD_FREE_PRODUCT_IDS.includes(s.productId));
      }
    }
  } catch {}

  return false;
}

/**
 * Launch subscription purchase flow.
 */
export async function purchaseSubscription(productId: string, offerToken?: string): Promise<PurchaseResult | null> {
  if (!isNative()) return null;

  try {
    const result = await PlayBilling.purchaseSubscription({ productId, offerToken });
    // Refresh cached state
    await fetchActiveSubscriptions(true);
    return result;
  } catch (err: any) {
    if (err?.message?.includes('cancelled')) return null;
    throw err;
  }
}

/**
 * Launch one-time purchase flow (credit packs).
 */
export async function purchaseInApp(productId: string): Promise<PurchaseResult | null> {
  if (!isNative()) return null;

  try {
    const result = await PlayBilling.purchaseInApp({ productId });
    return result;
  } catch (err: any) {
    if (err?.message?.includes('cancelled')) return null;
    if (/Purchase failed:\s*7|ITEM_ALREADY_OWNED|already owned/i.test(err?.message || '')) {
      const owned = await fetchInAppPurchases();
      const pending = owned.find((purchase) => purchase.productId === productId);
      if (pending) return pending;
      throw new Error('This credit pack is already owned but not consumed yet. Open Credits again to recover the pending purchase.');
    }
    throw err;
  }
}

/**
 * Fetch currently owned one-time purchases. Used to recover credit packs that were
 * paid for but not consumed because backend verification failed.
 */
export async function fetchInAppPurchases(): Promise<InAppPurchase[]> {
  if (!isNative()) return [];

  try {
    const result = await PlayBilling.getInAppPurchases();
    return JSON.parse(result.purchases || '[]');
  } catch (err) {
    console.warn('Failed to fetch in-app purchases:', err);
    return [];
  }
}

/**
 * Consume a one-time purchase (required for consumables like credit packs).
 */
export async function consumePurchase(purchaseToken: string): Promise<boolean> {
  if (!isNative()) return false;

  try {
    const result = await PlayBilling.consumePurchase({ purchaseToken });
    return result.consumed;
  } catch (err: any) {
    if (/already consumed|not owned|ITEM_NOT_OWNED|Purchase token was not found/i.test(err?.message || '')) {
      return true;
    }
    return false;
  }
}

/**
 * Initialize billing — call on app start.
 * Fetches active subs and sets cached state.
 */
export async function initBilling(): Promise<void> {
  if (!isNative()) return;
  await refreshAdFreeEntitlementFromBackend();
  const subs = await fetchActiveSubscriptions(true);
  if (subs.some(s => AD_FREE_PRODUCT_IDS.includes(s.productId))) {
    setBackendAdFreeCached(true);
  }
}
