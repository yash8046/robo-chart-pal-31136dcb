import { useState, useCallback, useEffect } from 'react';
import { defaultParamsFor, INDICATOR_INDEX } from '@/lib/indicatorLibrary';
import { useGamificationContext } from '@/contexts/GamificationContext';

export interface IndicatorConfig {
  id: string;
  type: string;
  params: Record<string, number>;
  color: string;
  // legacy fields kept for any old reader; not used by renderer
  period?: number;
  enabled?: boolean;
}

const FAV_KEY = 'algo.chart.indicators.favorites';
const RECENT_KEY = 'algo.chart.indicators.recent';
const RECENT_MAX = 8;

function readSet(key: string): string[] {
  try { return JSON.parse(localStorage.getItem(key) || '[]'); } catch { return []; }
}
function writeSet(key: string, arr: string[]) {
  try { localStorage.setItem(key, JSON.stringify(arr)); } catch {}
}

export function useChartIndicators() {
  const [indicators, setIndicators] = useState<IndicatorConfig[]>([]);
  const [favorites, setFavorites] = useState<string[]>(() => readSet(FAV_KEY));
  const [recent, setRecent] = useState<string[]>(() => readSet(RECENT_KEY));
  const { awardXP } = useGamificationContext();

  useEffect(() => { writeSet(FAV_KEY, favorites); }, [favorites]);
  useEffect(() => { writeSet(RECENT_KEY, recent); }, [recent]);

  const addIndicator = useCallback((type: string, params?: Record<string, number>) => {
    const def = INDICATOR_INDEX[type];
    if (!def) return;
    const finalParams = { ...defaultParamsFor(type), ...(params || {}) };
    const cfg: IndicatorConfig = {
      id: `${type}_${Date.now()}_${Math.floor(Math.random() * 9999)}`,
      type,
      params: finalParams,
      color: def.color,
      period: finalParams.period, // legacy compat
    };
    setIndicators(prev => [...prev, cfg]);
    setRecent(prev => [type, ...prev.filter(t => t !== type)].slice(0, RECENT_MAX));
    awardXP('USE_INDICATOR').catch(() => {});
  }, [awardXP]);

  // Toggle by type — kept for backward compat with old modal/dock callers.
  // If any indicator of this type is active, removes the FIRST; otherwise adds default.
  const toggleIndicator = useCallback((type: string, period?: number) => {
    setIndicators(prev => {
      const existingIdx = prev.findIndex(i => i.type === type);
      if (existingIdx >= 0) return prev.filter((_, i) => i !== existingIdx);
      const def = INDICATOR_INDEX[type];
      if (!def) return prev;
      const base = defaultParamsFor(type);
      if (period != null && 'period' in base) base.period = period;
      const cfg: IndicatorConfig = {
        id: `${type}_${Date.now()}_${Math.floor(Math.random() * 9999)}`,
        type, params: base, color: def.color, period: base.period,
      };
      setRecent(r => [type, ...r.filter(t => t !== type)].slice(0, RECENT_MAX));
      awardXP('USE_INDICATOR').catch(() => {});
      return [...prev, cfg];
    });
  }, [awardXP]);

  const removeIndicator = useCallback((id: string) => {
    setIndicators(prev => prev.filter(i => i.id !== id));
  }, []);

  const updateIndicatorParams = useCallback((id: string, params: Record<string, number>) => {
    setIndicators(prev => prev.map(i => i.id === id ? { ...i, params: { ...i.params, ...params }, period: { ...i.params, ...params }.period } : i));
  }, []);

  const toggleFavorite = useCallback((type: string) => {
    setFavorites(prev => prev.includes(type) ? prev.filter(t => t !== type) : [...prev, type]);
  }, []);

  // Replace the entire active list — used when applying a template preset.
  const replaceAll = useCallback((items: Array<Omit<IndicatorConfig, 'id'>>) => {
    setIndicators(items.map((cfg) => ({
      ...cfg,
      id: `${cfg.type}_${Date.now()}_${Math.floor(Math.random() * 9999)}`,
    })));
  }, []);

  return {
    indicators,
    favorites,
    recent,
    addIndicator,
    toggleIndicator,
    removeIndicator,
    updateIndicatorParams,
    toggleFavorite,
    replaceAll,
  };
}
