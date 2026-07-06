// Anchored VWAP state — per-symbol instance list + global settings.
// Atomic symbol hydration prevents cross-symbol localStorage corruption;
// out-of-history anchors are dropped (with a one-time toast) rather than
// clamped to a nonsense bar.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useToast } from '@/hooks/use-toast';
import type { OHLCV } from '@/lib/technicalIndicators';
import {
  AVWAP_COLORS,
  AnchoredVwapInstance,
  AnchoredVwapSettings,
  AnchorType,
  findAnchorIndexByTime,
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
  /** Bump on each live tick so consumers can re-render (optional). */
  candleVersion?: number;
}

const TOGGLEABLE: ReadonlySet<AnchorType> = new Set<AnchorType>([
  'session_open', 'prev_session_open', 'swing_high', 'swing_low',
]);

export function useAnchoredVwap({ symbol, region, candles, candleVersion }: UseAnchoredVwapArgs) {
  const { toast } = useToast();
  const [settings, setSettings] = useState<AnchoredVwapSettings>(() => loadAvwapSettings());

  // Anchors state is always in sync with `hydratedSymbol`. Persistence and
  // renderer output only trust anchors when `hydratedSymbol === symbol`.
  const [anchors, setAnchors] = useState<AnchoredVwapInstance[]>(() => loadAvwapAnchors(symbol));
  const [hydratedSymbol, setHydratedSymbol] = useState<string>(symbol);

  // Toast dedupe for pruned anchors — declared before the symbol-switch
  // effect so it can be cleared as part of atomic hydration.
  const notifiedPruneIds = useRef<Set<string>>(new Set());

  // Symbol switch → atomically swap anchors, hydration marker, and reset
  // the per-symbol notification cache (prevents unbounded growth across
  // repeated symbol switches).
  useEffect(() => {
    if (hydratedSymbol === symbol) return;
    setAnchors(loadAvwapAnchors(symbol));
    setHydratedSymbol(symbol);
    notifiedPruneIds.current.clear();
  }, [symbol, hydratedSymbol]);

  // Persist settings.
  useEffect(() => { saveAvwapSettings(settings); }, [settings]);

  // Persist anchors ONLY when they belong to the current symbol. The guard
  // rejects the transient render between a symbol change and its hydration
  // where `anchors` still holds the previous symbol's data.
  useEffect(() => {
    if (hydratedSymbol !== symbol) return;
    saveAvwapAnchors(symbol, anchors);
  }, [symbol, hydratedSymbol, anchors]);

  // Re-resolve anchor indexes against the current candle array.
  // Anchors older than the loaded history are marked invalid (pruned below).
  const { valid, invalid } = useMemo(() => {
    if (hydratedSymbol !== symbol) return { valid: [] as AnchoredVwapInstance[], invalid: [] as AnchoredVwapInstance[] };
    if (!candles || candles.length === 0) return { valid: anchors, invalid: [] as AnchoredVwapInstance[] };
    const validOut: AnchoredVwapInstance[] = [];
    const invalidOut: AnchoredVwapInstance[] = [];
    for (const a of anchors) {
      const idx = findAnchorIndexByTime(candles, a.anchorTime);
      if (idx < 0) invalidOut.push(a);
      else validOut.push({ ...a, anchorIndex: idx });
    }
    return { valid: validOut, invalid: invalidOut };
    // candleVersion is included so live ticks re-run this (candles is a ref
    // in some callers and won't change identity).
  }, [anchors, candles, hydratedSymbol, symbol, candleVersion]);

  // Prune invalid anchors + notify once each.
  useEffect(() => {
    if (invalid.length === 0) return;
    const fresh = invalid.filter(a => !notifiedPruneIds.current.has(a.id));
    fresh.forEach(a => {
      notifiedPruneIds.current.add(a.id);
      toast({
        title: 'Anchored VWAP removed',
        description: `${a.label} is outside the loaded history and was removed.`,
      });
    });
    const invalidIds = new Set(invalid.map(a => a.id));
    setAnchors(prev => prev.filter(a => !invalidIds.has(a.id)));
  }, [invalid, toast]);

  const addAnchor = useCallback((type: AnchorType, customIndex?: number): { ok: boolean; reason?: string } => {
    if (!candles || candles.length === 0) return { ok: false, reason: 'No data' };

    // Toggle-off ALWAYS wins over the max-anchors check so the user can
    // remove an active anchor even when the cap is reached.
    if (TOGGLEABLE.has(type)) {
      const existing = anchors.find(a => a.anchorType === type);
      if (existing) {
        setAnchors(prev => prev.filter(a => a.id !== existing.id));
        return { ok: true };
      }
    }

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
      return { ok: false, reason: 'No matching anchor found in the loaded range.' };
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
    };

    setAnchors(prev => [...prev, newInst]);
    return { ok: true };
  }, [anchors, candles, region, settings.maxAnchors]);

  const removeAnchor = useCallback((id: string) => {
    setAnchors(prev => prev.filter(a => a.id !== id));
  }, []);

  const clearAll = useCallback(() => setAnchors([]), []);

  const updateSettings = useCallback((patch: Partial<AnchoredVwapSettings>) => {
    setSettings(prev => {
      const next = { ...prev, ...patch };
      if (typeof patch.maxAnchors === 'number' && patch.maxAnchors < anchors.length) {
        setAnchors(a => a.slice(a.length - patch.maxAnchors!));
      }
      return next;
    });
  }, [anchors.length]);

  return {
    anchors: valid,
    settings,
    addAnchor,
    removeAnchor,
    clearAll,
    updateSettings,
    count: valid.length,
    colors: AVWAP_COLORS,
  };
}
