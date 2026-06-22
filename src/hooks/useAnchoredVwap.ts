// Anchored VWAP state — per-symbol instance list + global settings.
// Renderer wiring is performed by the chart components using `useEffect`.

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { OHLCV } from '@/lib/technicalIndicators';
import {
  AVWAP_COLORS,
  AnchoredVwapInstance,
  AnchoredVwapSettings,
  AnchorType,
  DEFAULT_AVWAP_SETTINGS,
  findLastSwingIndex,
  findPrevSessionOpenIndex,
  findSessionOpenIndex,
  labelForAnchor,
  loadAvwapAnchors,
  loadAvwapSettings,
  nextAvwapColor,
  saveAvwapAnchors,
  saveAvwapSettings,
} from '@/lib/anchoredVwap';

export interface UseAnchoredVwapArgs {
  symbol: string;
  region: 'IN' | 'US' | 'CRYPTO';
  candles: OHLCV[];
}

export function useAnchoredVwap({ symbol, region, candles }: UseAnchoredVwapArgs) {
  const [settings, setSettings] = useState<AnchoredVwapSettings>(() => loadAvwapSettings());
  const [anchors, setAnchors] = useState<AnchoredVwapInstance[]>([]);

  // Load anchors when symbol changes
  useEffect(() => {
    setAnchors(loadAvwapAnchors(symbol));
  }, [symbol]);

  // Persist
  useEffect(() => { saveAvwapSettings(settings); }, [settings]);
  useEffect(() => { saveAvwapAnchors(symbol, anchors); }, [symbol, anchors]);

  // Re-resolve anchor indexes against current candle array (timestamp → index).
  // If a stored anchor timestamp is no longer in the loaded series, the anchor
  // is dropped (toast handled by caller via removed list — we silently prune).
  const resolvedAnchors = useMemo<AnchoredVwapInstance[]>(() => {
    if (!candles || candles.length === 0) return anchors;
    return anchors
      .map((a) => {
        // Find the candle whose time matches anchorTime (or nearest <=)
        let idx = -1;
        for (let i = 0; i < candles.length; i++) {
          const t = Number((candles[i] as any).time);
          if (t === a.anchorTime) { idx = i; break; }
          if (t > a.anchorTime) { idx = Math.max(0, i - 1); break; }
        }
        if (idx === -1) idx = candles.length - 1;
        return { ...a, anchorIndex: idx };
      });
  }, [anchors, candles]);

  const addAnchor = useCallback((type: AnchorType, customIndex?: number): { ok: boolean; reason?: string } => {
    if (!candles || candles.length === 0) return { ok: false, reason: 'No data' };

    if (anchors.length >= settings.maxAnchors) {
      return { ok: false, reason: `Max ${settings.maxAnchors} anchored VWAPs — remove one to add another.` };
    }

    let idx = -1;
    if (type === 'session_open') idx = findSessionOpenIndex(candles, region);
    else if (type === 'prev_session_open') idx = findPrevSessionOpenIndex(candles, region);
    else if (type === 'swing_high') idx = findLastSwingIndex(candles, 'high', 3);
    else if (type === 'swing_low') idx = findLastSwingIndex(candles, 'low', 3);
    else if (type === 'custom' && typeof customIndex === 'number') idx = customIndex;

    if (idx < 0 || idx >= candles.length) {
      return { ok: false, reason: 'No matching anchor found in the visible range.' };
    }

    const c = candles[idx];
    const { label, shortLabel } = labelForAnchor(type, c);
    const anchorPrice = type === 'swing_high' ? c.high : type === 'swing_low' ? c.low : c.close;
    const newInst: AnchoredVwapInstance = {
      id: `${type}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      anchorType: type,
      anchorTime: Number((c as any).time),
      anchorIndex: idx,
      anchorPrice,
      label,
      shortLabel,
      color: nextAvwapColor(anchors),
      dashed: settings.lineStyle === 'dashed',
    };

    // Toggle: if an anchor of the same type already exists (for session types), remove instead.
    if (type === 'session_open' || type === 'prev_session_open' || type === 'swing_high' || type === 'swing_low') {
      const existing = anchors.find(a => a.anchorType === type);
      if (existing) {
        setAnchors(prev => prev.filter(a => a.id !== existing.id));
        return { ok: true };
      }
    }

    setAnchors(prev => [...prev, newInst]);
    return { ok: true };
  }, [anchors, candles, region, settings.lineStyle, settings.maxAnchors]);

  const removeAnchor = useCallback((id: string) => {
    setAnchors(prev => prev.filter(a => a.id !== id));
  }, []);

  const clearAll = useCallback(() => setAnchors([]), []);

  const updateSettings = useCallback((patch: Partial<AnchoredVwapSettings>) => {
    setSettings(prev => {
      const next = { ...prev, ...patch };
      if (next.maxAnchors < anchors.length) {
        // Trim oldest
        setAnchors(a => a.slice(a.length - next.maxAnchors));
      }
      return next;
    });
  }, [anchors.length]);

  return {
    anchors: resolvedAnchors,
    settings,
    addAnchor,
    removeAnchor,
    clearAll,
    updateSettings,
    count: anchors.length,
    colors: AVWAP_COLORS,
  };
}
