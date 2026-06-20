import { useEffect, useMemo, useState } from 'react';
import ToolBottomSheet from '@/components/ToolBottomSheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Switch } from '@/components/ui/switch';
import {
  ArrowLeftRight, ArrowUpDown, BookOpen, ChevronLeft, ChevronRight,
  Eraser, Info, RotateCcw, Settings2, Sparkles, Target, Waves, X, Zap,
} from 'lucide-react';
import { SMC_PRESETS, getPreset } from '@/lib/smcPresets';
import type { SmcAdvanced, SmcPresetId, SmcSettings, SmcToggles } from '@/lib/smcTypes';

interface Props {
  open: boolean;
  onClose: () => void;
  settings: SmcSettings;
  onChange: (next: SmcSettings) => void;
  signalCount: number;
  hasEnoughData: boolean;
}

type ConceptKey = 'bos' | 'choch' | 'fvg' | 'sweep' | 'ob' | 'equalHL';

const CONCEPTS: Record<ConceptKey, {
  title: string; sub: string; one: string; why: string; example: string; icon: any;
}> = {
  bos: {
    title: 'Break of Structure', sub: 'BOS',
    one: 'Price pushed past a recent important high or low.',
    why: 'Often signals the current trend is continuing.',
    example: 'Price kept making higher highs, then pushed above the latest one — that push is a BOS.',
    icon: ArrowUpDown,
  },
  choch: {
    title: 'Trend Shift', sub: 'CHoCH',
    one: 'The trend may be changing direction.',
    why: 'Tells you the previous push may be over.',
    example: 'After a series of higher lows, price suddenly breaks the latest low — the trend has shifted.',
    icon: ArrowLeftRight,
  },
  fvg: {
    title: 'Imbalance Zone', sub: 'FVG',
    one: 'Price moved fast and skipped this area — it may come back.',
    why: 'Skipped areas often act as magnets for price.',
    example: 'A strong green candle leaves a gap between the previous and next candle — that gap is the FVG.',
    icon: Zap,
  },
  sweep: {
    title: 'Stop Hunt', sub: 'Liquidity Sweep',
    one: 'Price spiked to grab stop-losses, then turned back.',
    why: 'Often happens right before a real move.',
    example: 'Price wicks just above the prior high then closes back below — likely a sweep.',
    icon: Waves,
  },
  ob: {
    title: 'Big Player Zone', sub: 'Order Block',
    one: 'An area where large buyers or sellers likely acted.',
    why: 'Price often reacts when it revisits these zones.',
    example: 'The last red candle before a sharp green move — that red candle is a bullish order block.',
    icon: Target,
  },
  equalHL: {
    title: 'Matching Highs / Lows', sub: 'EQH / EQL',
    one: 'Multiple highs (or lows) sitting at almost the same price.',
    why: 'Equal levels often attract liquidity and get swept.',
    example: 'Two or three highs forming a flat ceiling — liquidity is resting just above.',
    icon: ArrowUpDown,
  },
};

function clone(s: SmcSettings): SmcSettings {
  return { ...s, toggles: { ...s.toggles }, advanced: { ...s.advanced } };
}

export default function SmcBottomSheet({ open, onClose, settings, onChange, signalCount, hasEnoughData }: Props) {
  const [tab, setTab] = useState<'presets' | 'custom' | 'learn'>(settings.mode === 'custom' ? 'custom' : 'presets');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [learnFocus, setLearnFocus] = useState<ConceptKey | null>(null);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [onbStep, setOnbStep] = useState(0);

  useEffect(() => {
    if (open && settings.onboardingSeenAt == null) {
      setShowOnboarding(true);
      setOnbStep(0);
    }
  }, [open, settings.onboardingSeenAt]);

  const applyPreset = (id: SmcPresetId) => {
    const p = getPreset(id); if (!p) return;
    onChange({ ...clone(settings), enabled: true, mode: 'preset', preset: id, toggles: { ...p.toggles }, advanced: { ...p.advanced } });
    setTimeout(onClose, 500);
  };
  const toggle = (k: keyof SmcToggles) => {
    const next = clone(settings);
    next.enabled = true;
    next.mode = 'custom';
    next.preset = null;
    next.toggles[k] = !next.toggles[k];
    onChange(next);
  };
  const updateAdv = <K extends keyof SmcAdvanced>(k: K, v: SmcAdvanced[K]) => {
    const next = clone(settings); next.advanced[k] = v; onChange(next);
  };
  const clearAll = () => {
    onChange({ ...clone(settings), enabled: false });
    onClose();
  };
  const resetToBalanced = () => applyPreset('balanced');

  const finishOnboarding = () => {
    onChange({ ...clone(settings), onboardingSeenAt: Date.now() });
    setShowOnboarding(false);
  };

  return (
    <>
      <ToolBottomSheet open={open && !showOnboarding} onClose={onClose} title="" heightPct={75}>
        <div className="px-2 -mt-1">
          {/* Header */}
          <div className="flex items-center justify-between px-2 pb-2">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-primary" />
              <span className="text-[14px] font-semibold text-foreground">Smart Money</span>
              {signalCount > 0 && settings.enabled && (
                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-primary/15 text-primary font-medium">{signalCount}</span>
              )}
            </div>
            <div className="flex items-center gap-1">
              {settings.enabled && (
                <button onClick={clearAll}
                  className="text-[11px] px-2 py-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-foreground/5 flex items-center gap-1"
                  aria-label="Clear SMC">
                  <Eraser className="w-3 h-3" /> Clear
                </button>
              )}
              <button onClick={() => setSettingsOpen(true)}
                className="w-7 h-7 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-foreground/5"
                aria-label="SMC settings">
                <Settings2 className="w-4 h-4" />
              </button>
            </div>
          </div>

          {!hasEnoughData && (
            <div className="mx-2 mb-2 p-2 rounded-md bg-foreground/5 text-[11px] text-muted-foreground">
              Not enough chart data yet — try a different timeframe.
            </div>
          )}

          <Tabs value={tab} onValueChange={(v) => setTab(v as any)} className="w-full">
            <TabsList className="w-full grid grid-cols-3 h-9">
              <TabsTrigger value="presets" className="text-[12px]">Presets</TabsTrigger>
              <TabsTrigger value="custom" className="text-[12px]">Custom</TabsTrigger>
              <TabsTrigger value="learn" className="text-[12px]">Learn</TabsTrigger>
            </TabsList>

            {/* PRESETS */}
            <TabsContent value="presets" className="mt-2 space-y-2">
              {SMC_PRESETS.map((p) => {
                const active = settings.mode === 'preset' && settings.preset === p.id && settings.enabled;
                return (
                  <button
                    key={p.id}
                    onClick={() => applyPreset(p.id)}
                    className="w-full text-left rounded-xl border p-3 transition-all active:scale-[0.99]"
                    style={{
                      background: active ? 'hsl(var(--primary) / 0.08)' : 'hsl(var(--foreground) / 0.025)',
                      borderColor: active ? 'hsl(var(--primary) / 0.45)' : 'hsl(var(--border) / 0.4)',
                    }}
                  >
                    <div className="flex items-start gap-3">
                      <div className="w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0"
                        style={{ background: active ? 'hsl(var(--primary) / 0.18)' : 'hsl(var(--foreground) / 0.05)' }}>
                        <Sparkles className="w-4 h-4" style={{ color: active ? 'hsl(var(--primary))' : 'hsl(var(--foreground) / 0.6)' }} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-[13px] font-semibold text-foreground">{p.label}</div>
                          {p.recommended && !active && (
                            <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-primary/12 text-primary font-medium">Recommended</span>
                          )}
                          {active && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-primary text-primary-foreground font-medium">Active</span>
                          )}
                        </div>
                        <div className="text-[11px] text-muted-foreground truncate">{p.subtitle}</div>
                        <div className="text-[10px] text-muted-foreground/80 mt-0.5">{p.bestFor}</div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </TabsContent>

            {/* CUSTOM */}
            <TabsContent value="custom" className="mt-2">
              <CustomSection title="Structure">
                <ToggleRow conceptKey="bos" enabled={settings.toggles.bos} onToggle={() => toggle('bos')} onInfo={() => { setLearnFocus('bos'); setTab('learn'); }} />
                <ToggleRow conceptKey="choch" enabled={settings.toggles.choch} onToggle={() => toggle('choch')} onInfo={() => { setLearnFocus('choch'); setTab('learn'); }} />
              </CustomSection>
              <CustomSection title="Liquidity">
                <ToggleRow conceptKey="sweep" enabled={settings.toggles.sweep} onToggle={() => toggle('sweep')} onInfo={() => { setLearnFocus('sweep'); setTab('learn'); }} />
                <ToggleRow conceptKey="equalHL" enabled={settings.toggles.equalHL} onToggle={() => toggle('equalHL')} onInfo={() => { setLearnFocus('equalHL'); setTab('learn'); }} />
              </CustomSection>
              <CustomSection title="Imbalances">
                <ToggleRow conceptKey="fvg" enabled={settings.toggles.fvg} onToggle={() => toggle('fvg')} onInfo={() => { setLearnFocus('fvg'); setTab('learn'); }} />
              </CustomSection>
              <CustomSection title="Institutional Zones">
                <ToggleRow
                  conceptKey="ob"
                  enabled={settings.toggles.obBull}
                  onToggle={() => toggle('obBull')}
                  overrideTitle="Big Player Zone (Bullish)"
                  onInfo={() => { setLearnFocus('ob'); setTab('learn'); }}
                />
                <ToggleRow
                  conceptKey="ob"
                  enabled={settings.toggles.obBear}
                  onToggle={() => toggle('obBear')}
                  overrideTitle="Big Player Zone (Bearish)"
                  onInfo={() => { setLearnFocus('ob'); setTab('learn'); }}
                />
              </CustomSection>
              <div className="px-2 pt-2 pb-1">
                <button onClick={resetToBalanced} className="text-[11px] text-muted-foreground hover:text-foreground inline-flex items-center gap-1">
                  <RotateCcw className="w-3 h-3" /> Reset to Balanced
                </button>
              </div>
            </TabsContent>

            {/* LEARN */}
            <TabsContent value="learn" className="mt-2 space-y-3 pb-4">
              {(['bos','choch','fvg','sweep','ob','equalHL'] as ConceptKey[]).map((k) => {
                const c = CONCEPTS[k];
                const Icon = c.icon;
                const focused = learnFocus === k;
                return (
                  <div key={k} id={`learn-${k}`}
                    className="rounded-xl border p-3"
                    style={{
                      background: focused ? 'hsl(var(--primary) / 0.06)' : 'hsl(var(--foreground) / 0.025)',
                      borderColor: focused ? 'hsl(var(--primary) / 0.4)' : 'hsl(var(--border) / 0.4)',
                    }}>
                    <div className="flex items-center gap-2 mb-1.5">
                      <div className="w-7 h-7 rounded-md bg-primary/12 flex items-center justify-center">
                        <Icon className="w-3.5 h-3.5 text-primary" />
                      </div>
                      <div className="text-[13px] font-semibold text-foreground">{c.title}</div>
                      <div className="text-[10px] text-muted-foreground">{c.sub}</div>
                    </div>
                    <p className="text-[12px] text-foreground/85 leading-snug">{c.one}</p>
                    <div className="mt-2">
                      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Why it matters</div>
                      <p className="text-[12px] text-foreground/80 leading-snug">{c.why}</p>
                    </div>
                    <div className="mt-1.5">
                      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Example</div>
                      <p className="text-[12px] text-foreground/80 leading-snug">{c.example}</p>
                    </div>
                  </div>
                );
              })}
              <p className="text-[10px] text-muted-foreground text-center pt-1">SMC signals are observational only — not financial advice.</p>
            </TabsContent>
          </Tabs>
        </div>
      </ToolBottomSheet>

      {/* Settings sheet (nested) */}
      <ToolBottomSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} title="SMC Settings" heightPct={62}>
        <div className="px-3 space-y-4 pb-4">
          <SettingsBlock title="Detection Sensitivity" help="Low shows only the biggest moves. High shows more, smaller ones.">
            <Segmented
              value={settings.advanced.bosSensitivity}
              options={[{ v: 'low', l: 'Low' }, { v: 'med', l: 'Medium' }, { v: 'high', l: 'High' }]}
              onChange={(v) => updateAdv('bosSensitivity', v as any)}
            />
          </SettingsBlock>

          <SettingsBlock title="Imbalance Minimum Size" help="Hide tiny imbalances (percent of price).">
            <div className="flex items-center gap-2">
              <input type="range" min={0.01} max={0.5} step={0.01}
                value={settings.advanced.fvgMinSizePct}
                onChange={(e) => updateAdv('fvgMinSizePct', Number(e.target.value))}
                className="flex-1" />
              <span className="text-[11px] font-mono text-muted-foreground w-12 text-right">{settings.advanced.fvgMinSizePct.toFixed(2)}%</span>
            </div>
          </SettingsBlock>

          <SettingsBlock title="Max zones on chart" help="How many imbalance/order-block zones to show.">
            <div className="flex items-center gap-2">
              <input type="range" min={4} max={20} step={1}
                value={settings.advanced.maxZones}
                onChange={(e) => updateAdv('maxZones', Number(e.target.value))}
                className="flex-1" />
              <span className="text-[11px] font-mono text-muted-foreground w-8 text-right">{settings.advanced.maxZones}</span>
            </div>
          </SettingsBlock>

          <SwitchRow label="Auto-clean old signals" help="Remove zones once price has moved past them." checked={settings.advanced.autoCleanOldSignals} onChange={(v) => updateAdv('autoCleanOldSignals', v)} />
          <SwitchRow label="Show labels on chart" help="Display short text on markers and zones." checked={settings.advanced.showLabels} onChange={(v) => updateAdv('showLabels', v)} />
          <SwitchRow label="Compact mode" help="Smaller markers, less clutter." checked={settings.advanced.compactMode} onChange={(v) => updateAdv('compactMode', v)} />

          <button
            onClick={() => { onChange({ ...clone(settings), onboardingSeenAt: null }); setSettingsOpen(false); }}
            className="text-[11px] text-primary hover:underline">
            Replay intro
          </button>
        </div>
      </ToolBottomSheet>

      {/* Onboarding (first-run) */}
      {showOnboarding && open && (
        <ToolBottomSheet open onClose={finishOnboarding} title="" heightPct={62}>
          <Onboarding step={onbStep} setStep={setOnbStep} onFinish={finishOnboarding} />
        </ToolBottomSheet>
      )}
    </>
  );
}

function CustomSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-2">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground px-2 pb-1">{title}</div>
      <div className="rounded-xl overflow-hidden border" style={{ borderColor: 'hsl(var(--border) / 0.35)' }}>
        {children}
      </div>
    </div>
  );
}

function ToggleRow({
  conceptKey, enabled, onToggle, onInfo, overrideTitle,
}: { conceptKey: ConceptKey; enabled: boolean; onToggle: () => void; onInfo: () => void; overrideTitle?: string }) {
  const c = CONCEPTS[conceptKey]; const Icon = c.icon;
  return (
    <div className="flex items-center gap-3 px-3 py-2.5 border-b last:border-b-0" style={{ borderColor: 'hsl(var(--border) / 0.3)' }}>
      <div className="w-7 h-7 rounded-md flex items-center justify-center bg-foreground/5">
        <Icon className="w-3.5 h-3.5 text-foreground/70" />
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-[12.5px] font-medium text-foreground truncate">{overrideTitle ?? c.title}</div>
        <div className="text-[10.5px] text-muted-foreground truncate">{c.one}</div>
      </div>
      <button onClick={onInfo} className="w-7 h-7 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-foreground/5" aria-label="Info">
        <Info className="w-3.5 h-3.5" />
      </button>
      <Switch checked={enabled} onCheckedChange={onToggle} />
    </div>
  );
}

function SettingsBlock({ title, help, children }: { title: string; help: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-[12px] font-medium text-foreground">{title}</div>
      <div className="text-[10.5px] text-muted-foreground mb-1.5">{help}</div>
      {children}
    </div>
  );
}

function SwitchRow({ label, help, checked, onChange }: { label: string; help: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex-1">
        <div className="text-[12px] font-medium text-foreground">{label}</div>
        <div className="text-[10.5px] text-muted-foreground">{help}</div>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

function Segmented({ value, options, onChange }: { value: string; options: { v: string; l: string }[]; onChange: (v: string) => void }) {
  return (
    <div className="inline-flex rounded-lg bg-foreground/5 p-0.5">
      {options.map((o) => (
        <button key={o.v}
          onClick={() => onChange(o.v)}
          className="px-3 py-1 text-[11px] rounded-md transition-colors"
          style={{
            background: value === o.v ? 'hsl(var(--background))' : 'transparent',
            color: value === o.v ? 'hsl(var(--foreground))' : 'hsl(var(--muted-foreground))',
            boxShadow: value === o.v ? '0 1px 2px hsl(var(--foreground) / 0.08)' : 'none',
          }}>
          {o.l}
        </button>
      ))}
    </div>
  );
}

const ONB = [
  { title: 'What is Smart Money?', body: "A way of reading the chart by spotting where big players likely acted." },
  { title: "What you'll see", body: 'Arrows mark structure changes, shaded boxes mark zones, dots mark stop-hunts.' },
  { title: "You're in control", body: 'Start with Balanced. Switch to Custom anytime.' },
];

function Onboarding({ step, setStep, onFinish }: { step: number; setStep: (n: number) => void; onFinish: () => void }) {
  const last = step === ONB.length - 1;
  return (
    <div className="px-4 pt-3 pb-6 h-full flex flex-col">
      <div className="flex-1 flex flex-col items-center justify-center text-center">
        <div className="w-14 h-14 rounded-2xl bg-primary/15 flex items-center justify-center mb-4">
          <Sparkles className="w-7 h-7 text-primary" />
        </div>
        <div className="text-[16px] font-semibold text-foreground mb-2">{ONB[step].title}</div>
        <p className="text-[13px] text-muted-foreground max-w-xs leading-relaxed">{ONB[step].body}</p>
      </div>
      <div className="flex items-center justify-center gap-1.5 mb-4">
        {ONB.map((_, i) => (
          <span key={i} className="w-1.5 h-1.5 rounded-full transition-colors"
            style={{ background: i === step ? 'hsl(var(--primary))' : 'hsl(var(--foreground) / 0.18)' }} />
        ))}
      </div>
      <div className="flex items-center justify-between gap-2">
        <button
          onClick={() => setStep(Math.max(0, step - 1))}
          disabled={step === 0}
          className="w-10 h-10 rounded-full flex items-center justify-center disabled:opacity-30 active:scale-95 transition-transform"
          style={{
            background: 'hsl(var(--foreground) / 0.06)',
            border: '1px solid hsl(var(--foreground) / 0.10)',
            backdropFilter: 'blur(16px) saturate(1.6)',
            WebkitBackdropFilter: 'blur(16px) saturate(1.6)',
            boxShadow: 'inset 0 1px 0 hsl(var(--foreground) / 0.08), 0 4px 14px hsl(var(--background) / 0.4)',
          }}>
          <ChevronLeft className="w-4 h-4" />
        </button>
        <button
          onClick={() => (last ? onFinish() : setStep(step + 1))}
          className="flex-1 mx-2 h-11 rounded-2xl text-[13px] font-semibold text-primary-foreground active:scale-[0.98] transition-transform"
          style={{
            background: 'linear-gradient(135deg, hsl(var(--primary)) 0%, hsl(205 78% 47%) 100%)',
            border: '1px solid hsl(var(--primary) / 0.5)',
            backdropFilter: 'blur(16px) saturate(1.6)',
            WebkitBackdropFilter: 'blur(16px) saturate(1.6)',
            boxShadow: '0 8px 24px hsl(var(--primary) / 0.35), inset 0 1px 0 hsl(var(--primary-foreground) / 0.25)',
          }}>
          {last ? 'Show me' : 'Next'}
        </button>
        <button
          onClick={onFinish}
          className="w-10 h-10 rounded-full flex items-center justify-center active:scale-95 transition-transform"
          style={{
            background: 'hsl(var(--foreground) / 0.06)',
            border: '1px solid hsl(var(--foreground) / 0.10)',
            backdropFilter: 'blur(16px) saturate(1.6)',
            WebkitBackdropFilter: 'blur(16px) saturate(1.6)',
            boxShadow: 'inset 0 1px 0 hsl(var(--foreground) / 0.08), 0 4px 14px hsl(var(--background) / 0.4)',
          }}>
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
