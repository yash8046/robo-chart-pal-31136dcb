// Admin-controlled F&O switches (public.feature_flags rows). Pure so the app and
// functions clamp values identically.

export const FNO_FLAG_KEYS = ['fno_enabled', 'fno_trading_kill', 'fno_ai_enabled', 'fno_chain_poll_seconds', 'fno_margin_pct', 'free_chain_poll_seconds', 'pro_chain_poll_seconds', 'fno_degraded_poll_seconds', 'fno_free_replay_dates'] as const;
export type FnoFlagKey = typeof FNO_FLAG_KEYS[number];

export interface FnoSettings {
  enabled: boolean;
  tradingKill: boolean;
  aiEnabled: boolean;
  /** Chain refresh during market hours, seconds. */
  pollSeconds: number;
  freePollSeconds: number;
  proPollSeconds: number;
  degradedPollSeconds: number;
  freeReplayDates: number;
  /** Margin estimate as a decimal fraction (0.12 = 12%). */
  marginPct: number;
}

// ZeroStake-mirrored defaults: free users refresh ~every 5 s, pro users every 1 s
// (the architecture supports up to 12x — tune `pro_chain_poll_seconds` in
// feature_flags to drop pro to 400 ms once upstream Groww quota + server CPU
// are measured). `pollSeconds` is the absolute floor applied to both tiers so
// the server tick can never be bypassed.
export const DEFAULT_FNO_SETTINGS: FnoSettings = { enabled: true, tradingKill: false, aiEnabled: true, pollSeconds: 1, freePollSeconds: 5, proPollSeconds: 1, degradedPollSeconds: 30, freeReplayDates: 2, marginPct: 0.12 };

const num = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) ? n : null;
};

/** 1–120 s; anything else falls back to the default. The 1 s floor lets pro
 * users poll near real-time while the server's single-flight cache keeps
 * upstream fan-out bounded to one Groww call per instrument per tick. */
export function clampPollSeconds(v: unknown): number {
  const n = num(v);
  return n === null ? DEFAULT_FNO_SETTINGS.pollSeconds : Math.min(120, Math.max(1, Math.round(n)));
}

/** Accepts a percentage (12) and returns a fraction (0.12), clamped to 3–50%. */
export function clampMarginPct(v: unknown): number {
  const n = num(v);
  if (n === null || n <= 0) return DEFAULT_FNO_SETTINGS.marginPct;
  return Math.min(50, Math.max(3, n)) / 100;
}

export interface FlagRow { key: string; enabled: boolean; value: unknown }

export function chainPollSeconds(settings: FnoSettings, advanced: boolean, marketOpen = true, degraded = false): number {
  const tier = Math.max(settings.pollSeconds, advanced ? settings.proPollSeconds : settings.freePollSeconds);
  return !marketOpen || degraded ? Math.max(tier, settings.degradedPollSeconds, 60) : tier;
}

export function settingsFromFlags(rows: FlagRow[] | null | undefined): FnoSettings {
  const byKey = new Map((rows ?? []).map(r => [r.key, r]));
  const on = (k: FnoFlagKey, fallback: boolean) => byKey.get(k)?.enabled ?? fallback;
  const interval = (key: FnoFlagKey, fallback: number) => {
    const row = byKey.get(key);
    return !row || !row.enabled || num(row.value) === null ? fallback : clampPollSeconds(row.value);
  };
  return {
    enabled: on('fno_enabled', DEFAULT_FNO_SETTINGS.enabled),
    tradingKill: on('fno_trading_kill', DEFAULT_FNO_SETTINGS.tradingKill),
    aiEnabled: on('fno_ai_enabled', DEFAULT_FNO_SETTINGS.aiEnabled),
    pollSeconds: byKey.get('fno_chain_poll_seconds')?.enabled === false ? DEFAULT_FNO_SETTINGS.pollSeconds : clampPollSeconds(byKey.get('fno_chain_poll_seconds')?.value),
    freePollSeconds: interval('free_chain_poll_seconds', DEFAULT_FNO_SETTINGS.freePollSeconds),
    proPollSeconds: interval('pro_chain_poll_seconds', DEFAULT_FNO_SETTINGS.proPollSeconds),
    degradedPollSeconds: interval('fno_degraded_poll_seconds', DEFAULT_FNO_SETTINGS.degradedPollSeconds),
    freeReplayDates: Math.min(100, Math.max(1, Math.round(num(byKey.get('fno_free_replay_dates')?.value) ?? DEFAULT_FNO_SETTINGS.freeReplayDates))),
    marginPct: byKey.get('fno_margin_pct')?.enabled === false ? DEFAULT_FNO_SETTINGS.marginPct : clampMarginPct(byKey.get('fno_margin_pct')?.value),
  };
}

export interface HolidayRow { holiday_date: string; exchange: string; name: string; is_full_day: boolean }

/** NSE full-day closures drive the Indian derivatives calendar. */
export function holidayRowsToMap(rows: HolidayRow[] | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rows ?? []) if (r.exchange === 'NSE' && r.is_full_day && /^\d{4}-\d{2}-\d{2}$/.test(r.holiday_date)) out[r.holiday_date] = r.name;
  return out;
}
