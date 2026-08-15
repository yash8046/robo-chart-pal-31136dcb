/**
 * Dynamic AI-analysis expiration engine.
 *
 * `calculateAnalysisExpiry()` is the single source of truth for how long an
 * AI analysis stays "current". Durations are data-driven (see EXPIRY_CONFIG)
 * so the rules can be tuned later without touching any UI code.
 *
 * Factors considered:
 *   • asset class (crypto 24/7 vs IN / US equities)
 *   • current market session (open / pre-market / after-hours / weekend / holiday)
 *   • realised volatility regime (from the deterministic analysis engine)
 *   • time remaining until market close, or until the next session opens
 *   • age of the underlying market data
 */
import { getMarketOpenCloseUtc } from '@/lib/marketHours';

export type AssetClass = 'crypto' | 'stock';
export type MarketRegion = 'IN' | 'US';
export type VolatilityRegime = 'low' | 'normal' | 'high' | 'extreme';
export type MarketSession =
  | 'open'
  | 'pre_market'
  | 'after_hours'
  | 'weekend'
  | 'holiday'
  | 'always_open';

const MIN = 60_000;
const HOUR = 60 * MIN;

export const EXPIRY_CONFIG = {
  crypto: {
    base: 90 * MIN,
    volatilityMultiplier: { low: 1.6, normal: 1, high: 0.6, extreme: 0.4 },
    min: 20 * MIN,
    max: 6 * HOUR,
  },
  equityOpen: {
    base: 2 * HOUR,
    volatilityMultiplier: { low: 1.5, normal: 1, high: 0.55, extreme: 0.35 },
    min: 20 * MIN,
    max: 6 * HOUR,
  },
  /** Generated outside the session — valid until shortly after the next open. */
  equityClosed: {
    graceAfterOpen: 30 * MIN,
    min: 45 * MIN,
    max: 36 * HOUR,
  },
  /** Never let an analysis outlive the session it was generated in by much. */
  closeBufferAfterBell: 15 * MIN,
  /** Data older than this shortens validity proportionally. */
  staleDataPenaltyAfter: 15 * MIN,
} as const;

export interface ExpiryInput {
  assetClass: AssetClass;
  marketRegion?: MarketRegion;
  volatilityRegime?: VolatilityRegime;
  /** ms timestamp of the newest candle used for the analysis. */
  dataTimestamp?: number;
  /** Overrides live detection (used by tests / server-side callers). */
  marketSession?: MarketSession;
  now?: number;
}

export interface ExpiryResult {
  generatedAt: number;
  expiresAt: number;
  /** Human-readable, stored alongside the analysis. */
  expirationReason: string;
  marketSession: MarketSession;
  /** Short machine-ish description of market conditions at generation time. */
  marketState: string;
  volatilitySnapshot: { regime: VolatilityRegime };
  ttlMs: number;
}

function isWeekend(ms: number, tz: string) {
  const wd = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short' }).format(new Date(ms));
  return wd === 'Sat' || wd === 'Sun';
}

const TZ: Record<MarketRegion, string> = { IN: 'Asia/Kolkata', US: 'America/New_York' };

export function detectMarketSession(
  assetClass: AssetClass,
  region: MarketRegion = 'IN',
  now = Date.now(),
): MarketSession {
  if (assetClass === 'crypto') return 'always_open';
  if (isWeekend(now, TZ[region])) return 'weekend';
  const { open, close } = getMarketOpenCloseUtc(region, now);
  if (now < open) return 'pre_market';
  if (now > close) return 'after_hours';
  return 'open';
}

/** ms until the next session open (skipping weekends). */
function msUntilNextOpen(region: MarketRegion, now: number): number {
  for (let d = 0; d <= 5; d++) {
    const ref = now + d * 24 * HOUR;
    if (isWeekend(ref, TZ[region])) continue;
    const { open } = getMarketOpenCloseUtc(region, ref);
    if (open > now) return open - now;
  }
  return 24 * HOUR;
}

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

export function calculateAnalysisExpiry(input: ExpiryInput): ExpiryResult {
  const now = input.now ?? Date.now();
  const region = input.marketRegion ?? 'IN';
  const regime: VolatilityRegime = input.volatilityRegime ?? 'normal';
  const session = input.marketSession ?? detectMarketSession(input.assetClass, region, now);

  let ttl: number;
  let reason: string;

  if (input.assetClass === 'crypto') {
    const c = EXPIRY_CONFIG.crypto;
    ttl = clamp(c.base * c.volatilityMultiplier[regime], c.min, c.max);
    reason =
      regime === 'high' || regime === 'extreme'
        ? 'Crypto markets trade 24/7 and volatility is elevated — shorter validity.'
        : 'Crypto markets trade 24/7 — validity based on current volatility.';
  } else if (session === 'open') {
    const c = EXPIRY_CONFIG.equityOpen;
    ttl = clamp(c.base * c.volatilityMultiplier[regime], c.min, c.max);
    const { close } = getMarketOpenCloseUtc(region, now);
    const untilClose = close - now + EXPIRY_CONFIG.closeBufferAfterBell;
    if (untilClose > 0 && untilClose < ttl) {
      ttl = Math.max(EXPIRY_CONFIG.equityOpen.min, untilClose);
      reason = 'Generated during the session — validity ends around the closing bell.';
    } else {
      reason =
        regime === 'high' || regime === 'extreme'
          ? 'Active session with elevated volatility — shorter validity.'
          : 'Active session with calm conditions — standard validity.';
    }
  } else {
    const c = EXPIRY_CONFIG.equityClosed;
    ttl = clamp(msUntilNextOpen(region, now) + c.graceAfterOpen, c.min, c.max);
    reason =
      session === 'weekend'
        ? 'Markets are closed for the weekend — valid until the next trading session opens.'
        : session === 'holiday'
        ? 'Market holiday — valid until the next trading session opens.'
        : session === 'pre_market'
        ? 'Generated pre-market — valid into the opening of the session.'
        : 'Generated after market close — valid until the next trading session opens.';
  }

  // Stale underlying data shortens validity.
  if (input.dataTimestamp) {
    const age = now - input.dataTimestamp;
    if (age > EXPIRY_CONFIG.staleDataPenaltyAfter) {
      const penalty = Math.min(0.5, age / (4 * HOUR));
      ttl = Math.max(10 * MIN, ttl * (1 - penalty));
      reason += ' Underlying market data was not real-time, reducing validity.';
    }
  }

  ttl = Math.round(ttl);

  return {
    generatedAt: now,
    expiresAt: now + ttl,
    expirationReason: reason,
    marketSession: session,
    marketState: `${input.assetClass}:${region}:${session}:${regime}`,
    volatilitySnapshot: { regime },
    ttlMs: ttl,
  };
}

export type FreshnessState = 'fresh' | 'expiring' | 'expired';

/** Last 20% of the lifetime (min 5m, max 30m) counts as "expiring soon". */
export function freshnessState(generatedAt: number, expiresAt: number, now = Date.now()): FreshnessState {
  if (now >= expiresAt) return 'expired';
  const life = Math.max(1, expiresAt - generatedAt);
  const warn = clamp(life * 0.2, 5 * MIN, 30 * MIN);
  return expiresAt - now <= warn ? 'expiring' : 'fresh';
}

export function formatCountdown(ms: number): string {
  if (ms <= 0) return '0s';
  const totalSec = Math.floor(ms / 1000);
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (d > 0) return h ? `${d}d ${h}h` : `${d}d`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

/** "Fresh for 2h 10m" — the total lifetime of an analysis. */
export function formatLifetime(generatedAt: number, expiresAt: number): string {
  return formatCountdown(Math.max(0, expiresAt - generatedAt));
}

export function formatClockTime(ms: number): string {
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(ms));
}
