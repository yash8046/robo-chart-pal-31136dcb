// useVolumeProfile — state, persistence and synchronous (main-thread)
// computation for Volume Profile. Web Worker offload arrives in PR-6.
//
// PR-3 scope: Visible Range only. Session / Fixed / Auto-Anchored land in
// PR-5 / PR-7 / PR-8.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { IChartApi } from 'lightweight-charts';
import {
  calculateVolumeProfile,
  DEFAULT_VP_CONFIG,
  volumeProfileCacheKey,
  type VolumeProfileConfig,
  type VolumeProfileResult,
} from '@/lib/volumeProfile';
import type { OHLCV } from '@/lib/technicalIndicators';
import { todayMarketSessionUtcSec } from '@/lib/chartTime';
import { findLastSwingIndex } from '@/lib/anchoredVwap';

const STORAGE_PREFIX = 'algo.vp.configs.v1.';
const LRU_MAX = 8;
const VISIBLE_DEBOUNCE_MS = 120;

export interface UseVolumeProfileArgs {
  symbol: string;
  timeframe: string;
  candles: OHLCV[];
  chart: IChartApi | null;
  region: 'IN' | 'US' | 'CRYPTO';
}

const SECS_PER_DAY = 24 * 3600;

/**
 * Resolve [openSec, closeSec] for a session N days back. N=0 → today.
 * Crypto = 00:00 UTC..24:00 UTC. IN/US use the same offset shift as today.
 */
function sessionWindow(region: 'IN' | 'US' | 'CRYPTO', daysBack: number): { open: number; close: number } {
  if (region === 'CRYPTO') {
    const now = new Date();
    const todayOpen = Math.floor(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) / 1000);
    const open = todayOpen - daysBack * SECS_PER_DAY;
    return { open, close: open + SECS_PER_DAY };
  }
  const today = todayMarketSessionUtcSec(region);
  return { open: today.open - daysBack * SECS_PER_DAY, close: today.close - daysBack * SECS_PER_DAY };
}

/**
 * Walk back up to 14 days to find the nearest prior session that actually
 * contains candles — skips weekends and holidays implicitly.
 */
function findNonEmptySession(
  candles: OHLCV[],
  region: 'IN' | 'US' | 'CRYPTO',
  startDaysBack: number,
): { open: number; close: number } | null {
  for (let d = startDaysBack; d <= startDaysBack + 14; d++) {
    const w = sessionWindow(region, d);
    for (const c of candles) {
      const t = Number((c as any).time);
      if (t >= w.open && t <= w.close) return w;
    }
  }
  return null;
}

const storageKey = (symbol: string) => `${STORAGE_PREFIX}${symbol}`;

function loadConfigs(symbol: string): VolumeProfileConfig[] {
  if (!symbol) return [];
  try {
    const raw = localStorage.getItem(storageKey(symbol));
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch { return []; }
}

function saveConfigs(symbol: string, configs: VolumeProfileConfig[]) {
  if (!symbol) return;
  try { localStorage.setItem(storageKey(symbol), JSON.stringify(configs)); } catch {}
}

export function useVolumeProfile({ symbol, timeframe, candles, chart, region }: UseVolumeProfileArgs) {
  const [configs, setConfigs] = useState<VolumeProfileConfig[]>([]);
  const [results, setResults] = useState<Record<string, VolumeProfileResult | null>>({});
  const cacheRef = useRef<Map<string, VolumeProfileResult>>(new Map());
  const visibleRangeRef = useRef<{ from: number; to: number } | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ─── Load / persist configs per symbol ───────────────────────────────────
  useEffect(() => {
    setConfigs(loadConfigs(symbol));
  }, [symbol]);

  useEffect(() => {
    saveConfigs(symbol, configs);
  }, [symbol, configs]);

  // ─── Slice candles for a given config ────────────────────────────────────
  const sliceForConfig = useCallback((cfg: VolumeProfileConfig): OHLCV[] => {
    if (!candles || candles.length === 0) return [];
    if (cfg.type === 'visible') {
      const vr = visibleRangeRef.current;
      if (!vr) return candles; // first render — use full set until range arrives
      const fromSec = vr.from;
      const toSec = vr.to;
      const out: OHLCV[] = [];
      for (const c of candles) {
        const t = Number((c as any).time);
        if (t >= fromSec && t <= toSec) out.push(c);
      }
      return out;
    }
    if (cfg.type === 'session') {
      const ref = cfg.sessionRef ?? 'today';
      let win: { open: number; close: number } | null = null;
      if (ref === 'today') {
        win = sessionWindow(region, 0);
      } else if (ref === 'yesterday') {
        win = findNonEmptySession(candles, region, 1);
      } else if (typeof ref === 'object' && 'offset' in ref) {
        // {offset: N} means "last N completed sessions" — union of N prior trading days.
        const n = Math.max(1, Math.min(10, ref.offset));
        let acc: OHLCV[] = [];
        let found = 0, d = 0;
        while (found < n && d < 30) {
          const w = sessionWindow(region, d);
          const hits = candles.filter(c => {
            const t = Number((c as any).time);
            return t >= w.open && t <= w.close;
          });
          if (hits.length > 0) { acc = acc.concat(hits); found++; }
          d++;
        }
        return acc.sort((a, b) => Number((a as any).time) - Number((b as any).time));
      }
      if (!win) return [];
      const out: OHLCV[] = [];
      for (const c of candles) {
        const t = Number((c as any).time);
        if (t >= win.open && t <= win.close) out.push(c);
      }
      return out;
    }
    if (cfg.type === 'fixed' || cfg.type === 'auto_anchored') {
      const s = cfg.startTime ?? 0;
      const e = cfg.endTime ?? Number.MAX_SAFE_INTEGER;
      return candles.filter(c => {
        const t = Number((c as any).time);
        return t >= s && t <= e;
      });
    }
    return candles;
  }, [candles, region]);

  // ─── Recompute (with LRU memoization) ────────────────────────────────────
  const recompute = useCallback(() => {
    if (configs.length === 0) {
      setResults({});
      return;
    }
    const next: Record<string, VolumeProfileResult | null> = {};
    for (const cfg of configs) {
      const subset = sliceForConfig(cfg);
      if (subset.length === 0) { next[cfg.id] = null; continue; }
      const key = volumeProfileCacheKey(symbol, timeframe, subset, cfg);
      let res = cacheRef.current.get(key);
      if (!res) {
        res = calculateVolumeProfile(subset, cfg);
        cacheRef.current.set(key, res);
        if (cacheRef.current.size > LRU_MAX) {
          const first = cacheRef.current.keys().next().value;
          if (first) cacheRef.current.delete(first);
        }
      }
      next[cfg.id] = res;
    }
    setResults(next);
  }, [configs, sliceForConfig, symbol, timeframe]);

  // Recompute when configs / candles change.
  useEffect(() => {
    recompute();
  }, [recompute, candles]);

  // ─── Subscribe to visible logical range (for type='visible') ─────────────
  useEffect(() => {
    if (!chart) return;
    const hasVisible = configs.some(c => c.type === 'visible');
    if (!hasVisible) return;

    const ts = chart.timeScale();
    const handler = () => {
      const lr = ts.getVisibleLogicalRange();
      if (!lr || !candles.length) return;
      const lo = Math.max(0, Math.floor(lr.from));
      const hi = Math.min(candles.length - 1, Math.ceil(lr.to));
      const fromT = Number((candles[lo] as any).time);
      const toT = Number((candles[hi] as any).time);
      visibleRangeRef.current = { from: fromT, to: toT };
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => { recompute(); }, VISIBLE_DEBOUNCE_MS);
    };
    handler(); // seed
    try { ts.subscribeVisibleLogicalRangeChange(handler); } catch {}
    return () => {
      try { ts.unsubscribeVisibleLogicalRangeChange(handler); } catch {}
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [chart, configs, candles, recompute]);

  // ─── Mutators ────────────────────────────────────────────────────────────
  const addConfig = useCallback((patch: Partial<VolumeProfileConfig> & { type: VolumeProfileConfig['type'] }) => {
    // Auto-fill sensible defaults for range-based types so they render
    // immediately without an explicit drag UI.
    const filled: Partial<VolumeProfileConfig> = { ...patch };
    if (patch.type === 'fixed' && (patch.startTime == null || patch.endTime == null)) {
      if (candles.length >= 2) {
        const n = candles.length;
        const startIdx = Math.max(0, n - 60);
        filled.startTime = Number((candles[startIdx] as any).time);
        filled.endTime = Number((candles[n - 1] as any).time);
      }
    }
    if (patch.type === 'auto_anchored' && (patch.startTime == null || patch.endTime == null)) {
      const ref = patch.anchorRef ?? { kind: 'swing_low' as const };
      filled.anchorRef = ref;
      if (candles.length >= 8) {
        let idx = -1;
        if (ref.kind === 'swing_high') idx = findLastSwingIndex(candles, 'high', 3);
        else if (ref.kind === 'swing_low') idx = findLastSwingIndex(candles, 'low', 3);
        else if (ref.kind === 'trend_change') {
          // Use the most recent swing of either kind.
          const hi = findLastSwingIndex(candles, 'high', 3);
          const lo = findLastSwingIndex(candles, 'low', 3);
          idx = Math.max(hi, lo);
        }
        if (idx < 0) idx = Math.max(0, candles.length - 60); // fallback
        filled.startTime = Number((candles[idx] as any).time);
        filled.endTime = Number((candles[candles.length - 1] as any).time);
      }
    }
    const cfg: VolumeProfileConfig = {
      ...DEFAULT_VP_CONFIG,
      id: `vp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      ...filled,
    } as VolumeProfileConfig;
    setConfigs(prev => [...prev, cfg]);
    return cfg.id;
  }, [candles]);

  const updateConfig = useCallback((id: string, patch: Partial<VolumeProfileConfig>) => {
    setConfigs(prev => prev.map(c => (c.id === id ? { ...c, ...patch } : c)));
  }, []);

  const removeConfig = useCallback((id: string) => {
    setConfigs(prev => prev.filter(c => c.id !== id));
    setResults(prev => {
      const { [id]: _drop, ...rest } = prev;
      return rest;
    });
  }, []);

  const toggleVisibleRange = useCallback(() => {
    const existing = configs.find(c => c.type === 'visible');
    if (existing) removeConfig(existing.id);
    else addConfig({ type: 'visible' });
  }, [configs, addConfig, removeConfig]);

  const activeProfiles = useMemo(() =>
    configs.map(c => ({ config: c, result: results[c.id] ?? null })),
    [configs, results],
  );

  return {
    configs,
    results,
    activeProfiles,
    addConfig,
    updateConfig,
    removeConfig,
    toggleVisibleRange,
  };
}
