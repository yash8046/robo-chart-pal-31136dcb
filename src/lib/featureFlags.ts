import { supabase } from '@/integrations/supabase/client';

export interface FeatureFlag {
  key: string;
  name: string;
  description: string | null;
  category: string;
  enabled: boolean;
  rollout_percentage: number;
  value: any;
  target_roles: string[];
  is_kill_switch: boolean;
  updated_at: string;
}

type Listener = (flags: Record<string, FeatureFlag>) => void;

class FlagStore {
  private flags: Record<string, FeatureFlag> = {};
  private listeners = new Set<Listener>();
  private loaded = false;
  private loadingPromise: Promise<void> | null = null;

  async load() {
    if (this.loadingPromise) return this.loadingPromise;
    this.loadingPromise = (async () => {
      const { data } = await supabase.from('feature_flags').select('*');
      if (data) {
        this.flags = {};
        data.forEach((f: any) => { this.flags[f.key] = f as FeatureFlag; });
        this.loaded = true;
        this.emit();
      }
    })();
    return this.loadingPromise;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    if (this.loaded) listener(this.flags);
    return () => this.listeners.delete(listener);
  }

  private emit() { this.listeners.forEach((l) => l(this.flags)); }

  get(key: string): FeatureFlag | undefined { return this.flags[key]; }
  isEnabled(key: string): boolean { return !!this.flags[key]?.enabled; }
  getValue<T = any>(key: string, fallback?: T): T {
    const f = this.flags[key];
    if (!f) return fallback as T;
    return (f.value === null || f.value === undefined ? fallback : f.value) as T;
  }
  all(): Record<string, FeatureFlag> { return this.flags; }

  startRealtime() {
    supabase
      .channel('feature_flags_realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'feature_flags' }, (payload) => {
        const newRow = (payload.new as any) || null;
        const oldRow = (payload.old as any) || null;
        if (payload.eventType === 'DELETE' && oldRow?.key) {
          delete this.flags[oldRow.key];
        } else if (newRow?.key) {
          this.flags[newRow.key] = newRow as FeatureFlag;
        }
        this.emit();
      })
      .subscribe();
  }
}

export const flagStore = new FlagStore();

// Auto-init
flagStore.load().then(() => flagStore.startRealtime()).catch(() => {});

import { useEffect, useState } from 'react';
export function useFeatureFlag(key: string): FeatureFlag | undefined {
  const [flag, setFlag] = useState<FeatureFlag | undefined>(flagStore.get(key));
  useEffect(() => flagStore.subscribe((flags) => setFlag(flags[key])), [key]);
  return flag;
}

export function useAllFlags(): Record<string, FeatureFlag> {
  const [all, setAll] = useState(flagStore.all());
  useEffect(() => flagStore.subscribe((flags) => setAll({ ...flags })), []);
  return all;
}
