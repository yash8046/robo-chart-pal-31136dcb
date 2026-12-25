// Waiting with a limit. No Deno, npm or network here: the tests import this file.
//
// On 24 December 2026 the database was overloaded for eight minutes. Every price request first asks it
// who is calling and how often, without a time limit, so charts waited up to 150 seconds for an answer
// that has nothing to do with the price.

/** The result of `work`, or `fallback` when it fails or takes longer than `ms`. The work itself goes on. */
export async function withinTime<T, F>(work: PromiseLike<T>, ms: number, fallback: F): Promise<T | F> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<F>(resolve => { timer = setTimeout(() => resolve(fallback), ms); });
  try { return await Promise.race([Promise.resolve(work).catch(() => fallback), late]); }
  finally { clearTimeout(timer); }
}

/** After one late answer, leaves the service alone for a while: asking an overloaded one more often makes it worse. */
export class Breather {
  private until = 0;
  constructor(private readonly pauseMs: number, private readonly now: () => number = Date.now) {}
  get resting() { return this.now() < this.until; }
  /** Asks with a limit; `fallback` at once while resting. */
  async ask<T, F>(work: () => PromiseLike<T>, ms: number, fallback: F): Promise<T | F> {
    if (this.resting) return fallback;
    const late = Symbol('late');
    const started = this.now();
    const answer = await withinTime<T, typeof late>(work(), ms, late);
    if (answer !== late) return answer;
    if (this.now() - started >= ms * 0.9) this.until = this.now() + this.pauseMs;
    return fallback;
  }
}
