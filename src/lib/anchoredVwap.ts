// Anchored VWAP — pure compute + anchor finders + storage helpers.
//
// Distinct from `calcVWAP` in technicalIndicators.ts (which accumulates from
// the dataset start). This module computes VWAP starting from any user or
// system-chosen candle index, with no daily reset.

import type { OHLCV } from './technicalIndicators';
import { detectStrictSwings } from './smcSweepPipeline';
import { getMarketStatus, type MarketRegion } from './tradingCalendar';

// ─── Public types ──────────────────────────────────────────────────────────

export type AnchorType =
  | 'session_open'
  | 'prev_session_open'
  | 'swing_high'
  | 'swing_low'
  | 'custom';

export interface AnchoredVwapInstance {
  id: string;
  anchorType: AnchorType;
  anchorTime: number;      // seconds since epoch (matches candle.time)
  anchorIndex: number;     // index into the current candle array (derived)
  anchorPrice: number;
  label: string;
  shortLabel: string;
  color: string;
  /** @deprecated global settings.lineStyle is the single source of truth. */
  dashed?: boolean;
}

export interface AnchoredVwapPoint { time: any; value: number; }

export interface AnchoredVwapSettings {
  maxAnchors: number;             // 1..3
  lineStyle: 'solid' | 'dashed';  // global; renderer honours this on every line
  showAnchorLabels: boolean;
}

export const DEFAULT_AVWAP_SETTINGS: AnchoredVwapSettings = {
  maxAnchors: 3,
  lineStyle: 'solid',
  showAnchorLabels: true,
};

export const AVWAP_COLORS = [
  'hsl(270 80% 65%)',
  'hsl(38 92% 58%)',
  'hsl(190 85% 55%)',
];

const SETTINGS_KEY = 'algo.avwap.settings.v1';
const anchorsKey = (symbol: string) => `algo.avwap.anchors.v1.${symbol}`;

// ─── Pure compute ──────────────────────────────────────────────────────────

/**
 * Cumulative VWAP from `anchorIndex` to the end of the candle array.
 * Falls back to equal-weight (typical price SMA) if entire window has no volume.
 * Computed in a single pass, O(n − anchorIndex).
 */
export function calculateAnchoredVWAP(
  candles: OHLCV[],
  anchorIndex: number,
): AnchoredVwapPoint[] {
  if (!candles || candles.length === 0) return [];
  const start = Math.max(0, Math.min(anchorIndex, candles.length - 1));
  const out: AnchoredVwapPoint[] = new Array(candles.length - start);

  let anyVol = false;
  for (let i = start; i < candles.length; i++) {
    const v = (candles[i] as any).volume ?? 0;
    if (v > 0) { anyVol = true; break; }
  }

  let cumPV = 0, cumV = 0;
  for (let i = start; i < candles.length; i++) {
    const c = candles[i];
    const tp = (c.high + c.low + c.close) / 3;
    const v = anyVol ? ((c as any).volume ?? 0) : 1;
    cumPV += tp * v;
    cumV += v;
    out[i - start] = { time: (c as any).time, value: cumV > 0 ? cumPV / cumV : tp };
  }
  return out;
}

// ─── Time helpers ──────────────────────────────────────────────────────────

const toSec = (t: any): number =>
  typeof t === 'number' ? t : (t?.timestamp ?? Date.parse(String(t)) / 1000);

const DAY_MS = 86_400_000;

/** Session open (UTC seconds) for the specific calendar day of `probeMs`. */
function sessionOpenSecForDate(region: 'IN' | 'US', probeMs: number): number {
  if (region === 'IN') {
    // IST = fixed UTC+5:30, no DST.
    const ist = new Date(probeMs + 5.5 * 3600 * 1000);
    return Math.floor(
      Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), 3, 45) / 1000,
    );
  }
  const nyDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(probeMs));
  const [Y, M, D] = nyDate.split('-').map(Number);
  const probeUtc = Date.UTC(Y, M - 1, D, 12);
  const hourInNy = +new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', hour: '2-digit', hour12: false,
  }).format(new Date(probeUtc));
  let offset = hourInNy - 12;
  if (offset > 12) offset -= 24;
  if (offset < -12) offset += 24;
  const openMin = 9 * 60 + 30 - offset * 60;
  return Math.floor(Date.UTC(Y, M - 1, D, 0, openMin) / 1000);
}

/** Walk backwards day-by-day to the most recent trading day at/before `fromMs`. */
function mostRecentTradingDayMs(region: MarketRegion, fromMs: number): number {
  let probe = fromMs;
  for (let i = 0; i < 20; i++) {
    if (getMarketStatus(region, probe).open) return probe;
    probe -= DAY_MS;
  }
  return probe;
}

/** Binary search for the first index whose candle.time >= target. */
function firstIndexAtOrAfter(candles: OHLCV[], targetSec: number): number {
  let lo = 0, hi = candles.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const t = toSec((candles[mid] as any).time);
    if (t >= targetSec) { ans = mid; hi = mid - 1; } else { lo = mid + 1; }
  }
  return ans;
}

// ─── Anchor finders ────────────────────────────────────────────────────────

/** Current session's open bar (region-aware, calendar-correct). */
export function findSessionOpenIndex(candles: OHLCV[], region: 'IN' | 'US' | 'CRYPTO'): number {
  if (!candles || candles.length === 0) return -1;
  let openSec: number;
  if (region === 'CRYPTO') {
    const now = new Date();
    openSec = Math.floor(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) / 1000);
  } else {
    const anchorMs = mostRecentTradingDayMs(region, Date.now());
    openSec = sessionOpenSecForDate(region, anchorMs);
  }
  return firstIndexAtOrAfter(candles, openSec);
}

/** Previous session's open bar — trading-calendar aware (weekends + holidays). */
export function findPrevSessionOpenIndex(candles: OHLCV[], region: 'IN' | 'US' | 'CRYPTO'): number {
  if (!candles || candles.length === 0) return -1;

  let prevOpenSec: number;
  let currOpenSec: number;

  if (region === 'CRYPTO') {
    const now = new Date();
    currOpenSec = Math.floor(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) / 1000);
    prevOpenSec = currOpenSec - 24 * 3600;
  } else {
    const currMs = mostRecentTradingDayMs(region, Date.now());
    const prevMs = mostRecentTradingDayMs(region, currMs - DAY_MS);
    currOpenSec = sessionOpenSecForDate(region, currMs);
    prevOpenSec = sessionOpenSecForDate(region, prevMs);
  }

  const idx = firstIndexAtOrAfter(candles, prevOpenSec);
  if (idx < 0) return -1;
  const t = toSec((candles[idx] as any).time);
  if (t >= currOpenSec) return -1; // no candles inside previous session window
  return idx;
}

/** Most recent confirmed swing (high or low). */
export function findLastSwingIndex(
  candles: OHLCV[],
  kind: 'high' | 'low',
  lookback = 3,
): number {
  if (!candles || candles.length < lookback * 2 + 2) return -1;
  const swings = detectStrictSwings(candles as any, lookback);
  for (let i = swings.length - 1; i >= 0; i--) {
    if (swings[i].kind === kind) return swings[i].index;
  }
  return -1;
}

// ─── Label helpers ─────────────────────────────────────────────────────────

const SHORT_LABELS: Record<AnchorType, string> = {
  session_open: 'TO',
  prev_session_open: 'YO',
  swing_high: 'SH',
  swing_low: 'SL',
  custom: 'C',
};

export function labelForAnchor(type: AnchorType, candle: OHLCV | null): { label: string; shortLabel: string } {
  const short = SHORT_LABELS[type];
  if (type === 'session_open') return { label: "Today's Open", shortLabel: short };
  if (type === 'prev_session_open') return { label: "Previous Session Open", shortLabel: short };
  const when = candle ? formatShortTime((candle as any).time) : '';
  if (type === 'swing_high') return { label: `Swing High — ${when}`, shortLabel: short };
  if (type === 'swing_low') return { label: `Swing Low — ${when}`, shortLabel: short };
  return { label: `Custom — ${when}`, shortLabel: short };
}

function formatShortTime(time: any): string {
  const ms = typeof time === 'number' ? time * 1000 : Date.parse(String(time));
  if (!Number.isFinite(ms)) return '';
  return new Date(ms).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
  });
}

// ─── Storage ───────────────────────────────────────────────────────────────

export function loadAvwapSettings(): AnchoredVwapSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_AVWAP_SETTINGS;
    return { ...DEFAULT_AVWAP_SETTINGS, ...JSON.parse(raw) };
  } catch (err) {
    console.warn('[AVWAP] settings read failed', err);
    return DEFAULT_AVWAP_SETTINGS;
  }
}

export function saveAvwapSettings(s: AnchoredVwapSettings) {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); }
  catch (err) { console.warn('[AVWAP] settings write failed', err); }
}

export function loadAvwapAnchors(symbol: string): AnchoredVwapInstance[] {
  if (!symbol) return [];
  try {
    const raw = localStorage.getItem(anchorsKey(symbol));
    if (!raw) return [];
    const arr = JSON.parse(raw) as AnchoredVwapInstance[];
    return Array.isArray(arr) ? arr : [];
  } catch (err) {
    console.warn('[AVWAP] anchors read failed', err);
    return [];
  }
}

export function saveAvwapAnchors(symbol: string, anchors: AnchoredVwapInstance[]) {
  if (!symbol) return;
  try { localStorage.setItem(anchorsKey(symbol), JSON.stringify(anchors)); }
  catch (err) { console.warn('[AVWAP] anchors write failed', err); }
}

export function nextAvwapColor(existing: AnchoredVwapInstance[]): string {
  const used = new Set(existing.map(a => a.color));
  return AVWAP_COLORS.find(c => !used.has(c)) ?? AVWAP_COLORS[existing.length % AVWAP_COLORS.length];
}

/** Binary-search anchor lookup, exported for callers that need it. */
export function findAnchorIndexByTime(candles: OHLCV[], anchorTimeSec: number): number {
  if (!candles || candles.length === 0) return -1;
  const first = toSec((candles[0] as any).time);
  if (anchorTimeSec < first) return -1;
  let lo = 0, hi = candles.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const t = toSec((candles[mid] as any).time);
    if (t === anchorTimeSec) return mid;
    if (t < anchorTimeSec) lo = mid + 1; else hi = mid - 1;
  }
  // Nearest <= anchorTime.
  return Math.max(0, hi);
}
