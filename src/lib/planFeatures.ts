// What each plan includes, in the words shown to users. The plan page and the last onboarding step
// read it from here. Every line names something the app or server really does; the place that does
// it is noted, and src/test/planFeatures.test.ts compares the numbers with it.
import { PLAN_LIMITS, type PlanType } from '@/hooks/useSubscription';

export interface PlanFeature { key: string; label: string }

const PLANS: PlanType[] = ['starter', 'starter_plus', 'trader', 'pro'];
const every = (label: string) => [label, label, label, label] as const;
const fromBasic = (label: string) => [null, label, label, label] as const;
const fromPro = (label: string) => [null, null, label, label] as const;

/** One entry per plan: Free, Basic, Pro, Elite. */
const FEATURES: { key: string; label: readonly [string | null, string | null, string | null, string | null] }[] = [
  // ensure_credit_balance() in the database
  { key: 'credits', label: PLANS.map(p => (PLAN_LIMITS[p].monthlyCredits ? `${PLAN_LIMITS[p].monthlyCredits} AI credits a month` : null)) as unknown as readonly [string | null, string | null, string | null, string | null] },
  // place_limit_order(), execute-limit-orders, fno-paper
  { key: 'limit', label: every('Limit orders') },
  // enforce_sip_plan_limit() in the database
  { key: 'sip', label: PLANS.map(p => (PLAN_LIMITS[p].maxSips === Infinity ? 'Unlimited SIPs' : `Up to ${PLAN_LIMITS[p].maxSips} SIPs`)) as unknown as readonly [string, string, string, string] },
  // gtt, gtt-eval
  { key: 'gtt', label: every('GTT orders that wait up to a year') },
  // tradingLedger(), can_cloud_sync()
  { key: 'cloud', label: fromBasic('Trades saved to your account, on all your devices') },
  // Trade history screens
  { key: 'history', label: fromBasic('Full trade history') },
  // user-cadence-policy, useLiveCadence()
  { key: 'realtime', label: fromPro('Live prices, up to 12× faster updates') },
  { key: 'amo', label: fromPro('After-market and bracket orders') },
  // _shared/aiTier.ts
  { key: 'ai', label: fromPro('More detailed AI analysis') },
  // journal-review
  { key: 'journal', label: fromPro('AI review of your trading journal') },
  // watchlistPolicy.ts
  { key: 'watch', label: ['Watchlists with 5 symbols each', 'Watchlists with 50 symbols each', 'Up to 10 watchlists per market', 'Up to 10 watchlists per market'] },
  // tickerTape.ts
  { key: 'ticker', label: fromPro('Ticker tape with up to 12 symbols of your own') },
  // fno/basketPolicy.ts
  { key: 'baskets', label: fromPro('Saved baskets with up to 10 orders') },
  // replayCapabilities()
  { key: 'replay', label: fromPro('Replay speed up to 12×') },
  // adService
  { key: 'ads', label: fromPro('No ads') },
];

export function planFeatures(plan: PlanType): PlanFeature[] {
  const i = PLANS.indexOf(plan);
  return FEATURES.flatMap(f => (f.label[i] ? [{ key: f.key, label: f.label[i]! }] : []));
}

/** What a plan adds to the one below it. */
export function planAdds(plan: PlanType): PlanFeature[] {
  const i = PLANS.indexOf(plan);
  if (i < 1) return planFeatures(plan);
  return FEATURES.flatMap(f => (f.label[i] && f.label[i] !== f.label[i - 1] ? [{ key: f.key, label: f.label[i]! }] : []));
}
