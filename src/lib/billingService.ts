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
  purchaseSubscription(opts: { productId: string; offerToken?: string; accountId?: string }): Promise<PurchaseResult>;
  purchaseInApp(opts: { productId: string; quantity?: number; totalAmount?: number; accountId?: string }): Promise<PurchaseResult>;
  consumePurchase(opts: { purchaseToken: string }): Promise<{ consumed: boolean }>;
  queryProductPrices(opts: { products: { productId: string; type: 'subs' | 'inapp' }[] }): Promise<{ prices: string }>;
}

export interface PlayPricingPhase {
  formattedPrice: string;
  priceCurrencyCode: string;
  priceAmountMicros: string | number;
  /** ISO-8601 period, e.g. "P1W", "P1M", "P1Y". */
  billingPeriod: string;
  /** 0 for the recurring final phase, >0 for finite intro/trial phases. */
  billingCycleCount: number;
  /** 1 = INFINITE_RECURRING, 2 = FINITE_RECURRING, 3 = NON_RECURRING. */
  recurrenceMode: number;
}

export interface PlaySubscriptionOffer {
  offerToken: string;
  basePlanId: string | null;
  offerId: string | null;
  offerTags: string[];
  phases: PlayPricingPhase[];
}

export interface PlayProductPrice {
  productId: string;
  type: 'subs' | 'inapp';
  /** Headline recurring base price (last phase of the first offer). */
  formattedPrice: string;
  priceCurrencyCode: string;
  priceAmountMicros: string | number;
  /** Subscription offers (base plan + trial/intro offers). Empty for inapp. */
  offers?: PlaySubscriptionOffer[];
}


const playPriceCache = new Map<string, PlayProductPrice>();
let playPriceCacheAt = 0;
const PLAY_PRICE_TTL = 10 * 60 * 1000; // 10 min safety TTL

export function invalidatePlayPriceCache() {
  playPriceCache.clear();
  playPriceCacheAt = 0;
}

/**
 * Fetch localized formatted prices from Google Play Billing for the given SKUs.
 * On non-native (web) returns an empty map. On native, always queries Play
 * unless a fresh cached copy already covers every requested SKU. Prices
 * reflect the user's Play Store billing country.
 */
export async function fetchPlayPrices(
  products: { productId: string; type: 'subs' | 'inapp' }[],
): Promise<Map<string, PlayProductPrice>> {
  if (!isNative() || products.length === 0) {
    return new Map(playPriceCache);
  }
  const fresh = Date.now() - playPriceCacheAt < PLAY_PRICE_TTL;
  const covered = products.every((p) => playPriceCache.has(p.productId));
  if (fresh && covered) return new Map(playPriceCache);
  try {
    const res = await PlayBilling.queryProductPrices({ products });
    const parsed: PlayProductPrice[] = JSON.parse(res.prices || '[]');
    for (const p of parsed) playPriceCache.set(p.productId, p);
    playPriceCacheAt = Date.now();
  } catch (err) {
    console.warn('queryProductPrices failed', err);
  }
  return new Map(playPriceCache);
}

interface PurchaseResult {
  productId: string;
  purchaseToken: string;
  orderId: string;
  state?: number;
  purchaseTime?: string | number;
  quantity?: number;
  totalAmount?: number;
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
  quantity?: number;
}

type ProductType = 'subs' | 'inapp';
type PendingPurchase = PurchaseResult & { productType: ProductType; queuedAt: number; lastAttemptAt?: number };
type VerificationResult = {
  success: boolean;
  pending?: boolean;
  pendingVerification?: boolean;
  fallbackCredited?: boolean;
  alreadyProcessed?: boolean;
  duplicate?: boolean;
  creditsAdded?: number;
  credits_added?: number;
  monthlyCreditsAdded?: number;
  topupCreditsAdded?: number;
  plan?: string | null;
  balance?: unknown;
  subscriptionActive?: boolean;
  expiryDate?: string | null;
};

// ============ Plugin ============

const PlayBilling = registerPlugin<PlayBillingPlugin>('PlayBilling');

// ============ State ============

let cachedSubscriptions: ActiveSubscription[] = [];
let lastFetchedAt = 0;
const CACHE_TTL = 5 * 60 * 1000; // 5 min
const BACKEND_AD_FREE_KEY = '__backend_ad_free_entitlement';
const PENDING_PURCHASES_KEY = '__google_play_pending_purchases';
const verificationPromises = new Map<string, Promise<VerificationResult>>();
let recoveryTimer: ReturnType<typeof setInterval> | null = null;
let recoveryRunning = false;
const VERIFICATION_RETRY_ATTEMPTS = 10;
const VERIFICATION_RETRY_DELAY_MS = 3000;

// Product IDs that grant ad-free experience
const AD_FREE_PRODUCT_IDS = ['algo_299', 'algo_499'];
const AD_FREE_PLANS = ['trader', 'pro'];

// ============ API ============

function isNative() {
  // Google Play Billing is Android-only. iOS uses StoreKit via appleBillingService.
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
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
  // Ad-free status must be tied to the signed-in app user. Do not use raw
  // Google Play subscriptions here, because they are device/Play-account scoped
  // and can leak a Pro user's entitlement into a normal app account.
  return await refreshAdFreeEntitlementFromBackend();
}

export function setBackendAdFreeCached(adFree: boolean, userId?: string): void {
  let prev: boolean | null = null;
  try { prev = isBackendAdFreeCached(); } catch {}
  try {
    localStorage.setItem(BACKEND_AD_FREE_KEY, JSON.stringify({ adFree, userId, ts: Date.now() }));
  } catch {}
  // Notify banner eligibility only on a real change (not on every refresh).
  try {
    const next = isBackendAdFreeCached();
    if (next !== prev) window.dispatchEvent(new Event('adfree-changed'));
  } catch {}
}

function isBackendAdFreeCached(): boolean {
  try {
    const raw = localStorage.getItem(BACKEND_AD_FREE_KEY);
    if (!raw) return false;
    const { adFree, userId, ts } = JSON.parse(raw);
    if (!Boolean(adFree) || Date.now() - ts > 24 * 60 * 60 * 1000) return false;
    // Require a scoped userId and verify it matches the current session to prevent
    // a pro user's cached ad-free status leaking to another account/device login.
    if (!userId) return false;
    // Find the Supabase auth token for whichever project the app is wired to.
    // Hard-coding the old Lovable project ref (sb-wfqgedgfwyfnqporblww-…) made
    // this check always fail after the migration to the user's own Supabase,
    // which in turn kept Pro-tier accounts showing ads. Scanning for any
    // sb-<ref>-auth-token survives future project migrations too.
    let sessionStr: string | null = null;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && /^sb-[a-z0-9]{10,}-auth-token$/.test(key)) {
          sessionStr = localStorage.getItem(key);
          if (sessionStr) break;
        }
      }
    } catch {}
    if (!sessionStr) return false;
    try {
      const session = JSON.parse(sessionStr);
      const currentUserId = session?.user?.id ?? session?.currentSession?.user?.id;
      return Boolean(currentUserId && currentUserId === userId);
    } catch {
      return false;
    }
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
  return isBackendAdFreeCached();
}

/**
 * Resolve the signed-in user id that MUST be attached to every Play purchase
 * as `obfuscatedAccountId`. Without it, a purchase whose client-side
 * verification never reaches the backend becomes an orphan that cannot be
 * mapped back to an account (see incident: GPA.3317-8296-4800-89633).
 */
async function requirePurchaseAccountId(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const user = data.session?.user;
  if (!user?.id) {
    throw new Error('Please sign in before purchasing so we can link the purchase to your account.');
  }
  // Anonymous (guest) accounts can't own a plan — subscriptions wouldn't
  // survive the "clear app data" or reinstall path. Prompt the user to
  // claim their account with an email first; the claim preserves their
  // trades and attaches future purchases to the real user id.
  const isAnon = (user as unknown as { is_anonymous?: boolean }).is_anonymous === true;
  if (isAnon) {
    const { promptAuth } = await import('@/lib/guestMode');
    promptAuth('Plan upgrade', 'Add an email to your account so your plan and trades carry across devices and reinstalls.');
    throw new Error('Claim your account to upgrade your plan.');
  }
  return user.id;
}

/**
 * Launch subscription purchase flow.
 */
export async function purchaseSubscription(productId: string, offerToken?: string): Promise<PurchaseResult | null> {
  if (!isNative()) return null;
  const accountId = await requirePurchaseAccountId();

  try {
    const result = await PlayBilling.purchaseSubscription({ productId, offerToken, accountId });
    // Google Play Purchase.PurchaseState: 1=PURCHASED, 2=PENDING, 0=UNSPECIFIED
    if (result?.state === 2) {
      purchaseLog('purchase_pending_queued', { productId, purchaseToken: result.purchaseToken });
      queuePendingPurchase(result, 'subs');
      return result;
    }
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
export async function purchaseInApp(productId: string, quantity = 1, totalAmount?: number): Promise<PurchaseResult | null> {
  if (!isNative()) return null;
  const safeQuantity = Math.max(1, Math.min(100, Math.floor(Number(quantity) || 1)));
  const accountId = await requirePurchaseAccountId();

  try {
    console.log('SECOND PURCHASE DEBUG: calling Google Play purchaseInApp', { productId, quantity: safeQuantity, totalAmount });
    const result = await PlayBilling.purchaseInApp({ productId, quantity: safeQuantity, totalAmount, accountId });
    console.log('SECOND PURCHASE DEBUG: Google Play purchaseInApp returned', result);
    if (result?.state === 2) {
      purchaseLog('purchase_pending_queued', { productId, purchaseToken: result.purchaseToken });
      queuePendingPurchase({ ...result, quantity: safeQuantity, totalAmount }, 'inapp');
    }
    return { ...result, quantity: safeQuantity, totalAmount };
  } catch (err: any) {
    console.log('SECOND PURCHASE DEBUG: Google Play purchaseInApp error', { productId, error: err?.message || String(err) });
    if (/Purchase failed:\s*7|ITEM_ALREADY_OWNED|already owned/i.test(err?.message || '')) {
      const owned = await fetchInAppPurchases();
      console.log('SECOND PURCHASE DEBUG: ITEM_ALREADY_OWNED owned purchases', owned);
      const pending = owned.find((purchase) => purchase.productId === productId);
      if (pending) {
          const consumed = await consumePurchase(pending.purchaseToken);
          console.log('SECOND PURCHASE DEBUG: consumed stale owned purchase before retry', { productId, purchaseToken: pending.purchaseToken, consumed });
        if (consumed) {
            const retryResult = await PlayBilling.purchaseInApp({ productId, quantity: safeQuantity, totalAmount, accountId });
            console.log('SECOND PURCHASE DEBUG: Google Play purchaseInApp returned after stale-token consume', retryResult);
            return { ...retryResult, quantity: safeQuantity, totalAmount };
        }
      }
      throw new Error('This credit pack is already owned but not consumed yet. Open Credits again to recover the pending purchase.');
    }
    if (err?.message?.includes('cancelled')) return null;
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
    console.log('STEP 4: Consume attempt', purchaseToken);
    purchaseLog('consume_attempt', { purchaseToken });
    const result = await PlayBilling.consumePurchase({ purchaseToken });
    console.log('STEP 4: Consume result', result.consumed);
    console.log('Consumption status:', { purchaseToken, consumed: result.consumed });
    purchaseLog('consume_result', { purchaseToken, consumed: result.consumed });
    return result.consumed;
  } catch (err: any) {
    console.log('STEP 4: Consume error', { purchaseToken, error: err?.message || String(err) });
    console.log('Consumption status:', { purchaseToken, consumed: false, error: err?.message || String(err) });
    purchaseLog('consume_error', { purchaseToken, error: err?.message || String(err) });
    if (/already consumed|not owned|ITEM_NOT_OWNED|Purchase token was not found/i.test(err?.message || '')) {
      return true;
    }
    return false;
  }
}

function purchaseLog(event: string, details: Record<string, unknown>) {
  console.warn(`[PurchaseLog] ${event}`, details);
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readPendingPurchases(): PendingPurchase[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(PENDING_PURCHASES_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter((p) => p?.purchaseToken && p?.productId && p?.productType) : [];
  } catch {
    return [];
  }
}

function writePendingPurchases(purchases: PendingPurchase[]) {
  try {
    localStorage.setItem(PENDING_PURCHASES_KEY, JSON.stringify(purchases));
  } catch {}
}

export function queuePendingPurchase(purchase: PurchaseResult, productType: ProductType) {
  const pending = readPendingPurchases();
  const existingIndex = pending.findIndex((item) => item.purchaseToken === purchase.purchaseToken);
  const queued: PendingPurchase = {
    productId: purchase.productId,
    purchaseToken: purchase.purchaseToken,
    orderId: purchase.orderId,
    purchaseTime: purchase.purchaseTime,
    state: purchase.state,
    quantity: purchase.quantity,
    totalAmount: purchase.totalAmount,
    productType,
    queuedAt: existingIndex >= 0 ? pending[existingIndex].queuedAt : Date.now(),
    lastAttemptAt: Date.now(),
  };
  if (existingIndex >= 0) pending[existingIndex] = { ...pending[existingIndex], ...queued };
  else pending.push(queued);
  writePendingPurchases(pending);
  purchaseLog('pending_queued', { purchaseToken: purchase.purchaseToken, productId: purchase.productId, productType });
}

function removePendingPurchase(purchaseToken: string) {
  const next = readPendingPurchases().filter((purchase) => purchase.purchaseToken !== purchaseToken);
  writePendingPurchases(next);
  purchaseLog('pending_removed', { purchaseToken });
}

export async function verifyGooglePlayPurchase(result: PurchaseResult, productType: ProductType): Promise<VerificationResult> {
  const existing = verificationPromises.get(result.purchaseToken);
  if (existing) return existing;

  const promise = (async () => {
    const { data: sessionData } = await supabase.auth.getSession();
    const userId = sessionData.session?.user.id;
    if (!userId) throw new Error('Please sign in again before completing purchase verification.');

    purchaseLog('verification_attempt', { purchaseToken: result.purchaseToken, productId: result.productId, orderId: result.orderId, userId, productType });
    console.log('STEP 2: Sending to backend', result.purchaseToken);
    console.log('VERIFY FRONTEND REQUEST:', {
      productId: result.productId,
      quantity: result.quantity ?? 1,
      totalAmount: result.totalAmount ?? null,
      purchaseToken: result.purchaseToken,
      orderId: result.orderId,
      purchaseTime: result.purchaseTime,
      productType,
      userId,
    });
    const { data, error } = await supabase.functions.invoke('verify-payment', {
      body: {
        productId: result.productId,
        quantity: result.quantity ?? 1,
        totalAmount: result.totalAmount ?? null,
        purchaseToken: result.purchaseToken,
        orderId: result.orderId,
        purchaseTime: result.purchaseTime,
        productType,
        userId,
      },
    });

    console.log('STEP 3: Backend response', data);
    console.log('VERIFY FRONTEND RAW RESULT:', { data, error });
    console.log('CREDIT RESULT:', {
      purchaseToken: result.purchaseToken,
      creditsAdded: data?.creditsAdded ?? data?.credits_added ?? 0,
      pendingVerification: Boolean(data?.pendingVerification),
      fallbackCredited: Boolean(data?.fallbackCredited),
    });

    if (error || data?.success === false) {
      const message = data?.error || error?.message || 'Purchase verification failed';
      console.log('WHY PURCHASE IS PENDING:', {
        purchaseToken: result.purchaseToken,
        reason: message,
        functionError: error,
        backendData: data,
      });
      purchaseLog('verification_error', { purchaseToken: result.purchaseToken, productId: result.productId, userId, error: message, data });
      return { success: true, pending: true, pendingVerification: true };
    }

    if (data?.pending || data?.pendingVerification || Number(data?.creditsAdded ?? data?.credits_added ?? 0) === 0) {
      console.log('WHY PURCHASE IS PENDING OR ZERO CREDIT:', {
        purchaseToken: result.purchaseToken,
        pending: data?.pending,
        pendingVerification: data?.pendingVerification,
        creditsAdded: data?.creditsAdded ?? data?.credits_added,
        alreadyProcessed: data?.alreadyProcessed,
        duplicate: data?.duplicate,
        status: data?.status,
        error: data?.error,
      });
    }

    purchaseLog('verification_result', { purchaseToken: result.purchaseToken, productId: result.productId, userId, data });
    return data as VerificationResult;
  })().finally(() => {
    verificationPromises.delete(result.purchaseToken);
  });

  verificationPromises.set(result.purchaseToken, promise);
  return promise;
}

export async function retryVerification(purchase: PurchaseResult, productType: ProductType): Promise<VerificationResult | null> {
  for (let attempt = 1; attempt <= VERIFICATION_RETRY_ATTEMPTS; attempt += 1) {
    await delay(VERIFICATION_RETRY_DELAY_MS);
    const result = await verifyGooglePlayPurchase(purchase, productType).catch((error) => {
      purchaseLog('verification_retry_exception', { purchaseToken: purchase.purchaseToken, productId: purchase.productId, attempt, error: error instanceof Error ? error.message : String(error) });
      return null;
    });

    purchaseLog('verification_retry_result', { purchaseToken: purchase.purchaseToken, productId: purchase.productId, attempt, result });
    if (result?.success && !result.pending && !result.pendingVerification) {
      return result;
    }
  }

  return null;
}

export async function processPurchaseFailSafe(purchase: PurchaseResult, productType: ProductType): Promise<{ verified: VerificationResult; consumed: boolean }> {
  // Queue immediately so that any crash/network failure before we finish is
  // recovered by startPurchaseRecovery() on the next app open. Google will
  // auto-refund unacknowledged/unconsumed purchases after 3 days, so this
  // localStorage queue is our safety net against the refund timeout.
  queuePendingPurchase(purchase, productType);

  // 1. VERIFY + GRANT (backend writes credits / subscription row).
  let verified: VerificationResult | null = await verifyGooglePlayPurchase(purchase, productType).catch((error) => {
    purchaseLog('verification_exception', { purchaseToken: purchase.purchaseToken, productId: purchase.productId, error: error instanceof Error ? error.message : String(error) });
    return null;
  });

  const initialCreditsAdded = Number(verified?.creditsAdded ?? verified?.credits_added ?? 0);
  const initialCredited = Boolean(verified?.success && (initialCreditsAdded > 0 || verified.fallbackCredited || verified.alreadyProcessed || verified.duplicate));

  if (!initialCredited && (!verified || verified.success === false || verified.pending || verified.pendingVerification)) {
    const retryResult = await retryVerification(purchase, productType);
    verified = retryResult ?? verified;
  }

  const finalVerified = verified ?? ({ success: true, pending: true, pendingVerification: true } as VerificationResult);
  const creditsAdded = Number(finalVerified.creditsAdded ?? finalVerified.credits_added ?? 0);
  const wasGranted = Boolean(finalVerified.success && (creditsAdded > 0 || finalVerified.fallbackCredited || finalVerified.alreadyProcessed || finalVerified.duplicate));

  // 2. CONSUME (one-time products) ONLY after the backend granted the item.
  // Spec: "After granting the item in the database, immediately call the
  // Google Play Billing consumePurchase API." Consuming auto-acknowledges,
  // moving Play Console from Pending → Charged/Completed and preventing
  // the 3-day auto-refund. If we consumed BEFORE the grant confirmed and
  // then the grant failed, we would have no way to recover the purchase.
  let consumed = productType === 'subs'; // n/a for subs, treat as "no-op success"
  if (productType === 'inapp' && wasGranted) {
    consumed = await consumePurchase(purchase.purchaseToken);
    if (!consumed) {
      // Leave the token in the pending queue; recovery loop will retry consume.
      purchaseLog('consume_deferred_to_recovery', { purchaseToken: purchase.purchaseToken, productId: purchase.productId });
    }
  } else if (productType === 'inapp') {
    // Backend never confirmed the grant — do NOT consume. The purchase stays
    // owned in Play and the recovery loop / RTDN will finish granting later.
    purchaseLog('consume_skipped_grant_unconfirmed', { purchaseToken: purchase.purchaseToken, productId: purchase.productId, verified: finalVerified });
  }

  // 3. FINALIZE WRITEBACK — durable server-side proof that this token was
  // finalized on-device (consumed for inapp, acknowledged for subs). Without
  // this, google_play_purchases only reflects the pre-consume snapshot from
  // Google's verify response.
  const shouldFinalize = productType === 'subs' ? wasGranted : (wasGranted && consumed);
  if (shouldFinalize) {
    try {
      await supabase.functions.invoke('finalize-google-play-purchase', {
        body: {
          purchaseToken: purchase.purchaseToken,
          consumed: productType === 'inapp' ? consumed : false,
          acknowledged: true,
        },
      });
    } catch (err) {
      purchaseLog('finalize_writeback_failed', { purchaseToken: purchase.purchaseToken, error: err instanceof Error ? err.message : String(err) });
      // Non-fatal — recovery loop will retry the writeback next pass.
    }
  }

  purchaseLog('purchase_processed', { purchaseToken: purchase.purchaseToken, productId: purchase.productId, verified: finalVerified, consumed, wasGranted });

  // Only clear the recovery queue once the purchase is fully finalized:
  //   - subs: backend confirmed grant (server-side ack has already fired)
  //   - inapp: backend confirmed grant AND client-side consume succeeded
  if (shouldFinalize) {
    removePendingPurchase(purchase.purchaseToken);
  }

  return { verified: finalVerified, consumed };
}

export async function recoverPendingPurchases(): Promise<boolean> {
  if (!isNative() || recoveryRunning) return false;
  recoveryRunning = true;
  let changed = false;
  try {
    const [ownedPurchases, pendingPurchases] = await Promise.all([fetchInAppPurchases(), Promise.resolve(readPendingPurchases())]);
    const byToken = new Map<string, PendingPurchase | (InAppPurchase & { productType: ProductType; queuedAt: number })>();
    for (const pending of pendingPurchases) byToken.set(pending.purchaseToken, pending);
    for (const owned of ownedPurchases) byToken.set(owned.purchaseToken, { ...owned, productType: 'inapp', queuedAt: Date.now() });

    for (const purchase of byToken.values()) {
      console.log('PENDING PURCHASE:', purchase.purchaseToken);
      const { verified, consumed } = await processPurchaseFailSafe(purchase, purchase.productType);
      changed = changed || consumed || Boolean(verified.success && !verified.pending && !verified.pendingVerification);
    }
  } finally {
    recoveryRunning = false;
  }
  return changed;
}

export function startPurchaseRecovery() {
  if (!isNative() || recoveryTimer) return;
  recoverPendingPurchases().catch((error) => purchaseLog('recovery_error', { error: error instanceof Error ? error.message : String(error) }));
  const tick = () => recoverPendingPurchases().catch((error) => purchaseLog('recovery_error', { error: error instanceof Error ? error.message : String(error) }));
  // Recovery logic itself is unchanged; it simply does not run while the app is
  // in the background (where the WebView is frozen and the wake-ups pile up).
  // A pending purchase is retried immediately on return to the foreground.
  recoveryTimer = setInterval(() => {
    if (typeof document !== 'undefined' && document.hidden) return;
    void tick();
  }, 30_000);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) void tick();
    });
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
  for (const sub of subs) queuePendingPurchase(sub, 'subs');
  startPurchaseRecovery();
  // Existing users whose purchase was never verified server-side (app killed
  // mid-checkout on an older build) are silently healed here: we replay every
  // Play-owned token through the idempotent verify path at most once a day.
  silentRestoreOnce().catch(() => {});
}

const SILENT_RESTORE_KEY = 'billing_silent_restore_at';

async function silentRestoreOnce(): Promise<void> {
  if (!isNative()) return;
  const { data } = await supabase.auth.getSession();
  if (!data.session?.user?.id) return;
  const last = Number(localStorage.getItem(SILENT_RESTORE_KEY) || 0);
  if (Date.now() - last < 24 * 60 * 60 * 1000) return;
  localStorage.setItem(SILENT_RESTORE_KEY, String(Date.now()));
  const res = await restorePurchases();
  if (res.restored > 0) {
    purchaseLog('silent_restore_healed', { restored: res.restored });
  }
}

// ── Phase E: User-triggered Restore Purchases ──────────────────────────
//
// Re-queries Google Play for every subscription + in-app purchase the signed-
// in Play account owns, then routes each token through the SAME cycle-
// idempotent verification path used by fresh purchases. Because
// `process_google_play_payment` is keyed on (purchase_token, cycle), replaying
// an already-processed token is a no-op — it will NEVER double-credit.
//
// Cross-account tokens now return a structured `purchase_token_owned_by_other_user`
// error from the backend, which we surface to the UI.
export type RestorePurchasesResult = {
  ok: boolean;
  restored: number;
  alreadyActive: number;
  conflicts: number;
  errors: string[];
};

export async function restorePurchases(): Promise<RestorePurchasesResult> {
  if (!isNative()) {
    return { ok: false, restored: 0, alreadyActive: 0, conflicts: 0, errors: ['not_native'] };
  }
  const result: RestorePurchasesResult = { ok: true, restored: 0, alreadyActive: 0, conflicts: 0, errors: [] };
  try {
    const [subs, inapps] = await Promise.all([
      fetchActiveSubscriptions(true),
      fetchInAppPurchases(),
    ]);
    const all: { p: PurchaseResult; t: ProductType }[] = [
      ...subs.map((p) => ({ p, t: 'subs' as ProductType })),
      ...inapps.map((p) => ({ p: p as unknown as PurchaseResult, t: 'inapp' as ProductType })),
    ];
    for (const { p, t } of all) {
      try {
        const { verified } = await processPurchaseFailSafe(p, t);
        const status = (verified as any)?.status as string | undefined;
        if (status === 'purchase_token_owned_by_other_user') {
          result.conflicts += 1;
        } else if (verified?.alreadyProcessed || (verified as any)?.duplicate) {
          result.alreadyActive += 1;
        } else if (verified?.success) {
          result.restored += 1;
        } else {
          result.errors.push((verified as any)?.error || 'verification_failed');
        }
      } catch (err) {
        result.errors.push(err instanceof Error ? err.message : String(err));
      }
    }
    // Refresh cached ad-free/subscription entitlement so the UI updates.
    await refreshAdFreeEntitlementFromBackend();
  } catch (err) {
    result.ok = false;
    result.errors.push(err instanceof Error ? err.message : String(err));
  }
  return result;
}

