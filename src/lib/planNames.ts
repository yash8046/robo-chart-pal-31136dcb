/**
 * Single source of truth for subscription plan identity.
 *
 * The database stores legacy plan keys on `user_subscriptions.plan`
 * (`starter`, `starter_plus`, `trader`, `pro`). The product-facing names are
 * Free / Basic / Pro / Elite. Never render the raw DB key in the UI — always
 * go through `planLabel()`.
 *
 * `PlanId` is the stable, product-facing identifier used for promo targeting
 * and any new feature. It maps 1:1 to the legacy DB keys below.
 */

export type PlanId = 'free' | 'basic' | 'pro' | 'elite';
export type DbPlanKey = 'starter' | 'starter_plus' | 'trader' | 'pro';

const DB_TO_PLAN_ID: Record<string, PlanId> = {
  free: 'free',
  starter: 'free',
  starter_plus: 'basic',
  trader: 'pro',
  pro: 'elite',
  // tolerate values already stored in the new form
  basic: 'basic',
  elite: 'elite',
};

export const PLAN_ID_TO_DB: Record<PlanId, DbPlanKey> = {
  free: 'starter',
  basic: 'starter_plus',
  pro: 'trader',
  elite: 'pro',
};

export const PLAN_LABELS: Record<PlanId, string> = {
  free: 'Free',
  basic: 'Basic',
  pro: 'Pro',
  elite: 'Elite',
};

/** Paid, targetable plans (excludes Free). */
export const TARGETABLE_PLAN_IDS: PlanId[] = ['basic', 'pro', 'elite'];

/** Normalise any stored/legacy plan value into a stable PlanId. */
export function toPlanId(plan: string | null | undefined): PlanId {
  if (!plan) return 'free';
  return DB_TO_PLAN_ID[plan] ?? 'free';
}

/** Human display name for any stored/legacy plan value. */
export function planLabel(plan: string | null | undefined): string {
  return PLAN_LABELS[toPlanId(plan)];
}

/** True when the plan is a paid tier. */
export function isPaidPlan(plan: string | null | undefined): boolean {
  return toPlanId(plan) !== 'free';
}
