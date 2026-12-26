// How big a basket may be, and who can save baskets under a name.
import type { PlanType } from '@/hooks/useSubscription';

export const QUICK_LEGS = 3;
export const MAX_LEGS = 10;
export const MAX_BASKETS = 5;

/** Saved baskets are part of Pro and Elite. The quick basket on the option chain is free. */
export const maySaveBaskets = (plan: PlanType) => plan === 'trader' || plan === 'pro';
export const basketLegLimit = (plan: PlanType) => (maySaveBaskets(plan) ? MAX_LEGS : QUICK_LEGS);
