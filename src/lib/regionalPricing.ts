// Centralized regional pricing types and helpers.
// All prices are sourced from the `plan_prices` table via the
// `get-pricing` edge function — never hard-code amounts here.

export type PlanCode = 'basic' | 'pro' | 'elite';
export type CreditPackCode = 'credits_25' | 'credits_60' | 'credits_150';
export type BillingPeriod = 'monthly' | 'yearly' | 'one_time';

/** Internal Razorpay/Play product IDs (legacy, kept for compatibility). */
export const PLAN_PRODUCT_IDS: Record<PlanCode, { monthly: string; yearly: string }> = {
  basic: { monthly: 'algo_99', yearly: 'algo_99_yearly' },
  pro:   { monthly: 'algo_299', yearly: 'algo_299_yearly' },
  elite: { monthly: 'algo_499', yearly: 'algo_499_yearly' },
};

/** Map our internal PlanCode to the existing `useSubscription` PlanType. */
export const PLAN_CODE_TO_SUBSCRIPTION: Record<PlanCode, 'starter_plus' | 'trader' | 'pro'> = {
  basic: 'starter_plus',
  pro:   'trader',
  elite: 'pro',
};

export const PLAN_LABELS: Record<PlanCode, string> = {
  basic: 'Basic',
  pro:   'Pro',
  elite: 'Elite',
};

export const PLAN_TAGLINES: Partial<Record<PlanCode, string>> = {
  pro:   'Most Popular',
  elite: 'Best for Serious Traders',
};

export interface PlanPrice {
  plan_code: PlanCode | CreditPackCode | string;
  billing_period: BillingPeriod;
  country_code: string;
  currency_code: string;
  currency_symbol: string;
  amount: number;
  play_product_id?: string | null;
}

export interface PricingPayload {
  country: {
    country_code: string;
    country_name: string;
    currency_code: string;
    currency_symbol: string;
    tier_code: string;
  };
  prices: PlanPrice[];
  fallback: boolean;
  source: 'account' | 'billing' | 'ip' | 'default';
}

/** Format a price using the local currency symbol (no Intl conversion). */
export function formatLocalPrice(amount: number, symbol: string, currency: string): string {
  // Currencies that conventionally show no decimals.
  const noDecimals = new Set(['JPY', 'KRW', 'IDR', 'VND', 'CLP', 'PYG', 'HUF']);
  const decimals = noDecimals.has(currency) ? 0 : (Number.isInteger(amount) ? 0 : 2);
  const formatted = amount.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  // Symbols already include localized punctuation (e.g. "Rp", "R$"), append directly.
  return symbol.length > 1 ? `${symbol} ${formatted}` : `${symbol}${formatted}`;
}

/** Compute yearly savings (%) given a monthly price and yearly price. */
export function computeYearlySavings(monthly: number, yearly: number): number {
  if (monthly <= 0 || yearly <= 0) return 0;
  const fullYear = monthly * 12;
  if (yearly >= fullYear) return 0;
  return Math.round(((fullYear - yearly) / fullYear) * 100);
}
