// Server-side helpers for the regional pricing system.
// SECURITY: All price reads MUST go through resolveServerPrice — never trust
// a client-supplied amount.

// deno-lint-ignore no-explicit-any
type Supa = any;

export type PlanCode = 'basic' | 'pro' | 'elite';
export type BillingPeriod = 'monthly' | 'yearly';

/** Map legacy product IDs ↔ (plan_code, billing_period). */
export const PRODUCT_TO_PLAN: Record<string, { plan_code: PlanCode; billing_period: BillingPeriod }> = {
  algo_99:         { plan_code: 'basic', billing_period: 'monthly' },
  algo_299:        { plan_code: 'pro',   billing_period: 'monthly' },
  algo_499:        { plan_code: 'elite', billing_period: 'monthly' },
  algo_99_yearly:  { plan_code: 'basic', billing_period: 'yearly' },
  algo_299_yearly: { plan_code: 'pro',   billing_period: 'yearly' },
  algo_499_yearly: { plan_code: 'elite', billing_period: 'yearly' },
  base_yearly:     { plan_code: 'basic', billing_period: 'yearly' },
  pro_yearly:      { plan_code: 'pro',   billing_period: 'yearly' },
  elite_yearly:    { plan_code: 'elite', billing_period: 'yearly' },
};

const ALLOWED_PLANS = new Set(['basic', 'pro', 'elite']);
const ALLOWED_PERIODS = new Set(['monthly', 'yearly']);

/** Extract a 2-letter ISO country code from common edge/CDN headers. */
export function ipCountryFromHeaders(req: Request): string | null {
  const headers = req.headers;
  const candidates = [
    headers.get('cf-ipcountry'),
    headers.get('x-vercel-ip-country'),
    headers.get('x-country-code'),
    headers.get('x-appengine-country'),
  ];
  for (const c of candidates) {
    if (c && /^[A-Z]{2}$/.test(c.toUpperCase()) && c.toUpperCase() !== 'XX') return c.toUpperCase();
  }
  return null;
}

export interface ResolvedPrice {
  plan_code: PlanCode;
  billing_period: BillingPeriod;
  country_code: string;
  currency_code: string;
  amount: number;        // major units (e.g. 299.00)
  amount_minor: number;  // smallest units (e.g. 29900 paise)
}

const ZERO_DECIMAL = new Set(['JPY', 'KRW', 'IDR', 'VND', 'CLP', 'PYG', 'HUF']);
export function toMinorUnits(amount: number, currency: string): number {
  return ZERO_DECIMAL.has(currency) ? Math.round(amount) : Math.round(amount * 100);
}

/**
 * Server-side authoritative price lookup with anti-abuse country resolution.
 * Uses account country, billing country, IP country; the higher-priced tier
 * wins when there is a mismatch.
 */
export async function resolveServerPrice(opts: {
  admin: Supa;
  userId: string | null;
  plan_code: PlanCode | string;
  billing_period: BillingPeriod | string;
  billingCountry?: string | null;
  ipCountry?: string | null;
  source?: string;
}): Promise<ResolvedPrice | { error: string; status: number }> {
  const plan = String(opts.plan_code).toLowerCase();
  const period = String(opts.billing_period).toLowerCase();
  if (!ALLOWED_PLANS.has(plan)) return { error: 'invalid plan_code', status: 400 };
  if (!ALLOWED_PERIODS.has(period)) return { error: 'invalid billing_period', status: 400 };

  const billing = opts.billingCountry?.toUpperCase() || null;
  const ip = opts.ipCountry?.toUpperCase() || null;

  // Resolve country via the SECURITY DEFINER RPC.
  let country = 'US';
  if (opts.userId) {
    const { data: c } = await opts.admin.rpc('resolve_user_price_country', {
      _user_id: opts.userId,
      _billing_country: billing,
      _ip_country: ip,
    });
    if (typeof c === 'string') country = c.toUpperCase();
  } else if (billing) {
    country = billing;
  } else if (ip) {
    country = ip;
  }

  // Lookup the row.
  const { data: row, error } = await opts.admin
    .from('plan_prices')
    .select('plan_code, billing_period, country_code, currency_code, amount')
    .eq('plan_code', plan)
    .eq('billing_period', period)
    .eq('country_code', country)
    .eq('active', true)
    .maybeSingle();

  let priceRow = row;
  if (!priceRow || error) {
    // Fallback to US prices.
    const { data: fb } = await opts.admin
      .from('plan_prices')
      .select('plan_code, billing_period, country_code, currency_code, amount')
      .eq('plan_code', plan)
      .eq('billing_period', period)
      .eq('country_code', 'US')
      .eq('active', true)
      .maybeSingle();
    priceRow = fb;
    if (!priceRow) return { error: 'no price configured', status: 500 };
  }

  // Audit (best-effort).
  if (opts.userId) {
    const acctRow = await opts.admin.from('profiles').select('account_country').eq('id', opts.userId).maybeSingle();
    const account = acctRow.data?.account_country?.toUpperCase() || null;
    const mismatch = [account, billing, ip].filter(Boolean).some((c) => c !== country);
    await opts.admin.from('pricing_country_audit').insert({
      user_id: opts.userId,
      account_country: account,
      billing_country: billing,
      payment_country: null,
      ip_country: ip,
      resolved_country: country,
      resolved_tier: null,
      mismatch,
      source: opts.source || 'edge',
      notes: { plan, period },
    });
  }

  const amount = Number(priceRow.amount);
  return {
    plan_code: plan as PlanCode,
    billing_period: period as BillingPeriod,
    country_code: priceRow.country_code,
    currency_code: priceRow.currency_code,
    amount,
    amount_minor: toMinorUnits(amount, priceRow.currency_code),
  };
}
