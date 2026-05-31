// Indicator templates — save/load complete indicator-config bundles.
// Backed by localStorage; survives across sessions.
import { useCallback, useEffect, useState } from 'react';
import type { IndicatorConfig } from './useChartIndicators';

export interface IndicatorTemplate {
  id: string;
  name: string;
  createdAt: number;
  // Strip transient `id` from each indicator; regenerate on apply.
  items: Array<Omit<IndicatorConfig, 'id'>>;
}

const KEY = 'algo.chart.indicatorTemplates.v1';

function read(): IndicatorTemplate[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((t) => t && typeof t.name === 'string' && Array.isArray(t.items));
  } catch { return []; }
}

function write(list: IndicatorTemplate[]) {
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch {}
}

export function useIndicatorTemplates() {
  const [templates, setTemplates] = useState<IndicatorTemplate[]>(() => read());

  // Keep multiple components/tabs in sync.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === KEY) setTemplates(read());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const save = useCallback((name: string, current: IndicatorConfig[]) => {
    const trimmedName = name.trim() || `Template ${Date.now()}`;
    const items = current.map(({ id: _omit, ...rest }) => rest);
    setTemplates((prev) => {
      // Replace existing template with the same name; otherwise append.
      const idx = prev.findIndex((t) => t.name.toLowerCase() === trimmedName.toLowerCase());
      const tpl: IndicatorTemplate = {
        id: idx >= 0 ? prev[idx].id : `tpl_${Date.now()}_${Math.floor(Math.random() * 9999)}`,
        name: trimmedName,
        createdAt: Date.now(),
        items,
      };
      const next = [...prev];
      if (idx >= 0) next[idx] = tpl; else next.push(tpl);
      write(next);
      return next;
    });
  }, []);

  const remove = useCallback((id: string) => {
    setTemplates((prev) => {
      const next = prev.filter((t) => t.id !== id);
      write(next);
      return next;
    });
  }, []);

  const rename = useCallback((id: string, name: string) => {
    setTemplates((prev) => {
      const next = prev.map((t) => (t.id === id ? { ...t, name: name.trim() || t.name } : t));
      write(next);
      return next;
    });
  }, []);

  return { templates, save, remove, rename };
}
