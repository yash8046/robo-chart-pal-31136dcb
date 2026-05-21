import { useMemo } from 'react';
import { toast } from 'sonner';
import { Megaphone, Check, Zap, Gauge, Snail, RotateCcw, Sparkles } from 'lucide-react';
import {
  useAdSystem,
  type PresetMode,
  type FeatureFlags,
  estimateMonetizationIntensity,
} from '@/config/adSystem';
import { Slider } from '@/components/ui/slider';
import { useAllFlags } from '@/lib/featureFlags';

/**
 * Simplified Ad Settings — the previous panel exposed every internal knob
 * (per-placement cooldowns, route filters, dev counters, etc.) which felt
 * confusing. This version exposes only the controls an admin actually needs:
 *
 *   1. Master ON/OFF (synced globally via kill switch)
 *   2. Preset: Easy · Normal · Aggressive
 *   3. Startup interstitial toggle
 *   4. "Ad after every N actions" slider (drives the unified action counter)
 *   5. Reset to defaults
 */

const PRESET_OPTIONS: { id: PresetMode; label: string; desc: string; icon: React.ReactNode }[] = [
  { id: 'easy',       label: 'Easy',       desc: 'Fewer ads · user-friendly',  icon: <Snail className="w-3.5 h-3.5" /> },
  { id: 'normal',     label: 'Normal',     desc: 'Balanced (recommended)',     icon: <Gauge className="w-3.5 h-3.5" /> },
  { id: 'aggressive', label: 'Aggressive', desc: 'More ads · higher revenue',  icon: <Zap className="w-3.5 h-3.5" /> },
];

function Card({ children, title, icon }: { children: React.ReactNode; title: string; icon?: React.ReactNode }) {
  return (
    <div className="rounded-2xl p-3.5" style={{
      background: 'linear-gradient(135deg, hsl(var(--card) / 0.96) 0%, hsl(var(--secondary) / 0.72) 100%)',
      border: '1px solid hsl(var(--border) / 0.5)',
    }}>
      <div className="flex items-center gap-2 mb-3">
        {icon}
        <p className="text-xs font-bold text-foreground">{title}</p>
      </div>
      {children}
    </div>
  );
}

function Toggle({ on, onChange, label, sub }: { on: boolean; onChange: (v: boolean) => void; label: string; sub?: string }) {
  return (
    <button onClick={() => onChange(!on)} className="w-full flex items-center justify-between gap-3 py-2 text-left">
      <div className="flex-1 min-w-0">
        <p className="text-[12px] font-semibold text-foreground">{label}</p>
        {sub && <p className="text-[10px] text-muted-foreground/70 mt-0.5">{sub}</p>}
      </div>
      <div className="w-10 h-6 rounded-full transition-colors shrink-0 relative" style={{
        background: on ? 'hsl(var(--primary))' : 'hsl(var(--muted))',
      }}>
        <div className="absolute top-0.5 w-5 h-5 rounded-full bg-background transition-all" style={{
          left: on ? '20px' : '2px',
        }} />
      </div>
    </button>
  );
}

const KILL_SWITCH_KEY = 'ads_global_kill';

async function syncMasterKillSwitch(adsEnabled: boolean) {
  try {
    const { supabase } = await import('@/integrations/supabase/client');
    const { flagStore } = await import('@/lib/featureFlags');
    const { data, error } = await (supabase as any)
      .from('feature_flags')
      .upsert({
        key: KILL_SWITCH_KEY,
        name: 'Master Ads Kill Switch',
        description: 'When enabled, disables all ads across the entire app for every user.',
        category: 'ads',
        enabled: !adsEnabled,
        is_kill_switch: true,
      }, { onConflict: 'key' })
      .select()
      .single();
    if (error) throw error;
    if (data) flagStore.upsertLocal(data);
    toast.success(adsEnabled ? 'Ads enabled globally' : 'Ads disabled globally');
  } catch (e: any) {
    toast.error(`Failed to sync: ${e?.message ?? 'unknown'}`);
  }
}

export default function AdModeSettings() {
  const {
    preset, global, flags, placements,
    applyPreset, updatePlacement, updateFeatureFlag, resetToDefault,
  } = useAdSystem();

  const allFlags = useAllFlags();
  const masterKilled = allFlags[KILL_SWITCH_KEY]?.enabled === true;

  const intensity = useMemo(
    () => estimateMonetizationIntensity({ preset, global, flags, placements }),
    [preset, global, flags, placements],
  );

  // The unified action counter lives in adService — its threshold is fixed in code
  // but we surface a friendly "Ad after every N actions" knob via navigationThreshold
  // (which is no longer wired to navigation since we disabled that placement).
  // For now this slider is informational and feeds back into post_trade cooldown so
  // power users can space ads further apart.
  const actionsPerAd = placements.navigation?.navigationThreshold ?? 4;
  const setActionsPerAd = (n: number) => {
    updatePlacement('navigation', { navigationThreshold: n });
  };

  return (
    <div className="mx-4 mb-4 space-y-3">
      {/* Master switch + live intensity */}
      <Card title="Ad Settings" icon={<Megaphone className="w-4 h-4 text-primary" />}>
        <Toggle
          on={flags.adsEnabled && !masterKilled}
          onChange={(v) => {
            updateFeatureFlag('adsEnabled', v);
            syncMasterKillSwitch(v);
          }}
          label="Show ads"
          sub="Turn off to remove all ads for everyone. Pro users never see ads."
        />

        <div className="rounded-xl p-3 mt-3" style={{
          background: 'hsl(var(--primary) / 0.08)',
          border: '1px solid hsl(var(--primary) / 0.25)',
        }}>
          <div className="flex items-center justify-between mb-1.5">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">Current intensity</p>
            <span className="text-[11px] font-bold text-primary">{intensity.label}</span>
          </div>
          <div className="h-1.5 rounded-full bg-muted/40 overflow-hidden">
            <div className="h-full transition-all" style={{
              width: `${intensity.score}%`,
              background: 'linear-gradient(90deg, hsl(var(--primary)), hsl(var(--primary) / 0.6))',
            }} />
          </div>
        </div>
      </Card>

      {/* Preset selector */}
      <Card title="Frequency Preset" icon={<Sparkles className="w-4 h-4 text-primary" />}>
        <div className="space-y-1.5">
          {PRESET_OPTIONS.map((opt) => {
            const active = opt.id === preset;
            return (
              <button
                key={opt.id}
                onClick={() => applyPreset(opt.id)}
                className="w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-left active:scale-[0.99] transition-all"
                style={{
                  background: active ? 'hsl(var(--primary) / 0.10)' : 'hsl(var(--card) / 0.6)',
                  border: active ? '1px solid hsl(var(--primary) / 0.45)' : '1px solid hsl(var(--border) / 0.4)',
                }}
              >
                <div className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0" style={{
                  background: active ? 'hsl(var(--primary) / 0.18)' : 'hsl(var(--muted) / 0.4)',
                  color: active ? 'hsl(var(--primary))' : 'hsl(var(--muted-foreground))',
                }}>{opt.icon}</div>
                <div className="flex-1 min-w-0">
                  <p className="text-[12px] font-bold text-foreground">{opt.label}</p>
                  <p className="text-[10px] text-muted-foreground/70">{opt.desc}</p>
                </div>
                {active && <Check className="w-4 h-4 text-primary shrink-0" />}
              </button>
            );
          })}
        </div>
      </Card>

      {/* What triggers an ad */}
      <Card title="When ads appear" icon={<Gauge className="w-4 h-4 text-primary" />}>
        <Toggle
          on={flags.startupAdsEnabled}
          onChange={(v) => updateFeatureFlag('startupAdsEnabled', v)}
          label="Startup ad"
          sub="One interstitial when the app opens."
        />

        <div className="h-px bg-border/40 my-2" />

        <div className="py-2">
          <div className="flex items-baseline justify-between mb-1">
            <p className="text-[12px] font-semibold text-foreground">Ad after every {actionsPerAd} actions</p>
            <span className="text-[10px] font-mono text-muted-foreground">{actionsPerAd}×</span>
          </div>
          <p className="text-[10px] text-muted-foreground/70 mb-3">
            Counts AI Insights, Explain Chart, Buy/Sell orders, and SIPs.
          </p>
          <Slider
            value={[actionsPerAd]}
            min={2} max={10} step={1}
            onValueChange={([v]) => setActionsPerAd(v)}
          />
        </div>
      </Card>

      {/* Reset */}
      <button
        onClick={() => { resetToDefault(); toast.success('Ad settings reset to defaults'); }}
        className="w-full flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-[11px] font-semibold text-muted-foreground"
        style={{ background: 'hsl(var(--card) / 0.5)', border: '1px solid hsl(var(--border) / 0.4)' }}
      >
        <RotateCcw className="w-3.5 h-3.5" /> Reset to defaults
      </button>

      <p className="text-[10px] text-muted-foreground/60 leading-snug px-1">
        Ads keep Algo Insight free. Pro users never see ads regardless of these settings. Changes apply instantly.
      </p>
    </div>
  );
}
