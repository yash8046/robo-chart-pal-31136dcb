// When a SIP may buy. Used by the app after it created a plan and by sip-cron, so both give the same answer.

/** Clocks of phones are a little off; a plan that starts "now" must not miss its first buy because of it. */
const CLOCK_TOLERANCE_MS = 60_000;

export interface SipDue { next_run_at?: string | null; last_execution_status?: string | null }

/**
 * A plan buys on its date and not before. The app used to run every new plan at once while the market
 * was open, so a SIP for the 5th bought today, and the buy on the 5th was then skipped as already done.
 * After missing market data the plan waits an hour; the user's own repeat may come earlier.
 */
export function sipMayRunNow(plan: SipDue, now: number): boolean {
  if (plan.last_execution_status === "market_data_unavailable") return true;
  const due = plan.next_run_at ? Date.parse(plan.next_run_at) : NaN;
  return !Number.isFinite(due) || due <= now + CLOCK_TOLERANCE_MS;
}
