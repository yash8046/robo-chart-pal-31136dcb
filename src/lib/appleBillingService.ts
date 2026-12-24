/**
 * Apple App Store billing (StoreKit 2) — iOS only.
 *
 * Mirrors the safety model of `billingService.ts` (Google Play):
 *  - every purchase carries the signed-in user id as `appAccountToken`
 *    (Apple's equivalent of Play's obfuscatedAccountId) so a purchase can
 *    always be mapped back to an account,
 *  - the StoreKit transaction is NEVER finished before the backend verified it,
 *  - unverified transactions are queued locally and retried on a timer,
 *  - restore replays every owned transaction through the same idempotent
 *    verification path, so it can never double-credit.
 *
 * Android (Google Play) and web (Razorpay) flows are untouched.
 */

import { Capacitor, registerPlugin } from '@capacitor/core';
import { supabase } from '@/integrations/supabase/client';
import { readSupabaseErrorPayload } from '@/lib/supabaseErrorPayload';

// ============ Native bridge ============

export interface AppleProductInfo {
  productId: string;
  type: 'subs' | 'inapp';
  displayPrice: string;
  price: number;
  currencyCode: string;
  /** ISO-8601-ish period descriptor, e.g. "P1M" / "P1Y". */
  subscriptionPeriod?: string;
  introductoryOffer?: { displayPrice: string; period: string; paymentMode: string } | null;
}

export interface AppleTransactionResult {
  transactionId: string;
  originalTransactionId?: string;
  productId: string;
  purchaseDate?: number;
  expirationDate?: number | null;
  /** true when StoreKit reports the purchase is pending (Ask to Buy / SCA). */
  pending?: boolean;
}

interface AppleBillingPlugin {
  isAvailable(): Promise<{ available: boolean }>;
  getProducts(opts: { productIds: string[] }): Promise<{ products: string }>;
  purchase(opts: { productId: string; appAccountToken: string; quantity?: number }): Promise<AppleTransactionResult>;
  /** Transactions StoreKit still considers unfinished (crash / offline safety net). */
  getUnfinishedTransactions(): Promise<{ transactions: string }>;
  /** Every transaction currently entitled to this Apple ID. */
  getCurrentEntitlements(): Promise<{ transactions: string }>;
  finishTransaction(opts: { transactionId: string }): Promise<{ finished: boolean }>;
  /** Opens Apple's native manage-subscriptions sheet. */
  showManageSubscriptions(): Promise<void>;
  /** Apple's own rating prompt (custom ones are disallowed, 5.6.1). */
  requestReview(): Promise<void>;
}

const AppleBilling = registerPlugin<AppleBillingPlugin>('AppleBilling');

// ============ State ============

const PENDING_KEY = '__apple_pending_transactions';
const priceCache = new Map<string, AppleProductInfo>();
let priceCacheAt = 0;
const PRICE_TTL = 10 * 60 * 1000;
let recoveryTimer: ReturnType<typeof setInterval> | null = null;
let recoveryRunning = false;
const verificationPromises = new Map<string, Promise<AppleVerificationResult>>();

export type AppleVerificationResult = {
  success: boolean;
  status?: string;
  error?: string;
  retryable?: boolean;
  alreadyProcessed?: boolean;
  duplicate?: boolean;
  creditsAdded?: number;
  credits_added?: number;
  plan?: string | null;
  subscriptionActive?: boolean;
  expiryDate?: string | null;
};

export function isAppleStore(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios';
}

function log(event: string, details: Record<string, unknown> = {}) {
  console.warn(`[AppleBilling] ${event}`, details);
}

// ============ Pricing ============

export function invalidateApplePriceCache() {
  priceCache.clear();
  priceCacheAt = 0;
}

export async function fetchAppleProducts(productIds: string[]): Promise<Map<string, AppleProductInfo>> {
  if (!isAppleStore() || productIds.length === 0) return new Map(priceCache);
  const fresh = Date.now() - priceCacheAt < PRICE_TTL;
  const covered = productIds.every((id) => priceCache.has(id));
  if (fresh && covered) return new Map(priceCache);
  try {
    const res = await AppleBilling.getProducts({ productIds });
    const parsed: AppleProductInfo[] = JSON.parse(res.products || '[]');
    for (const p of parsed) priceCache.set(p.productId, p);
    priceCacheAt = Date.now();
  } catch (err) {
    log('get_products_failed', { error: err instanceof Error ? err.message : String(err) });
  }
  return new Map(priceCache);
}

// ============ Pending queue ============

type PendingApple = AppleTransactionResult & { queuedAt: number; lastAttemptAt?: number };

function readPending(): PendingApple[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(PENDING_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter((t) => t?.transactionId) : [];
  } catch {
    return [];
  }
}

function writePending(list: PendingApple[]) {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify(list));
  } catch {}
}

export function queueAppleTransaction(tx: AppleTransactionResult) {
  const pending = readPending();
  const idx = pending.findIndex((t) => t.transactionId === tx.transactionId);
  const entry: PendingApple = {
    ...tx,
    queuedAt: idx >= 0 ? pending[idx].queuedAt : Date.now(),
    lastAttemptAt: Date.now(),
  };
  if (idx >= 0) pending[idx] = { ...pending[idx], ...entry };
  else pending.push(entry);
  writePending(pending);
}

function removePending(transactionId: string) {
  writePending(readPending().filter((t) => t.transactionId !== transactionId));
}

// ============ Verification ============

/**
 * Verify a transaction with the backend. Deduplicated per transactionId so
 * concurrent callers (purchase + recovery timer) never double-post.
 */
export async function verifyAppleTransaction(transactionId: string): Promise<AppleVerificationResult> {
  const existing = verificationPromises.get(transactionId);
  if (existing) return existing;

  const promise = (async (): Promise<AppleVerificationResult> => {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session) {
      return { success: false, error: 'Please sign in to complete your purchase.', retryable: true };
    }
    const { data, error } = await supabase.functions.invoke('verify-apple-purchase', {
      body: { transactionId },
    });
    if (error) {
      const message = (await readSupabaseErrorPayload(error))?.error ?? error.message;
      log('verify_failed', { transactionId, error: message });
      return { success: false, error: message, retryable: true };
    }
    return (data ?? { success: false, error: 'empty_response', retryable: true }) as AppleVerificationResult;
  })();

  verificationPromises.set(transactionId, promise);
  try {
    return await promise;
  } finally {
    verificationPromises.delete(transactionId);
  }
}

/**
 * Verify → finish. StoreKit requires `finish()` only AFTER the content has been
 * delivered; anything we cannot verify stays unfinished so Apple re-delivers it.
 */
export async function processAppleTransaction(tx: AppleTransactionResult): Promise<{
  verified: AppleVerificationResult;
  finished: boolean;
}> {
  // Ask to Buy / SCA purchases arrive without a transaction id; StoreKit
  // delivers the real transaction later through the unfinished-transaction
  // sweep, so there is nothing to verify or finish yet.
  if (!tx.transactionId) {
    return {
      verified: {
        success: false,
        status: 'pending',
        error: 'Your purchase is awaiting approval. Credits are added automatically once Apple confirms it.',
        retryable: true,
      },
      finished: false,
    };
  }
  queueAppleTransaction(tx);
  const verified = await verifyAppleTransaction(tx.transactionId);

  const terminal = verified.success
    || verified.alreadyProcessed
    || verified.status === 'transaction_owned_by_other_user'
    || verified.status === 'revoked'
    || verified.status === 'unknown_product'
    || verified.status === 'bundle_mismatch'
    || verified.status === 'not_purchaser'
    // A subscription period that already ended can never be granted; finishing it
    // stops StoreKit re-delivering it every 30s. Current periods arrive separately.
    || verified.status === 'expired';

  let finished = false;
  if (terminal) {
    try {
      const res = await AppleBilling.finishTransaction({ transactionId: tx.transactionId });
      finished = Boolean(res?.finished);
    } catch (err) {
      log('finish_failed', { transactionId: tx.transactionId, error: err instanceof Error ? err.message : String(err) });
    }
    removePending(tx.transactionId);
  }
  return { verified, finished };
}

// ============ Purchase ============

async function requireUserId(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const userId = data.session?.user?.id;
  if (!userId) throw new Error('Please sign in before purchasing so we can link the purchase to your account.');
  return userId;
}

/**
 * StoreKit reports a missing/unapproved product as an empty result, which the
 * native bridge turns into `unknown_product: <id>`. Translate it into copy the
 * user (and we) can act on instead of leaking the raw plugin error.
 */
function describeAppleError(err: any, productId: string): string {
  const raw = String(err?.message || err || '');
  if (/unknown_product/i.test(raw)) {
    console.error('[apple-billing] product not available from App Store', { productId });
    return "This item isn't available from the App Store right now. Please try again later.";
  }
  // Native errors carry a machine prefix ("purchase_failed: …").
  return raw.replace(/^[a-z_]+:\s*/, '') || 'The App Store purchase could not be completed.';
}

export async function purchaseAppleSubscription(productId: string): Promise<AppleTransactionResult | null> {
  if (!isAppleStore()) return null;
  const appAccountToken = await requireUserId();
  try {
    const result = await AppleBilling.purchase({ productId, appAccountToken });
    if (!result) return null;
    if (result.pending) {
      // Ask to Buy / SCA: no transaction id yet — StoreKit re-delivers it later.
      if (result.transactionId) queueAppleTransaction(result);
      log('purchase_pending', { productId });
      return result;
    }
    if (!result.transactionId) return null;
    return result;
  } catch (err: any) {
    if (/cancel/i.test(err?.message || '')) return null;
    throw new Error(describeAppleError(err, productId));
  }
}

export async function purchaseAppleProduct(productId: string, quantity = 1): Promise<AppleTransactionResult | null> {
  if (!isAppleStore()) return null;
  const appAccountToken = await requireUserId();
  const safeQuantity = Math.max(1, Math.min(10, Math.floor(Number(quantity) || 1)));
  try {
    const result = await AppleBilling.purchase({ productId, appAccountToken, quantity: safeQuantity });
    if (!result) return null;
    if (result.pending) {
      if (result.transactionId) queueAppleTransaction(result);
      return result;
    }
    if (!result.transactionId) return null;
    return result;
  } catch (err: any) {
    if (/cancel/i.test(err?.message || '')) return null;
    throw new Error(describeAppleError(err, productId));
  }
}

// ============ Recovery / restore ============

export async function recoverAppleTransactions(): Promise<boolean> {
  if (!isAppleStore() || recoveryRunning) return false;
  recoveryRunning = true;
  let changed = false;
  try {
    // StoreKit is the source of truth for unfinished transactions; our local
    // queue only covers the window before StoreKit surfaces them.
    let native: AppleTransactionResult[] = [];
    try {
      const res = await AppleBilling.getUnfinishedTransactions();
      native = JSON.parse(res.transactions || '[]');
    } catch {}

    const byId = new Map<string, AppleTransactionResult>();
    for (const tx of [...readPending(), ...native]) byId.set(tx.transactionId, tx);

    for (const tx of byId.values()) {
      const { verified, finished } = await processAppleTransaction(tx);
      changed = changed || finished || Boolean(verified.success);
    }
  } catch (err) {
    log('recovery_error', { error: err instanceof Error ? err.message : String(err) });
  } finally {
    recoveryRunning = false;
  }
  return changed;
}

export type AppleRestoreResult = {
  ok: boolean;
  restored: number;
  alreadyActive: number;
  conflicts: number;
  errors: string[];
};

export async function restoreApplePurchases(): Promise<AppleRestoreResult> {
  if (!isAppleStore()) return { ok: false, restored: 0, alreadyActive: 0, conflicts: 0, errors: ['not_ios'] };
  const result: AppleRestoreResult = { ok: true, restored: 0, alreadyActive: 0, conflicts: 0, errors: [] };
  try {
    const res = await AppleBilling.getCurrentEntitlements();
    const entitlements: AppleTransactionResult[] = JSON.parse(res.transactions || '[]');
    for (const tx of entitlements) {
      try {
        const { verified } = await processAppleTransaction(tx);
        if (verified.status === 'transaction_owned_by_other_user') result.conflicts += 1;
        else if (verified.alreadyProcessed || verified.duplicate) result.alreadyActive += 1;
        else if (verified.success) result.restored += 1;
        else result.errors.push(verified.error || 'verification_failed');
      } catch (err) {
        result.errors.push(err instanceof Error ? err.message : String(err));
      }
    }
    await recoverAppleTransactions();
  } catch (err) {
    result.ok = false;
    result.errors.push(err instanceof Error ? err.message : String(err));
  }
  return result;
}

export async function openAppleManageSubscriptions(): Promise<void> {
  if (!isAppleStore()) return;
  try {
    await AppleBilling.showManageSubscriptions();
  } catch (err) {
    log('manage_subscriptions_failed', { error: err instanceof Error ? err.message : String(err) });
  }
}

/** iOS decides whether the prompt appears; there is no result to act on. */
export async function requestAppleReview(): Promise<void> {
  if (!isAppleStore()) return;
  try { await AppleBilling.requestReview(); } catch { /* older binary */ }
}

// ============ Init ============

export async function initAppleBilling(): Promise<void> {
  if (!isAppleStore()) return;
  try {
    await AppleBilling.isAvailable();
  } catch {
    return;
  }
  await recoverAppleTransactions();
  if (!recoveryTimer) {
    // Unchanged recovery logic — just not while backgrounded, plus an immediate
    // retry when the app comes back to the foreground.
    recoveryTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      recoverAppleTransactions().catch(() => {});
    }, 30_000);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) recoverAppleTransactions().catch(() => {});
      });
    }
  }
  silentRestoreOnce().catch(() => {});
}

const SILENT_RESTORE_KEY = 'apple_billing_silent_restore_at';

async function silentRestoreOnce(): Promise<void> {
  const { data } = await supabase.auth.getSession();
  if (!data.session?.user?.id) return;
  const last = Number(localStorage.getItem(SILENT_RESTORE_KEY) || 0);
  if (Date.now() - last < 24 * 60 * 60 * 1000) return;
  localStorage.setItem(SILENT_RESTORE_KEY, String(Date.now()));
  const res = await restoreApplePurchases();
  if (res.restored > 0) log('silent_restore_healed', { restored: res.restored });
}
