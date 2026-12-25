import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { readDevice, writeDevice } from '@/lib/deviceCache';

/** A flag is on or off for everyone. The table also has rollout_percentage and target_roles; nothing
 *  reads them, so they are left out here. */
export interface FeatureFlag {
  key: string;
  name: string;
  description: string | null;
  category: string;
  enabled: boolean;
  value: any;
  is_kill_switch: boolean;
  updated_at: string;
}

type Listener = (flags: Record<string, FeatureFlag>) => void;

const FALLBACK_ENABLED: Record<string, boolean> = {
  ad_mode: true,
  ai_global_kill: false,
  paper_trading_kill: false,
  crypto_enabled: true,
  us_market_enabled: false,
  india_market_enabled: true,
  algo_bot_enabled: true,
  explain_chart_enabled: true,
  signup_enabled: true,
  email_verification_enabled: true,
  push_notifications_enabled: true,
  model_confidence_gauge: true,
  multi_timeframe_analysis: true,
};

/** The switches as last seen on this device, so a start does not show sections and hide them again. */
const DEVICE_KEY = 'algoinsight:flags:v1';

class FlagStore {
  private flags: Record<string, FeatureFlag> = readDevice<Record<string, FeatureFlag>>(DEVICE_KEY) ?? {};
  private listeners = new Set<Listener>();
  private loaded = Object.keys(this.flags).length > 0;
  private loadingPromise: Promise<void> | null = null;
  private realtimeStarted = false;

  async load(force = false) {
    if (force) this.loadingPromise = null;
    if (this.loadingPromise) return this.loadingPromise;
    this.loadingPromise = (async () => {
      const { data, error } = await supabase.from('feature_flags').select('*');
      if (error) {
        this.loadingPromise = null;
        throw error;
      }
      this.flags = {};
      (data || []).forEach((f: any) => { this.flags[f.key] = f as FeatureFlag; });
      this.loaded = true;
      this.emit();
    })();
    return this.loadingPromise;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    if (this.loaded) listener(this.flags);
    return () => this.listeners.delete(listener);
  }

  private emit() {
    writeDevice(DEVICE_KEY, this.flags);
    this.listeners.forEach((l) => l(this.flags));
  }

  upsertLocal(flag: FeatureFlag) {
    this.flags[flag.key] = flag;
    this.loaded = true;
    this.emit();
  }

  get(key: string): FeatureFlag | undefined { return this.flags[key]; }
  isEnabled(key: string, fallback = FALLBACK_ENABLED[key] ?? false): boolean { return this.flags[key]?.enabled ?? fallback; }
  getValue<T = any>(key: string, fallback?: T): T {
    const f = this.flags[key];
    if (!f) return fallback as T;
    return (f.value === null || f.value === undefined ? fallback : f.value) as T;
  }
  all(): Record<string, FeatureFlag> { return this.flags; }

  startRealtime() {
    if (this.realtimeStarted) return;
    this.realtimeStarted = true;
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
export const isFeatureEnabled = (key: string, fallback?: boolean) => flagStore.isEnabled(key, fallback);
// Auto-init
flagStore.load().then(() => flagStore.startRealtime()).catch(() => {});

export function useFeatureFlag(key: string): FeatureFlag | undefined {
  const [flag, setFlag] = useState<FeatureFlag | undefined>(flagStore.get(key));
  useEffect(() => flagStore.subscribe((flags) => setFlag(flags[key])), [key]);
  return flag;
}

export function useFeatureEnabled(key: string, fallback = FALLBACK_ENABLED[key] ?? false): boolean {
  const flag = useFeatureFlag(key);
  return flag?.enabled ?? fallback;
}

export function useAllFlags(): Record<string, FeatureFlag> {
  const [all, setAll] = useState(flagStore.all());
  useEffect(() => flagStore.subscribe((flags) => setAll({ ...flags })), []);
  return all;
}
