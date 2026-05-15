import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  Megaphone, Check, Zap, Gauge, Snail, ChevronDown, ChevronUp,
  Settings2, Play, RotateCcw, Bug, Sparkles,
} from 'lucide-react';
import {
  useAdSystem,
  type AdPlacement,
  type PresetMode,
  type FeatureFlags,
  estimateMonetizationIntensity,
} from '@/config/adSystem';
import { Slider } from '@/components/ui/slider';
import { Input } from '@/components/ui/input';
import { resetAdEngineStats, getAdEngineStats } from '@/services/adDecisionEngine';
import { useAllFlags } from '@/lib/featureFlags';

const PRESET_OPTIONS: { id: PresetMode; label: string; desc: string; icon: React.ReactNode }[] = [
  { id: 'easy',       label: 'Easy',       desc: 'Low friction · user-friendly',   icon: <Snail className="w-3.5 h-3.5" /> },
  { id: 'normal',     label: 'Normal',     desc: 'Balanced (recommended)',         icon: <Gauge className="w-3.5 h-3.5" /> },
  { id: 'aggressive', label: 'Aggressive', desc: 'High monetization',              icon: <Zap className="w-3.5 h-3.5" /> },
];

const PLACEMENT_LABELS: Record<AdPlacement, string> = {
  startup: 'Startup',
  resume: 'App Resume',
  navigation: 'Navigation',
  post_trade: 'Post-Trade',
  pre_action: 'Pre-Action',
  reward_ai_signal: 'AI Signal (Rewarded)',
  reward_chart_explain: 'Explain Chart (Rewarded)',
  reward_strategy: 'Strategy Builder (Rewarded)',
  reward_credits: 'Earn Credits (Rewarded)',
};

const FLAG_LABELS: Record<keyof FeatureFlags, string> = {
  adsEnabled: 'Master Ads',
  interstitialsEnabled: 'Interstitials',
  rewardedAdsEnabled: 'Rewarded Ads',
  startupAdsEnabled: 'Startup Ads',
  resumeAdsEnabled: 'Resume Ads',
  navigationAdsEnabled: 'Navigation Ads',
  tradeAdsEnabled: 'Trade Ads',
  preActionAdsEnabled: 'Pre-Action Ads',
  aiFeatureRewardAdsEnabled: 'AI Reward Ads',
};

const FLAG_KILL_MAP: Record<keyof FeatureFlags, string> = {
  adsEnabled: 'ads_global_kill',
  interstitialsEnabled: 'ads_interstitials_kill',
  rewardedAdsEnabled: 'ads_rewarded_kill',
  startupAdsEnabled: 'ads_startup_kill',
  resumeAdsEnabled: 'ads_resume_kill',
  navigationAdsEnabled: 'ads_navigation_kill',
  tradeAdsEnabled: 'ads_trade_kill',
  preActionAdsEnabled: 'ads_pre_action_kill',
  aiFeatureRewardAdsEnabled: 'ads_ai_reward_kill',
};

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
        <p className="text-[11px] font-semibold text-foreground">{label}</p>
        {sub && <p className="text-[9px] text-muted-foreground/60">{sub}</p>}
      </div>
      <div className="w-9 h-5 rounded-full transition-colors shrink-0 relative" style={{
        background: on ? 'hsl(var(--primary))' : 'hsl(var(--muted))',
      }}>
        <div className="absolute top-0.5 w-4 h-4 rounded-full bg-background transition-all" style={{
          left: on ? '18px' : '2px',
        }} />
      </div>
    </button>
  );
}

export default function AdModeSettings() {
  const {
    preset, global, flags, placements,
    applyPreset, updatePlacement, updateFeatureFlag, updateGlobal, resetToDefault,
  } = useAdSystem();

  const [expanded, setExpanded] = useState<AdPlacement | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const allFlags = useAllFlags();
  const remoteKills = useMemo(() => {
    const out: Record<string, boolean> = {};
    Object.values(FLAG_KILL_MAP).forEach((k) => { out[k] = allFlags[k]?.enabled === true; });
    return out;
  }, [allFlags]);

  const intensity = useMemo(
    () => estimateMonetizationIntensity({ preset, global, flags, placements }),
    [preset, global, flags, placements],
  );

  return (
    <div className="mx-4 mb-4 space-y-3">
      {/* Header / Intensity */}
      <Card title="Monetization Control Center" icon={<Megaphone className="w-4 h-4 text-primary" />}>
        <div className="rounded-xl p-3 mb-3" style={{
          background: 'hsl(var(--primary) / 0.08)',
          border: '1px solid hsl(var(--primary) / 0.25)',
        }}>
          <div className="flex items-center justify-between mb-1.5">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70">Estimated Intensity</p>
            <span className="text-[11px] font-bold text-primary">{intensity.label}</span>
          </div>
          <div className="h-1.5 rounded-full bg-muted/40 overflow-hidden">
            <div className="h-full transition-all" style={{
              width: `${intensity.score}%`,
              background: 'linear-gradient(90deg, hsl(var(--primary)), hsl(var(--primary) / 0.6))',
            }} />
          </div>
          <p className="mt-1.5 text-[9px] text-muted-foreground/60">Score: {intensity.score}/100 · Preset: {preset}</p>
        </div>

        {/* Preset selector */}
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
                  <p className="text-[11px] font-bold text-foreground">{opt.label}</p>
                  <p className="text-[9px] text-muted-foreground/60">{opt.desc}</p>
                </div>
                {active && <Check className="w-4 h-4 text-primary shrink-0" />}
              </button>
            );
          })}
        </div>
        <p className="mt-2.5 text-[9px] text-muted-foreground/50 leading-snug">
          Presets auto-fill values. You can still customize each placement below.
        </p>
      </Card>

      {/* Global Feature Flags */}
      <Card title="Global Feature Flags" icon={<Sparkles className="w-4 h-4 text-primary" />}>
        <div className="divide-y divide-border/40">
          {(Object.keys(FLAG_LABELS) as (keyof FeatureFlags)[]).map((k) => {
            const killKey = FLAG_KILL_MAP[k];
            const killed = remoteKills[killKey] === true;
            return (
              <Toggle
                key={k}
                on={flags[k] && !killed}
                onChange={async (v) => {
                  updateFeatureFlag(k, v);
                  // Push to remote kill switch so ALL devices honor this in real time
                  try {
                    const { supabase } = await import('@/integrations/supabase/client');
                    const { flagStore } = await import('@/lib/featureFlags');
                    const { data, error } = await (supabase as any)
                      .from('feature_flags')
                      .upsert({
                        key: killKey,
                        name: `${FLAG_LABELS[k]} Kill Switch`,
                        description: `When enabled, disables ${FLAG_LABELS[k].toLowerCase()} across the entire app for every user.`,
                        category: 'ads',
                        enabled: !v,
                        is_kill_switch: true,
                      }, { onConflict: 'key' })
                      .select()
                      .single();
                    if (error) throw error;
                    if (data) flagStore.upsertLocal(data);
                    toast.success(v ? `${FLAG_LABELS[k]} enabled globally` : `${FLAG_LABELS[k]} disabled globally`);
                  } catch (e: any) {
                    toast.error(`Failed to sync remotely: ${e?.message ?? 'unknown'}`);
                  }
                }}
                label={FLAG_LABELS[k]}
                sub="Synced to all users in real time"
              />
            );
          })}
        </div>
      </Card>

      {/* Per-Placement Controls */}
      <Card title="Per-Placement Controls" icon={<Settings2 className="w-4 h-4 text-primary" />}>
        <div className="space-y-1.5">
          {(Object.keys(placements) as AdPlacement[]).map((key) => {
            const cfg = placements[key];
            const open = expanded === key;
            return (
              <div key={key} className="rounded-xl overflow-hidden" style={{
                background: 'hsl(var(--card) / 0.5)',
                border: '1px solid hsl(var(--border) / 0.4)',
              }}>
                <button
                  onClick={() => setExpanded(open ? null : key)}
                  className="w-full flex items-center gap-2 px-3 py-2 text-left"
                >
                  <div className={`w-1.5 h-1.5 rounded-full ${cfg.enabled ? 'bg-emerald-400' : 'bg-muted'}`} />
                  <p className="text-[11px] font-semibold text-foreground flex-1">{PLACEMENT_LABELS[key]}</p>
                  <span className="text-[9px] text-muted-foreground/60">{cfg.adType}</span>
                  {open ? <ChevronUp className="w-3.5 h-3.5 text-muted-foreground" /> : <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />}
                </button>

                {open && (
                  <div className="px-3 pb-3 pt-1 space-y-3 border-t border-border/30">
                    <Toggle on={cfg.enabled} onChange={(v) => updatePlacement(key, { enabled: v })} label="Enabled" />

                    <div>
                      <div className="flex justify-between items-center mb-1">
                        <span className="text-[10px] text-muted-foreground">Cooldown</span>
                        <span className="text-[10px] font-mono text-foreground">{cfg.cooldownSeconds}s</span>
                      </div>
                      <Slider
                        value={[cfg.cooldownSeconds]}
                        min={0} max={300} step={5}
                        onValueChange={([v]) => updatePlacement(key, { cooldownSeconds: v })}
                      />
                    </div>

                    <div>
                      <div className="flex justify-between items-center mb-1">
                        <span className="text-[10px] text-muted-foreground">Probability</span>
                        <span className="text-[10px] font-mono text-foreground">{Math.round(cfg.probability * 100)}%</span>
                      </div>
                      <Slider
                        value={[cfg.probability * 100]}
                        min={0} max={100} step={5}
                        onValueChange={([v]) => updatePlacement(key, { probability: v / 100 })}
                      />
                    </div>

                    {key === 'navigation' && (
                      <div>
                        <div className="flex justify-between items-center mb-1">
                          <span className="text-[10px] text-muted-foreground">Every N navigations</span>
                          <span className="text-[10px] font-mono text-foreground">{cfg.navigationThreshold ?? 3}</span>
                        </div>
                        <Slider
                          value={[cfg.navigationThreshold ?? 3]}
                          min={1} max={20} step={1}
                          onValueChange={([v]) => updatePlacement(key, { navigationThreshold: v })}
                        />
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <p className="text-[9px] text-muted-foreground mb-1">Max / session</p>
                        <Input
                          type="number" inputMode="numeric"
                          value={cfg.maxPerSession ?? ''}
                          placeholder="∞"
                          onChange={(e) => updatePlacement(key, {
                            maxPerSession: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)),
                          })}
                          className="h-8 text-[11px]"
                        />
                      </div>
                      <div>
                        <p className="text-[9px] text-muted-foreground mb-1">Max / hour</p>
                        <Input
                          type="number" inputMode="numeric"
                          value={cfg.maxPerHour ?? ''}
                          placeholder="∞"
                          onChange={(e) => updatePlacement(key, {
                            maxPerHour: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)),
                          })}
                          className="h-8 text-[11px]"
                        />
                      </div>
                    </div>

                    <div>
                      <p className="text-[9px] text-muted-foreground mb-1">Delay (ms)</p>
                      <Input
                        type="number" inputMode="numeric"
                        value={cfg.delayMs ?? 0}
                        onChange={(e) => updatePlacement(key, { delayMs: Math.max(0, Number(e.target.value || 0)) })}
                        className="h-8 text-[11px]"
                      />
                    </div>

                    <div>
                      <p className="text-[9px] text-muted-foreground mb-1">Routes included (comma-separated)</p>
                      <Input
                        value={(cfg.routesIncluded ?? []).join(',')}
                        placeholder="empty = all routes"
                        onChange={(e) => updatePlacement(key, {
                          routesIncluded: e.target.value.split(',').map((s) => s.trim()).filter(Boolean),
                        })}
                        className="h-8 text-[11px]"
                      />
                    </div>

                    <div>
                      <p className="text-[9px] text-muted-foreground mb-1">Routes excluded</p>
                      <Input
                        value={(cfg.routesExcluded ?? []).join(',')}
                        placeholder="/auth,/checkout"
                        onChange={(e) => updatePlacement(key, {
                          routesExcluded: e.target.value.split(',').map((s) => s.trim()).filter(Boolean),
                        })}
                        className="h-8 text-[11px]"
                      />
                    </div>

                    <Toggle
                      on={cfg.suppressDuringAuth ?? true}
                      onChange={(v) => updatePlacement(key, { suppressDuringAuth: v })}
                      label="Suppress during auth"
                    />
                    <Toggle
                      on={cfg.requirePremiumUserFalse ?? true}
                      onChange={(v) => updatePlacement(key, { requirePremiumUserFalse: v })}
                      label="Skip for premium users"
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </Card>

      {/* Advanced */}
      <Card title="Advanced & Developer" icon={<Bug className="w-4 h-4 text-primary" />}>
        <button
          onClick={() => setShowAdvanced(!showAdvanced)}
          className="w-full flex items-center justify-between text-[11px] text-muted-foreground py-1"
        >
          <span>{showAdvanced ? 'Hide' : 'Show'} advanced settings</span>
          {showAdvanced ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>

        {showAdvanced && (
          <div className="space-y-3 mt-2">
            <div>
              <div className="flex justify-between items-center mb-1">
                <span className="text-[10px] text-muted-foreground">Global cooldown</span>
                <span className="text-[10px] font-mono text-foreground">{global.globalCooldownSeconds}s</span>
              </div>
              <Slider value={[global.globalCooldownSeconds]} min={0} max={300} step={5}
                onValueChange={([v]) => updateGlobal({ globalCooldownSeconds: v })} />
            </div>
            <div>
              <div className="flex justify-between items-center mb-1">
                <span className="text-[10px] text-muted-foreground">Min gap between ads</span>
                <span className="text-[10px] font-mono text-foreground">{global.minGapBetweenAdsSeconds}s</span>
              </div>
              <Slider value={[global.minGapBetweenAdsSeconds]} min={0} max={120} step={1}
                onValueChange={([v]) => updateGlobal({ minGapBetweenAdsSeconds: v })} />
            </div>
            <div>
              <div className="flex justify-between items-center mb-1">
                <span className="text-[10px] text-muted-foreground">Max ads / session</span>
                <span className="text-[10px] font-mono text-foreground">{global.maxAdsPerSession}</span>
              </div>
              <Slider value={[global.maxAdsPerSession]} min={1} max={100} step={1}
                onValueChange={([v]) => updateGlobal({ maxAdsPerSession: v })} />
            </div>

            <Toggle on={global.suppressDuringAuth} onChange={(v) => updateGlobal({ suppressDuringAuth: v })} label="Suppress during auth flow" />
            <Toggle on={global.blockDuringCriticalActions} onChange={(v) => updateGlobal({ blockDuringCriticalActions: v })} label="Block during critical actions" />
            <Toggle on={global.devLogging} onChange={(v) => updateGlobal({ devLogging: v })} label="Developer logging" sub="[Ads] logs in console" />
            <Toggle on={global.simulationMode} onChange={(v) => updateGlobal({ simulationMode: v })} label="Simulation mode" sub="Skip real AdMob calls (QA only)" />

            <div className="flex gap-2 pt-1">
              <button
                onClick={() => { console.table(getAdEngineStats().perPlacement); console.log('[Ads] stats', getAdEngineStats()); }}
                className="flex-1 flex items-center justify-center gap-1.5 rounded-lg py-2 text-[10px] font-semibold text-foreground"
                style={{ background: 'hsl(var(--card) / 0.6)', border: '1px solid hsl(var(--border) / 0.4)' }}
              >
                <Play className="w-3 h-3" /> Print stats
              </button>
              <button
                onClick={() => { resetAdEngineStats(); }}
                className="flex-1 flex items-center justify-center gap-1.5 rounded-lg py-2 text-[10px] font-semibold text-foreground"
                style={{ background: 'hsl(var(--card) / 0.6)', border: '1px solid hsl(var(--border) / 0.4)' }}
              >
                <RotateCcw className="w-3 h-3" /> Reset counters
              </button>
            </div>

            <button
              onClick={resetToDefault}
              className="w-full flex items-center justify-center gap-1.5 rounded-lg py-2 text-[10px] font-semibold text-destructive"
              style={{ background: 'hsl(var(--destructive) / 0.08)', border: '1px solid hsl(var(--destructive) / 0.3)' }}
            >
              <RotateCcw className="w-3 h-3" /> Reset all to defaults
            </button>
          </div>
        )}
      </Card>

      <p className="text-[9px] text-muted-foreground/50 leading-snug px-1">
        Ads keep Algo Insight free. Pro users never see ads regardless of these settings. Changes apply instantly.
      </p>
    </div>
  );
}
