// Who gets a "your plan ends" message. A plan that renews by itself needs none: the old
// job told paying customers to renew three days before every automatic renewal.

export interface Entitlement { user_id: string; plan: string; source: string | null; current_period_end: string }
export interface Renewal { cancelAtEnd: Set<string>; appleOff: Set<string> }
export interface Reminder { user_id: string; plan: string; kind: 'ending' | 'ended'; daysLeft: number; key: string }

const DAY = 86_400_000;

function renewsByItself(e: Entitlement, r: Renewal): boolean {
  if (e.source === 'google_play' || e.source === 'razorpay') return !r.cancelAtEnd.has(e.user_id);
  if (e.source === 'apple_app_store') return !r.appleOff.has(e.user_id);
  return false; // given by the team or an old plan: ends on its date
}

/** Runs once a day: one message three days before the end and one the day before. */
export function planReminders(rows: Entitlement[], renewal: Renewal, now: number): Reminder[] {
  const out: Reminder[] = [];
  for (const e of rows) {
    if (e.plan === 'starter' || renewsByItself(e, renewal)) continue;
    const end = Date.parse(e.current_period_end);
    if (!Number.isFinite(end)) continue;
    const day = e.current_period_end.slice(0, 10);
    const daysLeft = Math.ceil((end - now) / DAY);
    if (daysLeft === 3 || daysLeft === 1) {
      out.push({ user_id: e.user_id, plan: e.plan, kind: 'ending', daysLeft, key: `plan_ending:${day}:${daysLeft}` });
    } else if (daysLeft <= 0 && end > now - DAY && e.source !== 'google_play' && e.source !== 'razorpay') {
      // Google and Razorpay report the end themselves, see notify-payment.ts.
      out.push({ user_id: e.user_id, plan: e.plan, kind: 'ended', daysLeft: 0, key: `plan_ended:${day}` });
    }
  }
  return out;
}
