export interface RefreshUnavailable {
  status: 'unavailable';
  code: string;
  message: string;
  retryAfterSeconds: number;
}

export function refreshLimited(retryAfterSeconds = 60): RefreshUnavailable {
  return {
    status: 'unavailable', code: 'rate_limited',
    message: 'Live feed is temporarily rate-limited. Please wait before refreshing.',
    retryAfterSeconds: Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0 ? Math.ceil(retryAfterSeconds) : 60,
  };
}

export function liveRefreshInterval(
  data: { status: string; retryAfterSeconds?: number; freshness?: { marketClosed: boolean; stale: boolean } } | null | undefined,
  normalSeconds: number,
  degradedSeconds: number,
): number {
  if (!data) return degradedSeconds * 1000;
  if (data.status === 'unavailable') return Math.max(data.retryAfterSeconds ?? 60, degradedSeconds) * 1000;
  return (data.status === 'degraded' || data.freshness?.marketClosed || data.freshness?.stale ? degradedSeconds : normalSeconds) * 1000;
}

/** One account-scoped cooldown shared by quote, options and futures requests. */
export class RefreshCooldown {
  private scope = '';
  private until = 0;
  constructor(private now = Date.now) {}
  remaining(scope: string): RefreshUnavailable | null {
    if (this.scope !== scope) { this.scope = scope; this.until = 0; }
    const seconds = Math.ceil((this.until - this.now()) / 1000);
    return seconds > 0 ? refreshLimited(seconds) : null;
  }
  pause(scope: string, seconds: number): void {
    this.remaining(scope);
    this.until = Math.max(this.until, this.now() + refreshLimited(seconds).retryAfterSeconds * 1000);
  }
}