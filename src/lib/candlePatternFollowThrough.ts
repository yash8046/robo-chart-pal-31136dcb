// ============================================================================
// Candlestick Pattern — Follow-Through Tracker
// Spec: .lovable/plan.md §6 (Candlestick Intelligence Engine v3)
//
// Records the next-N-bar outcome for completed pattern detections and feeds a
// per-(pattern, contextBucket) "historical edge" multiplier back into scoring.
// Storage: localStorage ring buffer, capped at 500 events per pattern code.
// ============================================================================

export type FtOutcome = 'success' | 'fail' | 'neutral';

export interface FtEvent {
  code: string;        // pattern code
  ctx: string;         // contextBucket id
  outcome: FtOutcome;
  mfe: number;         // max favorable excursion in ATR units
  mae: number;         // max adverse excursion in ATR units
  ts: number;          // event timestamp ms
}

interface Store { [code: string]: FtEvent[]; }

const KEY = 'ai.candle.ft.v1';
const MAX_PER_CODE = 500;
const MIN_SAMPLES = 20;

function isBrowser() { return typeof window !== 'undefined' && !!window.localStorage; }

function load(): Store {
  if (!isBrowser()) return {};
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') as Store; }
  catch { return {}; }
}
function save(s: Store) {
  if (!isBrowser()) return;
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* quota */ }
}

export function recordFollowThrough(ev: FtEvent) {
  const s = load();
  const arr = s[ev.code] ?? [];
  arr.push(ev);
  if (arr.length > MAX_PER_CODE) arr.splice(0, arr.length - MAX_PER_CODE);
  s[ev.code] = arr;
  save(s);
}

/**
 * Returns multiplier in [0.9, 1.1] once ≥MIN_SAMPLES exist for the bucket.
 * Otherwise returns 1.0 (no signal).
 */
export function getHistoricalEdge(code: string, ctxBucket?: string): number {
  const s = load();
  const all = s[code] ?? [];
  const pool = ctxBucket ? all.filter(e => e.ctx === ctxBucket) : all;
  if (pool.length < MIN_SAMPLES) return 1.0;
  const wins = pool.filter(e => e.outcome === 'success').length;
  const rate = wins / pool.length;
  // map 0.30 → 0.90, 0.50 → 1.00, 0.70+ → 1.10
  const mult = 0.9 + Math.max(0, Math.min(0.2, (rate - 0.3) / 0.4 * 0.2));
  return mult;
}

/**
 * Compute outcomes for completed pattern hits given the full candle series.
 * Call this periodically — it walks unrecorded anchors and writes results.
 * The caller passes a stable symbol-scoped key so we don't double-count bars.
 */
export interface PendingPattern {
  code: string;
  ctxBucket: string;
  anchor: number;            // bar index of the confirming candle
  direction: 'bullish' | 'bearish' | 'neutral';
  invalidation: number;      // price level that, if breached, = fail
}

export interface FtBar { high: number; low: number; close: number; }

const SEEN_KEY = 'ai.candle.ft.seen.v1';
function loadSeen(): Record<string, number> {
  if (!isBrowser()) return {};
  try { return JSON.parse(localStorage.getItem(SEEN_KEY) || '{}'); }
  catch { return {}; }
}
function saveSeen(s: Record<string, number>) {
  if (!isBrowser()) return;
  try { localStorage.setItem(SEEN_KEY, JSON.stringify(s)); } catch { /* quota */ }
}

export function evaluatePending(
  scopeKey: string,            // e.g. "RELIANCE.NS@1D"
  pendings: PendingPattern[],
  bars: FtBar[],
  atrSeries: number[],
  windowBars: number,
) {
  if (!pendings.length || !bars.length) return;
  const seen = loadSeen();
  for (const p of pendings) {
    const key = `${scopeKey}|${p.code}@${p.anchor}`;
    if (seen[key]) continue;
    const lastIdx = Math.min(bars.length - 1, p.anchor + windowBars);
    if (lastIdx <= p.anchor) continue;
    if (lastIdx === bars.length - 1 && lastIdx - p.anchor < windowBars) continue; // window not closed yet
    const a = atrSeries[p.anchor] || 1e-9;
    const ref = bars[p.anchor].close;
    let mfe = 0, mae = 0, failed = false;
    for (let i = p.anchor + 1; i <= lastIdx; i++) {
      const b = bars[i];
      if (p.direction === 'bullish') {
        mfe = Math.max(mfe, (b.high - ref) / a);
        mae = Math.min(mae, (b.low - ref) / a);
        if (b.low < p.invalidation) { failed = true; break; }
      } else if (p.direction === 'bearish') {
        mae = Math.max(mae, (b.high - ref) / a);
        mfe = Math.max(mfe, (ref - b.low) / a);
        if (b.high > p.invalidation) { failed = true; break; }
      }
    }
    let outcome: FtOutcome = 'neutral';
    if (failed) outcome = 'fail';
    else if (mfe >= 1.0) outcome = 'success';
    recordFollowThrough({ code: p.code, ctx: p.ctxBucket, outcome, mfe, mae, ts: Date.now() });
    seen[key] = Date.now();
  }
  // prune seen older than 30 days
  const cutoff = Date.now() - 30 * 24 * 3600 * 1000;
  for (const k of Object.keys(seen)) if (seen[k] < cutoff) delete seen[k];
  saveSeen(seen);
}
