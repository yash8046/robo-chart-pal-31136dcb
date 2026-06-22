// Anchored VWAP — pure compute + anchor finders + storage helpers.
//
// Distinct from `calcVWAP` in technicalIndicators.ts (which accumulates from
// the dataset start, a known bug tracked separately). This module computes
// VWAP starting from any user/system-chosen candle index, with no daily reset.

import type { OHLCV } from './technicalIndicators';
import { detectStrictSwings } from './smcSweepPipeline';
import { todayMarketSessionUtcSec } from './chartTime';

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
  anchorIndex: number;     // index into the current candle array
  anchorPrice: number;
  label: string;           // e.g. "Today's Open" or "Swing Low — 18 Jun 10:30"
  shortLabel: string;      // e.g. "TO", "SL"
  color: string;           // CSS color
  dashed?: boolean;
}

export interface AnchoredVwapPoint { time: any; value: number; }

export interface AnchoredVwapSettings {
  maxAnchors: number;             // 1..3, default 3
  lineStyle: 'solid' | 'dashed';
  showAnchorLabels: boolean;
  autoRemoveSessionOnNewSession: boolean;
}

export const DEFAULT_AVWAP_SETTINGS: AnchoredVwapSettings = {
  maxAnchors: 3,
  lineStyle: 'solid',
  showAnchorLabels: true,
  autoRemoveSessionOnNewSession: true,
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
 */
export function calculateAnchoredVWAP(
  candles: OHLCV[],
  anchorIndex: number,
): AnchoredVwapPoint[] {
  if (!candles || candles.length === 0) return [];
  const start = Math.max(0, Math.min(anchorIndex, candles.length - 1));
  const out: AnchoredVwapPoint[] = new Array(candles.length - start);

  // Detect if the whole window has any volume; if not, fall back to equal weight.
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

// ─── Anchor finders ────────────────────────────────────────────────────────

const toSec = (t: any): number =>
  typeof t === 'number' ? t : (t?.timestamp ?? Date.parse(String(t)) / 1000);

/** Index of the first candle whose time >= today's session open (region-aware). */
export function findSessionOpenIndex(candles: OHLCV[], region: 'IN' | 'US' | 'CRYPTO'): number {
  if (!candles || candles.length === 0) return -1;
  let openSec: number;
  if (region === 'CRYPTO') {
    // 00:00 UTC of today
    const now = new Date();
    openSec = Math.floor(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) / 1000);
  } else {
    openSec = todayMarketSessionUtcSec(region).open;
  }
  for (let i = 0; i < candles.length; i++) {
    if (toSec((candles[i] as any).time) >= openSec) return i;
  }
  return -1;
}

/** Index of the first candle of the previous session. */
export function findPrevSessionOpenIndex(candles: OHLCV[], region: 'IN' | 'US' | 'CRYPTO'): number {
  const todayIdx = findSessionOpenIndex(candles, region);
  if (todayIdx <= 0) return -1;
  // Walk backwards: skip same-session bars (≥ today's open), find first that's
  // strictly before today's open — that's the LAST bar of yesterday. Then walk
  // back further until the gap > ~6h to identify yesterday's open.
  const todayOpenSec = toSec((candles[todayIdx] as any).time);
  // Yesterday's open ≈ first bar whose time >= (todayOpenSec - 24h) but < todayOpenSec.
  const yOpenLB = todayOpenSec - 24 * 3600;
  for (let i = 0; i < todayIdx; i++) {
    const t = toSec((candles[i] as any).time);
    if (t >= yOpenLB && t < todayOpenSec) return i;
  }
  // Fallback: simply the bar right after the most-recent ≥6h gap before today.
  return Math.max(0, todayIdx - 1);
}

/** Index of the most recent confirmed swing high (or low). */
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
  if (type === 'prev_session_open') return { label: "Yesterday's Open", shortLabel: short };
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
  } catch { return DEFAULT_AVWAP_SETTINGS; }
}

export function saveAvwapSettings(s: AnchoredVwapSettings) {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch {}
}

export function loadAvwapAnchors(symbol: string): AnchoredVwapInstance[] {
  if (!symbol) return [];
  try {
    const raw = localStorage.getItem(anchorsKey(symbol));
    if (!raw) return [];
    const arr = JSON.parse(raw) as AnchoredVwapInstance[];
    return Array.isArray(arr) ? arr : [];
  } catch { return []; }
}

export function saveAvwapAnchors(symbol: string, anchors: AnchoredVwapInstance[]) {
  if (!symbol) return;
  try { localStorage.setItem(anchorsKey(symbol), JSON.stringify(anchors)); } catch {}
}

export function nextAvwapColor(existing: AnchoredVwapInstance[]): string {
  const used = new Set(existing.map(a => a.color));
  return AVWAP_COLORS.find(c => !used.has(c)) ?? AVWAP_COLORS[existing.length % AVWAP_COLORS.length];
}
