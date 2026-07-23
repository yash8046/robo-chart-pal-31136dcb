// _shared/telemetry/metrics.ts
// Lightweight per-invocation metrics collector. Not a Prometheus client — it
// buffers counters/timers/gauges and emits ONE structured JSON summary at the
// end of the request. Logflare / analytics_query can aggregate from there.
//
// Usage:
//   const m = new Metrics("market-service");
//   const t = m.startTimer("yahoo_fetch");
//   ...
//   t.end();
//   m.increment("cache_hit");
//   m.record("upstream_status", 200);
//   m.flush(logger);          // one log line, stage="metrics"

import type { Logger } from "./logger.ts";

interface TimerHandle { end: (extra?: Record<string, unknown>) => number; }

export class Metrics {
  private counters = new Map<string, number>();
  private timers   = new Map<string, number[]>();     // ms samples
  private gauges   = new Map<string, number>();
  private events   = new Map<string, unknown>();
  private readonly startedAt = performance.now();
  private readonly coldStart: boolean;

  constructor(public readonly service: string) {
    // Cold start heuristic: the module-level flag flips to false after first
    // instantiation within the isolate.
    this.coldStart = !MODULE_WARMED;
    MODULE_WARMED = true;
  }

  increment(name: string, by = 1): void {
    this.counters.set(name, (this.counters.get(name) ?? 0) + by);
  }

  gauge(name: string, value: number): void {
    this.gauges.set(name, value);
  }

  record(name: string, value: unknown): void {
    this.events.set(name, value);
  }

  startTimer(name: string): TimerHandle {
    const t0 = performance.now();
    return {
      end: (extra?: Record<string, unknown>) => {
        const ms = performance.now() - t0;
        const arr = this.timers.get(name) ?? [];
        arr.push(ms);
        this.timers.set(name, arr);
        if (extra) for (const [k, v] of Object.entries(extra)) this.events.set(`${name}.${k}`, v);
        return ms;
      },
    };
  }

  /** Wrap a promise: records latency + success/error counter. */
  async time<T>(name: string, fn: () => Promise<T>): Promise<T> {
    const t = this.startTimer(name);
    try {
      const out = await fn();
      this.increment(`${name}.ok`);
      t.end();
      return out;
    } catch (e) {
      this.increment(`${name}.err`);
      t.end();
      throw e;
    }
  }

  private summarize(samples: number[]): { count: number; p50: number; p95: number; sum: number } {
    if (samples.length === 0) return { count: 0, p50: 0, p95: 0, sum: 0 };
    const sorted = [...samples].sort((a, b) => a - b);
    const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
    const sum = samples.reduce((a, b) => a + b, 0);
    return { count: samples.length, p50: q(0.5), p95: q(0.95), sum };
  }

  /** Emit a single structured line. Safe to call in a `finally`. */
  flush(logger: Logger): void {
    const total_ms = performance.now() - this.startedAt;
    const timers: Record<string, ReturnType<Metrics["summarize"]>> = {};
    for (const [k, v] of this.timers.entries()) timers[k] = this.summarize(v);
    logger.info("metrics", {
      total_ms,
      cold_start: this.coldStart,
      counters: Object.fromEntries(this.counters),
      gauges: Object.fromEntries(this.gauges),
      timers,
      events: Object.fromEntries(this.events),
    });
  }
}

let MODULE_WARMED = false;
