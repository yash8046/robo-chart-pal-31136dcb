import { useMemo } from 'react';
import { toast } from 'sonner';
import {
  Megaphone, Check, Zap, Gauge, Snail, RotateCcw, Sparkles, Info,
  Power, PlayCircle, RefreshCw, Navigation, ShoppingCart, MousePointerClick,
  Brain, Settings2, Shield, Bug, FlaskConical,
} from 'lucide-react';
import {
  useAdSystem,
  type PresetMode,
  type FeatureFlags,
  type AdPlacement,
  type AdType,
  type GlobalSettings,
  estimateMonetizationIntensity,
} from '@/config/adSystem';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useAllFlags } from '@/lib/featureFlags';

/**
 * Full admin ad settings panel. Every control has an inline (i) button that
 * explains exactly where in the app the setting takes effect.
 */

const PRESET_OPTIONS: { id: PresetMode; label: string; desc: string; icon: React.ReactNode }[] = [
  { id: 'easy',       label: 'Easy',       desc: 'Fewer ads · user-friendly',  icon: <Snail className="w-3.5 h-3.5" /> },
  { id: 'normal',     label: 'Normal',     desc: 'Balanced (recommended)',     icon: <Gauge className="w-3.5 h-3.5" /> },
  { id: 'aggressive', label: 'Aggressive', desc: 'More ads · higher revenue',  icon: <Zap className="w-3.5 h-3.5" /> },
];

// ─────────────────────────────────────────────────────────────────────────────
// Info content — describes EXACTLY where each control takes effect
// ─────────────────────────────────────────────────────────────────────────────

const FLAG_INFO: Record<keyof FeatureFlags, { title: string; where: string }> = {
  adsEnabled: {
    title: 'Show ads (master switch)',
    where: 'Globally turns every ad off across the entire app for every user. Pro users never see ads regardless.',
  },
  interstitialsEnabled: {
    title: 'Interstitials',
    where: 'Fullscreen ads shown between actions: app start, app resume, after a buy/sell order, after a SIP, and after every N actions.',
  },
  rewardedAdsEnabled: {
    title: 'Rewarded ads',
    where: 'Opt-in fullscreen ads users watch to earn a credit / unlock: AI Insight, Explain Chart, Strategy run, or Free Credits screen.',
  },
  startupAdsEnabled: {
    title: 'Startup ad',
    where: 'One interstitial shown ~8s after the app first opens (cold start). Skipped during auth screens.',
  },
  resumeAdsEnabled: {
    title: 'Resume ad',
    where: 'Interstitial shown when the user returns to the app from background (app-open ad on native).',
  },
  navigationAdsEnabled: {
    title: 'Navigation ad',
    where: 'Legacy: interstitial fired every N route changes. Disabled by default — replaced by the unified "ad after every N actions" counter.',
  },
  tradeAdsEnabled: {
    title: 'Trade ad',
    where: 'Interstitial after a successful Buy / Sell / SIP order in stocks and crypto trade panels.',
  },
  preActionAdsEnabled: {
    title: 'Pre-action ad',
    where: 'Interstitial shown BEFORE the user opens a heavy feature (chart explain, AI panel). Off by default.',
  },
  aiFeatureRewardAdsEnabled: {
    title: 'AI feature rewarded ads',
    where: 'Rewarded ads gating AI Insights and Explain Chart when a user is out of credits.',
  },
};

const PLACEMENT_INFO: Partial<Record<AdPlacement, { title: string; where: string; icon: React.ReactNode }>> = {
  startup: {
    title: 'Startup',
    where: 'Interstitial shown shortly after the app first launches.',
    icon: <PlayCircle className="w-3.5 h-3.5" />,
  },
  resume: {
    title: 'Resume',
    where: 'Ad shown when the app comes back to the foreground from background.',
    icon: <RefreshCw className="w-3.5 h-3.5" />,
  },
  navigation: {
    title: 'Navigation / Actions',
    where: 'Interstitial after every N qualifying actions: AI Insight, Explain Chart, Buy / Sell, SIP creation.',
    icon: <Navigation className="w-3.5 h-3.5" />,
  },
  post_trade: {
    title: 'Post-trade',
    where: 'Interstitial right after a successful Buy / Sell / SIP order completes.',
    icon: <ShoppingCart className="w-3.5 h-3.5" />,
  },
  pre_action: {
    title: 'Pre-action',
    where: 'Interstitial BEFORE opening heavy features (chart explain, AI). Off by default.',
    icon: <MousePointerClick className="w-3.5 h-3.5" />,
  },
  stock_detail_open: {
    title: 'Stock detail open',
    where: 'Probability-gated interstitial when a user opens any stock detail page.',
    icon: <Navigation className="w-3.5 h-3.5" />,
  },

  reward_ai_signal: {
    title: 'Reward · AI Signal',
    where: 'Rewarded ad users watch to unlock an AI trading signal when out of credits.',
    icon: <Brain className="w-3.5 h-3.5" />,
  },
  reward_chart_explain: {
    title: 'Reward · Explain Chart',
    where: 'Rewarded ad gating the "Explain Chart" AI feature.',
    icon: <Brain className="w-3.5 h-3.5" />,
  },
  reward_strategy: {
    title: 'Reward · Strategy',
    where: 'Rewarded ad gating strategy backtests / runs.',
    icon: <Brain className="w-3.5 h-3.5" />,
  },
  reward_credits: {
    title: 'Reward · Free credits',
    where: 'Rewarded ad on the Free Credits screen — user opts in to earn credits.',
    icon: <Brain className="w-3.5 h-3.5" />,
  },
};

const GLOBAL_INFO: Record<keyof GlobalSettings, { title: string; where: string }> = {
  globalCooldownSeconds: {
    title: 'Global cooldown',
    where: 'Minimum seconds between ANY two fullscreen ads, across every placement.',
  },
  maxAdsPerSession: {
    title: 'Max ads per session',
    where: 'Hard ceiling on fullscreen ads shown in a single app session (rewarded ads excluded).',
  },
  suppressDuringAuth: {
    title: 'Suppress during auth',
    where: 'Blocks ads on login / signup / reset-password screens to avoid breaking the auth flow.',
  },
  minGapBetweenAdsSeconds: {
    title: 'Min gap',
    where: 'Anti-spam guard: minimum time between two back-to-back ads even if both are otherwise eligible.',
  },
  blockDuringCriticalActions: {
    title: 'Block during critical actions',
    where: 'Prevents ads while a critical loading state is active (order placement, AI call, etc).',
  },
  devLogging: {
    title: 'Dev logging',
    where: 'Verbose console logs from the ad decision engine. For debugging only.',
  },
  simulationMode: {
    title: 'Simulation mode',
    where: 'Skips real AdMob calls and only simulates ad shows. Use for QA without burning impressions.',
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// Building blocks
// ─────────────────────────────────────────────────────────────────────────────

function InfoButton({ title, where }: { title: string; where: string }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          onClick={(e) => e.stopPropagation()}
          className="shrink-0 w-5 h-5 rounded-full flex items-center justify-center active:scale-95 transition-transform"
          style={{ background: 'hsl(var(--muted) / 0.5)', color: 'hsl(var(--muted-foreground))' }}
          aria-label={`What does "${title}" control?`}
        >
          <Info className="w-3 h-3" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        sideOffset={6}
        className="w-[260px] p-3 rounded-xl"
        style={{
          background: 'hsl(var(--popover))',
          border: '1px solid hsl(var(--border))',
        }}
      >
        <p className="text-[11px] font-bold text-foreground mb-1">{title}</p>
        <p className="text-[11px] text-muted-foreground leading-relaxed">{where}</p>
      </PopoverContent>
    </Popover>
  );
}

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

function Toggle({ on, onChange, label, sub, info }: {
  on: boolean; onChange: (v: boolean) => void; label: string; sub?: string;
  info?: { title: string; where: string };
}) {
  return (
    <div className="w-full flex items-center justify-between gap-2 py-2">
      <button onClick={() => onChange(!on)} className="flex-1 min-w-0 text-left">
        <p className="text-[12px] font-semibold text-foreground">{label}</p>
        {sub && <p className="text-[10px] text-muted-foreground/70 mt-0.5">{sub}</p>}
      </button>
      {info && <InfoButton {...info} />}
      <Switch
        checked={on}
        onCheckedChange={onChange}
        className="shrink-0 data-[state=unchecked]:bg-muted-foreground/40"
      />
    </div>
  );
}

function SliderRow({ label, value, min, max, step = 1, unit, onChange, info }: {
  label: string; value: number; min: number; max: number; step?: number; unit?: string;
  onChange: (v: number) => void; info?: { title: string; where: string };
}) {
  return (
    <div className="py-2">
      <div className="flex items-center justify-between mb-1 gap-2">
        <p className="text-[12px] font-semibold text-foreground flex-1">{label}</p>
        {info && <InfoButton {...info} />}
        <span className="text-[10px] font-mono text-muted-foreground">{value}{unit ?? ''}</span>
      </div>
      <Slider value={[value]} min={min} max={max} step={step} onValueChange={([v]) => onChange(v)} />
    </div>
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

// ─────────────────────────────────────────────────────────────────────────────
// Main component
// ─────────────────────────────────────────────────────────────────────────────

export default function AdModeSettings() {
  const {
    preset, global, flags, placements,
    applyPreset, updatePlacement, updateFeatureFlag, updateGlobal, resetToDefault,
  } = useAdSystem();

  const allFlags = useAllFlags();
  const masterKilled = allFlags[KILL_SWITCH_KEY]?.enabled === true;

  const intensity = useMemo(
    () => estimateMonetizationIntensity({ preset, global, flags, placements }),
    [preset, global, flags, placements],
  );

  const actionsPerAd = placements.navigation?.navigationThreshold ?? 4;

  return (
    <div className="mx-4 mb-4 space-y-3">
      {/* Master switch + live intensity */}
      <Card title="Master" icon={<Power className="w-4 h-4 text-primary" />}>
        <Toggle
          on={flags.adsEnabled && !masterKilled}
          onChange={(v) => {
            updateFeatureFlag('adsEnabled', v);
            syncMasterKillSwitch(v);
          }}
          label="Show ads"
          sub="Master switch. Pro users never see ads."
          info={FLAG_INFO.adsEnabled}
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

      {/* Feature flags — high-level on/off per ad family */}
      <Card title="Ad Types" icon={<Megaphone className="w-4 h-4 text-primary" />}>
        <Toggle on={flags.interstitialsEnabled}      onChange={(v) => updateFeatureFlag('interstitialsEnabled', v)}      label="Interstitials"        info={FLAG_INFO.interstitialsEnabled} />
        <Toggle on={flags.rewardedAdsEnabled}        onChange={(v) => updateFeatureFlag('rewardedAdsEnabled', v)}        label="Rewarded ads"         info={FLAG_INFO.rewardedAdsEnabled} />
        <Toggle on={flags.startupAdsEnabled}         onChange={(v) => updateFeatureFlag('startupAdsEnabled', v)}         label="Startup ad"           info={FLAG_INFO.startupAdsEnabled} />
        <Toggle on={flags.resumeAdsEnabled}          onChange={(v) => updateFeatureFlag('resumeAdsEnabled', v)}          label="Resume ad"            info={FLAG_INFO.resumeAdsEnabled} />
        <Toggle on={flags.navigationAdsEnabled}      onChange={(v) => updateFeatureFlag('navigationAdsEnabled', v)}      label="Navigation ad"        info={FLAG_INFO.navigationAdsEnabled} />
        <Toggle on={flags.tradeAdsEnabled}           onChange={(v) => updateFeatureFlag('tradeAdsEnabled', v)}           label="Trade ad"             info={FLAG_INFO.tradeAdsEnabled} />
        <Toggle on={flags.preActionAdsEnabled}       onChange={(v) => updateFeatureFlag('preActionAdsEnabled', v)}       label="Pre-action ad"        info={FLAG_INFO.preActionAdsEnabled} />
        <Toggle on={flags.aiFeatureRewardAdsEnabled} onChange={(v) => updateFeatureFlag('aiFeatureRewardAdsEnabled', v)} label="AI rewarded gates"    info={FLAG_INFO.aiFeatureRewardAdsEnabled} />
      </Card>

      {/* Startup / Resume ad FORMAT — explicit routing (App Open vs Interstitial) */}
      <Card title="Startup & Resume format" icon={<PlayCircle className="w-4 h-4 text-primary" />}>
        <p className="text-[10px] text-muted-foreground/70 mb-2 leading-snug">
          Chooses which ad implementation runs. The app routes each format explicitly — an
          App Open placement can never fall back to an interstitial.
        </p>
        {(['startup', 'resume'] as const).map((key) => {
          const current = (placements[key]?.enabled === false ? 'none' : placements[key]?.adType) as AdType | 'none';
          const options: { id: 'app_open' | 'interstitial' | 'none'; label: string }[] = [
            { id: 'app_open', label: 'App Open' },
            { id: 'interstitial', label: 'Interstitial' },
            { id: 'none', label: 'None' },
          ];
          return (
            <div key={key} className="py-2">
              <div className="flex items-center gap-2 mb-1.5">
                <p className="text-[12px] font-semibold text-foreground flex-1">
                  {key === 'startup' ? 'Startup ad' : 'Resume ad'}
                </p>
                <InfoButton
                  title={key === 'startup' ? 'Startup ad format' : 'Resume ad format'}
                  where={key === 'startup'
                    ? 'Format shown on cold start once the dashboard has loaded.'
                    : 'Format shown when the app returns from background to foreground.'}
                />
              </div>
              <div className="flex gap-1.5">
                {options.map((o) => {
                  const active = current === o.id || (o.id === 'none' && placements[key]?.enabled === false);
                  return (
                    <button
                      key={o.id}
                      onClick={() => {
                        if (o.id === 'none') updatePlacement(key, { enabled: false, adType: 'none' });
                        else updatePlacement(key, { enabled: true, adType: o.id });
                      }}
                      className="flex-1 rounded-lg py-2 text-[11px] font-semibold transition-colors"
                      style={{
                        background: active ? 'hsl(var(--primary) / 0.18)' : 'hsl(var(--muted) / 0.4)',
                        color: active ? 'hsl(var(--primary))' : 'hsl(var(--muted-foreground))',
                        border: active ? '1px solid hsl(var(--primary) / 0.4)' : '1px solid hsl(var(--border) / 0.4)',
                      }}
                    >
                      {o.label}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </Card>

      {/* Action-counter cadence */}
      <Card title="Action-counter cadence" icon={<Gauge className="w-4 h-4 text-primary" />}>
        <SliderRow
          label={`Ad after every ${actionsPerAd} actions`}
          value={actionsPerAd}
          min={2} max={10}
          unit="×"
          onChange={(v) => updatePlacement('navigation', { navigationThreshold: v })}
          info={{
            title: 'Action threshold',
            where: 'Counts AI Insight, Explain Chart, Buy/Sell, and SIP. After every N of these, an interstitial fires.',
          }}
        />
      </Card>

      {/* Per-placement deep controls */}
      <Card title="Per-placement controls" icon={<Settings2 className="w-4 h-4 text-primary" />}>
        <div className="space-y-2">
          {(Object.keys(PLACEMENT_INFO) as AdPlacement[]).map((key) => {
            const info = PLACEMENT_INFO[key]!;
            const p = placements[key];
            if (!p) return null;
            return (
              <div key={key} className="rounded-xl p-2.5" style={{
                background: 'hsl(var(--card) / 0.5)',
                border: '1px solid hsl(var(--border) / 0.4)',
              }}>
                <div className="flex items-center gap-2 mb-1">
                  <div className="w-6 h-6 rounded-md flex items-center justify-center shrink-0 text-primary" style={{ background: 'hsl(var(--primary) / 0.12)' }}>
                    {info.icon}
                  </div>
                  <p className="text-[12px] font-bold text-foreground flex-1">{info.title}</p>
                  <InfoButton title={info.title} where={info.where} />
                  <button onClick={() => updatePlacement(key, { enabled: !p.enabled })} aria-pressed={p.enabled} className="w-9 h-5 rounded-full transition-colors shrink-0 relative border" style={{
                    background: p.enabled ? 'hsl(var(--primary))' : 'hsl(var(--muted-foreground) / 0.35)',
                    borderColor: p.enabled ? 'hsl(var(--primary))' : 'hsl(var(--border))',
                  }}>
                    <div className="absolute top-0.5 w-4 h-4 rounded-full transition-all" style={{ left: p.enabled ? '18px' : '2px', background: '#ffffff', boxShadow: '0 1px 3px rgba(0,0,0,0.35)' }} />
                  </button>
                </div>
                {p.enabled && (
                  <div className="mt-1">
                    <SliderRow
                      label="Cooldown"
                      value={p.cooldownSeconds} min={0} max={300} unit="s"
                      onChange={(v) => updatePlacement(key, { cooldownSeconds: v })}
                      info={{ title: 'Cooldown', where: `Minimum seconds between two "${info.title}" ads.` }}
                    />
                    <SliderRow
                      label="Probability"
                      value={Math.round(p.probability * 100)} min={0} max={100} unit="%"
                      onChange={(v) => updatePlacement(key, { probability: v / 100 })}
                      info={{ title: 'Probability', where: `Chance the ad actually shows when this placement is eligible. 100% = always.` }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </Card>

      {/* Global guards */}
      <Card title="Global guards" icon={<Shield className="w-4 h-4 text-primary" />}>
        <SliderRow
          label="Global cooldown"
          value={global.globalCooldownSeconds} min={0} max={300} unit="s"
          onChange={(v) => updateGlobal({ globalCooldownSeconds: v })}
          info={GLOBAL_INFO.globalCooldownSeconds}
        />
        <SliderRow
          label="Max ads / session"
          value={global.maxAdsPerSession} min={1} max={100}
          onChange={(v) => updateGlobal({ maxAdsPerSession: v })}
          info={GLOBAL_INFO.maxAdsPerSession}
        />
        <SliderRow
          label="Min gap between ads"
          value={global.minGapBetweenAdsSeconds} min={0} max={120} unit="s"
          onChange={(v) => updateGlobal({ minGapBetweenAdsSeconds: v })}
          info={GLOBAL_INFO.minGapBetweenAdsSeconds}
        />
        <div className="h-px bg-border/40 my-1" />
        <Toggle on={global.suppressDuringAuth}         onChange={(v) => updateGlobal({ suppressDuringAuth: v })}         label="Suppress during auth"        info={GLOBAL_INFO.suppressDuringAuth} />
        <Toggle on={global.blockDuringCriticalActions} onChange={(v) => updateGlobal({ blockDuringCriticalActions: v })} label="Block during critical UI"     info={GLOBAL_INFO.blockDuringCriticalActions} />
      </Card>

      {/* Dev tools */}
      <Card title="Developer" icon={<Bug className="w-4 h-4 text-primary" />}>
        <Toggle on={global.devLogging}     onChange={(v) => updateGlobal({ devLogging: v })}     label="Verbose logging" info={GLOBAL_INFO.devLogging} />
        <Toggle on={global.simulationMode} onChange={(v) => updateGlobal({ simulationMode: v })} label="Simulation mode" info={GLOBAL_INFO.simulationMode} />
        <div className="flex items-center gap-2 mt-2 text-[10px] text-muted-foreground/70">
          <FlaskConical className="w-3 h-3" />
          <span>Test ad units always used in dev / non-production builds.</span>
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
        Tap the (i) on any setting to see exactly where in the app it takes effect. Pro users never see ads.
      </p>
    </div>
  );
}
