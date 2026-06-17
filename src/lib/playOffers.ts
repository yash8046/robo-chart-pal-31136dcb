/**
 * Helpers to interpret Google Play subscription offers (base plan + trial /
 * introductory pricing). The Play `subscriptionOfferDetails` array can contain:
 *
 *   - the base plan offer (one pricing phase, infinite recurring)
 *   - a free-trial offer (first phase with priceAmountMicros == 0)
 *   - an introductory-price offer (one or more finite cheaper phases)
 *   - regional or A/B-targeted variants
 *
 * The UI should always:
 *   1. Pick the most attractive offer the user is eligible for.
 *   2. Display the *recurring* (base) price as the headline number.
 *   3. Surface trial / intro pricing as a small badge above the number.
 *   4. Pass the chosen `offerToken` to `purchaseSubscription` so Play charges
 *      the user the correct intro/trial price.
 */

import type { PlayProductPrice, PlaySubscriptionOffer, PlayPricingPhase } from './billingService';

const RECURRENCE_INFINITE = 1;

export interface OfferSelection {
  offer: PlaySubscriptionOffer;
  /** The recurring base phase (price the user will pay after intro/trial). */
  basePhase: PlayPricingPhase;
  /** Non-base phases (trial + intro). Ordered as Play returned them. */
  introPhases: PlayPricingPhase[];
  /** Short human badge: "7-day free trial", "₹49 for 1 month", or null. */
  badge: string | null;
  /** True if the first phase is a free trial. */
  hasFreeTrial: boolean;
}

/** ISO-8601 period → short human label. Covers the periods Play actually emits. */
function periodLabel(period: string): string {
  if (!period) return 'period';
  const m = period.match(/^P(\d+)([DWMY])$/);
  if (!m) return period;
  const n = Number(m[1]);
  const unit = m[2];
  const map: Record<string, [string, string]> = {
    D: ['day', 'days'],
    W: ['week', 'weeks'],
    M: ['month', 'months'],
    Y: ['year', 'years'],
  };
  const [s, p] = map[unit];
  return `${n} ${n === 1 ? s : p}`;
}

function isFreeTrial(phase: PlayPricingPhase): boolean {
  return Number(phase.priceAmountMicros) === 0;
}

function isBasePhase(phase: PlayPricingPhase): boolean {
  // Infinite recurring with non-zero price is the canonical base phase. Some
  // SDK versions report billingCycleCount=0 for the base; treat either as base.
  return phase.recurrenceMode === RECURRENCE_INFINITE || phase.billingCycleCount === 0;
}

/**
 * Pick the most attractive offer:
 *   1. an offer that starts with a free trial
 *   2. an offer that starts with a cheaper introductory phase
 *   3. the base plan
 */
export function pickBestOffer(price: PlayProductPrice | undefined): OfferSelection | null {
  if (!price?.offers || price.offers.length === 0) return null;

  const scored = price.offers
    .map((o) => {
      const phases = o.phases || [];
      const base = [...phases].reverse().find(isBasePhase) || phases[phases.length - 1];
      if (!base) return null;
      const intro = phases.filter((p) => p !== base);
      const baseMicros = Number(base.priceAmountMicros);
      const introMicros = intro.length ? Number(intro[0].priceAmountMicros) : baseMicros;
      let score = 0;
      if (intro.some(isFreeTrial)) score += 100;
      if (introMicros < baseMicros) score += 10;
      return { offer: o, base, intro, score };
    })
    .filter((x): x is { offer: PlaySubscriptionOffer; base: PlayPricingPhase; intro: PlayPricingPhase[]; score: number } => x !== null)
    .sort((a, b) => b.score - a.score);

  if (scored.length === 0) return null;
  const best = scored[0];
  const trialPhase = best.intro.find(isFreeTrial);
  const introPhase = best.intro.find((p) => !isFreeTrial(p));

  // Strip trailing ".00" / ",00" from Play's localized formatted price so
  // badges read "₹2,999" instead of "₹2,999.00".
  const cleanPrice = (s: string) => s.replace(/[.,]00(?!\d)/g, '').trim();

  let badge: string | null = null;
  if (trialPhase) {
    badge = `${periodLabel(trialPhase.billingPeriod)} free trial`;
  } else if (introPhase) {
    const cycles = introPhase.billingCycleCount || 1;
    badge = `${cleanPrice(introPhase.formattedPrice)} for ${cycles} ${cycles === 1 ? periodLabel(introPhase.billingPeriod) : periodLabel(introPhase.billingPeriod) + 's'}`;
  }

  return {
    offer: best.offer,
    basePhase: best.base,
    introPhases: best.intro,
    badge,
    hasFreeTrial: Boolean(trialPhase),
  };
}
