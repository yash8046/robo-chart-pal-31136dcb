// Full Smart Money Concepts settings sheet.
// Tiered progressive disclosure: Basic → Advanced → Expert.
// All values flow through onChange and persist via smcStorage in the parent.

import { useMemo, useRef, useState } from 'react';
import ToolBottomSheet from '@/components/ToolBottomSheet';
import { Switch } from '@/components/ui/switch';
import {
  ChevronDown, Info, RotateCcw, Save, Trash2, Copy, Download, Upload,
  Sparkles, Lock, ShieldAlert, Activity, Eye, Filter, Battery, GraduationCap, Bell, Star,
  Layers, Waves, Square, Box,
} from 'lucide-react';
import { SMC_PRESETS, getPreset } from '@/lib/smcPresets';
import {
  loadProfiles, createProfile, updateProfile, deleteProfile, duplicateProfile,
  exportProfile, importProfile, applyProfileToSettings, MAX_PROFILES,
} from '@/lib/smcStorage';
import type {
  SmcAdvanced, SmcDirectionFilter, SmcPresetId, SmcProfile, SmcSettings, SmcSize, SmcToggles,
} from '@/lib/smcTypes';

interface Props {
  open: boolean;
  onClose: () => void;
  settings: SmcSettings;
  onChange: (next: SmcSettings) => void;
}

const EXPLAIN: Record<string, string> = {
  bos: 'When price breaks past a recent swing point, marking a structural shift.',
  bosSensitivity: 'Low = only big breaks. High = catches smaller ones too.',
  bosConfirmation: 'Wick = price tip pierces the level. Close = candle finishes beyond it. Both = strictest.',
  choch: 'The first break against the current trend — may signal a character change.',
  sweep: 'A wick that grabs liquidity beyond a recent high or low, then reverses.',
  sweepSensitivity: 'Higher = detects smaller stop-runs. Lower = only obvious sweeps.',
  equal: 'Multiple touches at nearly the same price — often a liquidity pool.',
  fvg: 'A three-candle imbalance where price moved so fast it left a gap.',
  fvgMin: 'Filters out tiny gaps that may be noise.',
  ob: 'The last opposite-color candle before a strong break — institutional footprint.',
  minConfidence: 'Each signal gets a 0–100 score. Hide anything below this number.',
  mtf: 'Cross-check with the next higher timeframe before showing a signal.',
  htf: 'Only show signals that agree with the bigger picture trend.',
  battery: 'Calculations run once per closed candle instead of every tick.',
  perf: 'Auto adapts to device. Quality shows everything. Battery reduces work.',
};

function clone(s: SmcSettings): SmcSettings {
  return { ...s, toggles: { ...s.toggles }, advanced: { ...s.advanced, colors: { ...(s.advanced.colors || {}) }, alerts: s.advanced.alerts ? { ...s.advanced.alerts } : undefined } };
}

export default function SmcSettingsSheet({ open, onClose, settings, onChange }: Props) {
  const [openSection, setOpenSection] = useState<string | null>('presets');
  const [profiles, setProfiles] = useState<SmcProfile[]>(() => loadProfiles());
  const [profileNameDraft, setProfileNameDraft] = useState('');
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveModalName, setSaveModalName] = useState('');
  const [saveModalError, setSaveModalError] = useState<string | null>(null);
  const importRef = useRef<HTMLInputElement>(null);

  const refreshProfiles = () => setProfiles(loadProfiles());

  const advanced = settings.advanced;
  const customized = settings.mode === 'custom';

  const update = (patch: Partial<SmcSettings>) => onChange({ ...clone(settings), ...patch, mode: patch.mode ?? 'custom', preset: patch.preset !== undefined ? patch.preset : (patch.mode === 'preset' ? settings.preset : null) });
  const updateAdv = (patch: Partial<SmcAdvanced>) => {
    const next = clone(settings);
    next.advanced = { ...next.advanced, ...patch };
    next.mode = 'custom'; next.preset = null;
    onChange(next);
  };
  const updateToggle = (k: keyof SmcToggles, v: boolean) => {
    const next = clone(settings);
    next.enabled = true;
    next.toggles[k] = v;
    next.mode = 'custom'; next.preset = null;
    onChange(next);
  };
  /** Atomic combined update — prevents the "second onChange overwrites first"
   *  race that happens when updateAdv() and updateToggle() are called
   *  back-to-back in the same event handler. */
  const updateBoth = (advPatch: Partial<SmcAdvanced>, togPatch: Partial<SmcToggles>, opts?: { enable?: boolean }) => {
    const next = clone(settings);
    next.enabled = opts?.enable ?? next.enabled;
    next.advanced = { ...next.advanced, ...advPatch };
    next.toggles = { ...next.toggles, ...togPatch };
    next.mode = 'custom'; next.preset = null;
    onChange(next);
  };

  const applyPreset = (id: SmcPresetId) => {
    const p = getPreset(id); if (!p) return;
    onChange({ ...clone(settings), enabled: true, mode: 'preset', preset: id, toggles: { ...p.toggles }, advanced: { ...settings.advanced, ...p.advanced }, activeProfileId: null });
  };

  const resetToBalanced = () => applyPreset('balanced');

  const defaultProfileName = () =>
    `My ${getPreset(settings.preset)?.label ?? 'SMC'} ${profiles.length + 1}`;

  const openSaveModal = () => {
    setSaveModalName(profileNameDraft || defaultProfileName());
    setSaveModalError(null);
    setSaveModalOpen(true);
  };

  const confirmSaveProfile = () => {
    const name = saveModalName.trim() || defaultProfileName();
    const p = createProfile(name, settings);
    if (p) {
      setProfileNameDraft('');
      setSaveModalOpen(false);
      setSaveModalName('');
      refreshProfiles();
      onChange({ ...clone(settings), activeProfileId: p.id });
    } else {
      setSaveModalError(`You can save up to ${MAX_PROFILES} profiles. Delete one to add another.`);
    }
  };

  const onSaveProfile = openSaveModal;

  const onApplyProfile = (p: SmcProfile) => {
    onChange(applyProfileToSettings(settings, p));
    updateProfile(p.id, { updatedAt: Date.now() });
    refreshProfiles();
  };

  const onExport = async (p: SmcProfile) => {
    const json = exportProfile(p);
    const filename = `algo-insight-smc-profile-${p.name.replace(/\s+/g, '-').toLowerCase()}.json`;
    try {
      const { Capacitor } = await import('@capacitor/core');
      if (Capacitor.isNativePlatform()) {
        const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
        // Best-effort permission ask (Android ≤9, harmless elsewhere)
        try {
          const perms = await Filesystem.checkPermissions();
          if (perms.publicStorage !== 'granted') await Filesystem.requestPermissions();
        } catch { /* no-op */ }
        // 1) Try public Documents directory first.
        try {
          const res = await Filesystem.writeFile({ path: filename, data: json, directory: Directory.Documents, encoding: Encoding.UTF8, recursive: true });
          alert(`Saved to Documents/${filename}`);
          // Best-effort: open the Share sheet so the user can move/forward the file.
          try {
            const { Share } = await import('@capacitor/share');
            await Share.share({ title: 'SMC profile', url: res.uri });
          } catch { /* share plugin optional */ }
          return;
        } catch { /* fall through */ }
        // 2) Fallback to ExternalStorage/Download (some OEMs)
        try {
          const res = await Filesystem.writeFile({ path: `Download/${filename}`, data: json, directory: Directory.ExternalStorage, encoding: Encoding.UTF8, recursive: true });
          alert(`Saved to Download/${filename}`);
          try {
            const { Share } = await import('@capacitor/share');
            await Share.share({ title: 'SMC profile', url: res.uri });
          } catch { /* share plugin optional */ }
          return;
        } catch { /* fall through */ }
        // 3) Final fallback: app Data dir + Share sheet.
        const cached = await Filesystem.writeFile({ path: `exports/${filename}`, data: json, directory: Directory.Data, encoding: Encoding.UTF8, recursive: true });
        try {
          const { Share } = await import('@capacitor/share');
          await Share.share({ title: 'SMC profile', url: cached.uri });
        } catch {
          alert('Saved inside app storage. Install the Share plugin to export externally.');
        }
        return;
      }
    } catch { /* not capacitor — fall through to web download */ }

    // Web fallback: classic Blob download.
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    a.click(); URL.revokeObjectURL(url);
  };

  const onImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; if (!f) return;
    const text = await f.text();
    const imported = importProfile(text);
    if (imported) { refreshProfiles(); alert(`Imported "${imported.name}".`); }
    else alert('Invalid profile file.');
    e.target.value = '';
  };

  const a = advanced; // shorthand

  return (
    <ToolBottomSheet open={open} onClose={onClose} title="" heightPct={88}>
      <div className="flex flex-col h-full">
        {/* Sticky header */}
        <div className="sticky top-0 z-10 px-3 py-2 backdrop-blur-md" style={{ background: 'hsl(var(--background) / 0.85)', borderBottom: '1px solid hsl(var(--border) / 0.3)' }}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-4 h-4 text-primary flex-shrink-0" />
              <div className="min-w-0">
                <div className="text-[14px] font-semibold text-foreground leading-tight">Smart Money Concepts</div>
                <div className="text-[10px] text-muted-foreground leading-tight">
                  Preset: <span className="font-medium text-foreground/80">{getPreset(settings.preset)?.label ?? 'Custom'}</span>
                  {customized && <span className="ml-2 text-amber-500">• Customized</span>}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-muted-foreground">SMC</span>
              <Switch checked={settings.enabled} onCheckedChange={(v) => onChange({ ...clone(settings), enabled: v })} />
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-2 pb-24 pt-2 space-y-2">
          {/* PRESETS */}
          <Section id="presets" icon={<Star className="w-4 h-4" />} title="Presets" subtitle="Quick configurations" openSection={openSection} setOpenSection={setOpenSection}>
            <div className="flex gap-2 overflow-x-auto pb-2 -mx-1 px-1 snap-x">
              {SMC_PRESETS.map(p => {
                const active = settings.mode === 'preset' && settings.preset === p.id;
                return (
                  <button key={p.id} onClick={() => applyPreset(p.id)}
                    className="flex-shrink-0 snap-start text-left rounded-lg border px-3 py-2 transition-all active:scale-[0.97]"
                    style={{
                      minWidth: 130,
                      background: active ? 'hsl(var(--primary) / 0.12)' : 'hsl(var(--foreground) / 0.04)',
                      borderColor: active ? 'hsl(var(--primary) / 0.5)' : 'hsl(var(--border) / 0.4)',
                    }}>
                    <div className="flex items-center gap-1.5">
                      <div className="text-[12px] font-semibold text-foreground">{p.label}</div>
                      {p.recommended && <span className="text-[8.5px] px-1 py-0.5 rounded bg-primary/15 text-primary font-medium">REC</span>}
                    </div>
                    <div className="text-[10px] text-muted-foreground mt-0.5 truncate">{p.experienceLevel}</div>
                  </button>
                );
              })}
            </div>
            {settings.preset && (() => {
              const p = getPreset(settings.preset)!;
              return (
                <div className="mt-1 rounded-lg p-2.5 text-[11.5px] leading-snug" style={{ background: 'hsl(var(--foreground) / 0.04)' }}>
                  <div className="text-foreground/90 mb-1">{p.description}</div>
                  <div className="text-muted-foreground"><span className="font-medium text-foreground/70">Best on:</span> {p.recommendedTimeframes.join(', ')}</div>
                  <div className="text-muted-foreground"><span className="font-medium text-foreground/70">Includes:</span> {p.signalsIncluded.join(' · ')}</div>
                </div>
              );
            })()}
          </Section>

          {/* STRUCTURE */}
          <Section id="structure" icon={<Layers className="w-4 h-4" />} title="Structure" subtitle="BOS and Change of Character" openSection={openSection} setOpenSection={setOpenSection}>
            <SubGroup label="Break of Structure (BOS)" help={EXPLAIN.bos}>
              <SwitchRow label="Enable BOS" checked={settings.toggles.bos} onChange={v => updateToggle('bos', v)} />
              {settings.toggles.bos && (
                <>
                  <Segmented label="Sensitivity" help={EXPLAIN.bosSensitivity}
                    value={a.bosSensitivity}
                    options={[{ v: 'low', l: 'Low' }, { v: 'med', l: 'Med' }, { v: 'high', l: 'High' }]}
                    onChange={v => updateAdv({ bosSensitivity: v as any })} />
                  {a.showAdvanced && (
                    <>
                      <Segmented label="Confirmation" help={EXPLAIN.bosConfirmation}
                        value={a.bosConfirmation ?? 'close'}
                        options={[{ v: 'wick', l: 'Wick' }, { v: 'close', l: 'Close' }, { v: 'both', l: 'Both' }]}
                        onChange={v => updateAdv({ bosConfirmation: v as any })} />
                      <SwitchRow label="Show labels" checked={a.bosShowLabels ?? true} onChange={v => updateAdv({ bosShowLabels: v })} />
                      <Segmented label="Label size" value={a.bosLabelSize ?? 'M'}
                        options={[{ v: 'S', l: 'S' }, { v: 'M', l: 'M' }, { v: 'L', l: 'L' }]}
                        onChange={v => updateAdv({ bosLabelSize: v as SmcSize })} />
                      <Stepper label="Max BOS shown" min={5} max={30} value={a.bosMax ?? 10} onChange={v => updateAdv({ bosMax: v })} />
                    </>
                  )}
                </>
              )}
            </SubGroup>

            <SubGroup label="Change of Character (CHoCH)" help={EXPLAIN.choch}>
              <SwitchRow label="Enable CHoCH" checked={settings.toggles.choch} onChange={v => updateToggle('choch', v)} />
              {settings.toggles.choch && a.showAdvanced && (
                <>
                  <Segmented label="Sensitivity"
                    value={a.chochSensitivity ?? 'med'}
                    options={[{ v: 'low', l: 'Low' }, { v: 'med', l: 'Med' }, { v: 'high', l: 'High' }]}
                    onChange={v => updateAdv({ chochSensitivity: v as any })} />
                  <Segmented label="Confirmation"
                    value={a.chochConfirmation ?? 'close'}
                    options={[{ v: 'wick', l: 'Wick' }, { v: 'close', l: 'Close' }, { v: 'both', l: 'Both' }]}
                    onChange={v => updateAdv({ chochConfirmation: v as any })} />
                  <SwitchRow label="Show labels" checked={a.chochShowLabels ?? true} onChange={v => updateAdv({ chochShowLabels: v })} />
                  <Stepper label="Max CHoCH shown" min={4} max={20} value={a.chochMax ?? 8} onChange={v => updateAdv({ chochMax: v })} />
                </>
              )}
            </SubGroup>
          </Section>

          {/* LIQUIDITY */}
          <Section id="liquidity" icon={<Waves className="w-4 h-4" />} title="Liquidity" subtitle="Sweeps + equal highs/lows" openSection={openSection} setOpenSection={setOpenSection}>
            <SubGroup label="Liquidity Sweeps" help={EXPLAIN.sweep}>
              <SwitchRow label="Enable Sweeps" checked={settings.toggles.sweep} onChange={v => updateToggle('sweep', v)} />
              {settings.toggles.sweep && a.showAdvanced && (
                <>
                  <Segmented label="Sensitivity" help={EXPLAIN.sweepSensitivity}
                    value={a.sweepSensitivity ?? 'med'}
                    options={[{ v: 'low', l: 'Low' }, { v: 'med', l: 'Med' }, { v: 'high', l: 'High' }]}
                    onChange={v => updateAdv({ sweepSensitivity: v as any })} />
                  <Slider label="Min sweep size" suffix="%" min={0} max={0.5} step={0.01}
                    value={a.sweepMinSizePct ?? 0.05} onChange={v => updateAdv({ sweepMinSizePct: v })} />
                  <SwitchRow label="Rejection confirmation" checked={a.sweepRejection ?? true} onChange={v => updateAdv({ sweepRejection: v })} />
                  <SwitchRow label="Volume confirmation" checked={a.sweepVolume ?? false} onChange={v => updateAdv({ sweepVolume: v })} />
                  <SwitchRow label="Multi-candle confirmation" checked={a.sweepMultiCandle ?? false} onChange={v => updateAdv({ sweepMultiCandle: v })} />
                  <SwitchRow label="Show bullish sweeps" checked={a.sweepShowBull ?? true} onChange={v => updateAdv({ sweepShowBull: v })} />
                  <SwitchRow label="Show bearish sweeps" checked={a.sweepShowBear ?? true} onChange={v => updateAdv({ sweepShowBear: v })} />
                  <Stepper label="Max sweeps shown" min={5} max={25} value={a.sweepMax ?? 10} onChange={v => updateAdv({ sweepMax: v })} />
                </>
              )}
            </SubGroup>

            <SubGroup label="Equal Highs / Lows" help={EXPLAIN.equal}>
              <SwitchRow label="Enable equal highs (EQH)" checked={a.eqhEnabled ?? false} onChange={v => updateBoth({ eqhEnabled: v }, { equalHL: v || (a.eqlEnabled ?? false) }, { enable: true })} />
              {(a.eqhEnabled ?? false) && a.showAdvanced && (
                <>
                  <Slider label="EQH min distance" suffix="%" min={0.01} max={0.2} step={0.01}
                    value={a.eqhMinDistPct ?? 0.05} onChange={v => updateAdv({ eqhMinDistPct: v })} />
                  <Segmented label="EQH strength"
                    value={a.eqhStrength ?? 'med'}
                    options={[{ v: 'low', l: 'Low' }, { v: 'med', l: 'Med' }, { v: 'high', l: 'High' }]}
                    onChange={v => updateAdv({ eqhStrength: v as any })} />
                </>
              )}
              <SwitchRow label="Enable equal lows (EQL)" checked={a.eqlEnabled ?? false} onChange={v => updateBoth({ eqlEnabled: v }, { equalHL: v || (a.eqhEnabled ?? false) }, { enable: true })} />
              {(a.eqlEnabled ?? false) && a.showAdvanced && (
                <>
                  <Slider label="EQL min distance" suffix="%" min={0.01} max={0.2} step={0.01}
                    value={a.eqlMinDistPct ?? 0.05} onChange={v => updateAdv({ eqlMinDistPct: v })} />
                  <Segmented label="EQL strength"
                    value={a.eqlStrength ?? 'med'}
                    options={[{ v: 'low', l: 'Low' }, { v: 'med', l: 'Med' }, { v: 'high', l: 'High' }]}
                    onChange={v => updateAdv({ eqlStrength: v as any })} />
                </>
              )}
            </SubGroup>
          </Section>

          {/* FVG */}
          <Section id="fvg" icon={<Square className="w-4 h-4" />} title="Fair Value Gaps" subtitle="3-candle imbalance zones" openSection={openSection} setOpenSection={setOpenSection}>
            <SwitchRow label="Enable FVG" help={EXPLAIN.fvg} checked={settings.toggles.fvg} onChange={v => updateToggle('fvg', v)} />
            {settings.toggles.fvg && (
              <>
                <Slider label="Min gap size" help={EXPLAIN.fvgMin} suffix="%" min={0.01} max={1.0} step={0.01}
                  value={a.fvgMinSizePct} onChange={v => updateAdv({ fvgMinSizePct: v })} />
                {a.showAdvanced && (
                  <>
                    <Segmented label="Sensitivity"
                      value={a.fvgSensitivity ?? 'med'}
                      options={[{ v: 'low', l: 'Low' }, { v: 'med', l: 'Med' }, { v: 'high', l: 'High' }]}
                      onChange={v => updateAdv({ fvgSensitivity: v as any })} />
                    <SwitchRow label="Gap fill tracking" checked={a.fvgFillTracking ?? true} onChange={v => updateAdv({ fvgFillTracking: v })} />
                    <SwitchRow label="Auto-hide filled FVG" checked={a.fvgAutoHideFilled ?? true} onChange={v => updateAdv({ fvgAutoHideFilled: v })} />
                    <SwitchRow label="Show bullish FVG" checked={a.fvgShowBull ?? true} onChange={v => updateAdv({ fvgShowBull: v })} />
                    <SwitchRow label="Show bearish FVG" checked={a.fvgShowBear ?? true} onChange={v => updateAdv({ fvgShowBear: v })} />
                    <Stepper label="Max FVG shown" min={3} max={20} value={a.fvgMax ?? 6} onChange={v => updateAdv({ fvgMax: v })} />
                  </>
                )}
              </>
            )}
          </Section>

          {/* ORDER BLOCKS */}
          <Section id="ob" icon={<Box className="w-4 h-4" />} title="Order Blocks" subtitle="Institutional footprint zones" openSection={openSection} setOpenSection={setOpenSection}>
            <SwitchRow label="Enable Order Blocks" help={EXPLAIN.ob}
              checked={(a.obEnabled ?? false) || settings.toggles.obBull || settings.toggles.obBear}
              onChange={v => { updateAdv({ obEnabled: v }); updateToggle('obBull', v && (a.obShowBull ?? true)); updateToggle('obBear', v && (a.obShowBear ?? true)); }} />
            {((a.obEnabled ?? false) || settings.toggles.obBull || settings.toggles.obBear) && (
              <>
                <SwitchRow label="Bullish Order Blocks" checked={settings.toggles.obBull} onChange={v => { updateAdv({ obShowBull: v }); updateToggle('obBull', v); }} />
                <SwitchRow label="Bearish Order Blocks" checked={settings.toggles.obBear} onChange={v => { updateAdv({ obShowBear: v }); updateToggle('obBear', v); }} />
                {a.showAdvanced && (
                  <>
                    <Segmented label="Minimum strength"
                      value={a.obMinStrength ?? 'med'}
                      options={[{ v: 'low', l: 'Low' }, { v: 'med', l: 'Med' }, { v: 'high', l: 'High' }]}
                      onChange={v => updateAdv({ obMinStrength: v as any })} />
                    <SwitchRow label="Volume confirmation" checked={a.obVolume ?? false} onChange={v => updateAdv({ obVolume: v })} />
                    <SwitchRow label="Retest confirmation" checked={a.obRetest ?? false} onChange={v => updateAdv({ obRetest: v })} />
                    <SwitchRow label="Auto-remove broken blocks" checked={a.obAutoRemoveBroken ?? true} onChange={v => updateAdv({ obAutoRemoveBroken: v })} />
                    <Stepper label="Max blocks shown" min={3} max={15} value={a.obMax ?? 6} onChange={v => updateAdv({ obMax: v })} />
                  </>
                )}
              </>
            )}
          </Section>

          {/* VISUALS */}
          <Section id="visuals" icon={<Eye className="w-4 h-4" />} title="Visuals" subtitle="Labels, colors, opacity" openSection={openSection} setOpenSection={setOpenSection}>
            <SwitchRow label="Show labels" checked={a.visualShowLabels ?? true} onChange={v => updateAdv({ visualShowLabels: v, showLabels: v })} />
            <Segmented label="Label size" value={a.visualLabelSize ?? 'M'}
              options={[{ v: 'S', l: 'S' }, { v: 'M', l: 'M' }, { v: 'L', l: 'L' }]}
              onChange={v => updateAdv({ visualLabelSize: v as SmcSize })} />
            <Slider label="Label opacity" suffix="%" min={30} max={100} step={5}
              value={a.visualLabelOpacity ?? 90} onChange={v => updateAdv({ visualLabelOpacity: v })} />
            <SwitchRow label="Compact labels" checked={a.visualCompactLabels ?? false} onChange={v => updateAdv({ visualCompactLabels: v, compactMode: v })} />
            <SwitchRow label="Show tooltips on tap" checked={a.visualShowTooltips ?? true} onChange={v => updateAdv({ visualShowTooltips: v })} />

            {a.expertUnlocked && (
              <>
                <Segmented label="Overlay transparency"
                  value={a.overlayTransparency ?? 'medium'}
                  options={[{ v: 'low', l: 'Low' }, { v: 'medium', l: 'Med' }, { v: 'high', l: 'High' }]}
                  onChange={v => updateAdv({ overlayTransparency: v as any })} />
                <Segmented label="Zone width"
                  value={a.zoneWidth ?? 'medium'}
                  options={[{ v: 'narrow', l: 'Narrow' }, { v: 'medium', l: 'Med' }, { v: 'wide', l: 'Wide' }]}
                  onChange={v => updateAdv({ zoneWidth: v as any })} />
                <ColorGrid advanced={a} onChange={(key, hex) => updateAdv({ colors: { ...(a.colors || {}), [key]: hex } })} />
              </>
            )}
          </Section>

          {/* FILTERS */}
          <Section id="filters" icon={<Filter className="w-4 h-4" />} title="Filters" subtitle="Confidence + MTF" openSection={openSection} setOpenSection={setOpenSection}>
            <Slider label="Min confidence" help={EXPLAIN.minConfidence} suffix=""
              min={0} max={100} step={5}
              value={a.minConfidence ?? 40} onChange={v => updateAdv({ minConfidence: v })}
              disabled={a.onlyHighProb} />
            <SwitchRow label="Ignore weak signals" checked={a.ignoreWeak ?? true} onChange={v => updateAdv({ ignoreWeak: v })} />
            <SwitchRow label="Only high-probability signals" checked={a.onlyHighProb ?? false}
              onChange={v => updateAdv({ onlyHighProb: v, minConfidence: v ? 70 : (a.minConfidence ?? 40) })} />
            {a.showAdvanced && (
              <>
                <div className="rounded-md px-2 py-2" style={{ background: 'hsl(var(--foreground) / 0.03)' }}>
                  <div className="flex items-center justify-between">
                    <div className="text-[11.5px] text-foreground/70">MTF confirmation</div>
                    <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 font-medium">Coming soon</span>
                  </div>
                  <div className="text-[10px] text-muted-foreground mt-0.5">Higher-timeframe candles are not yet piped through to the detector.</div>
                </div>
                <div className="rounded-md px-2 py-2" style={{ background: 'hsl(var(--foreground) / 0.03)' }}>
                  <div className="flex items-center justify-between">
                    <div className="text-[11.5px] text-foreground/70">Higher-timeframe bias filter</div>
                    <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 font-medium">Coming soon</span>
                  </div>
                </div>
              </>
            )}
          </Section>

          {/* PERFORMANCE */}
          <Section id="perf" icon={<Battery className="w-4 h-4" />} title="Performance" subtitle="Mobile-friendly tuning" openSection={openSection} setOpenSection={setOpenSection}>
            <Segmented label="Performance mode" help={EXPLAIN.perf}
              value={a.perfMode ?? 'auto'}
              options={[{ v: 'auto', l: 'Auto' }, { v: 'quality', l: 'Quality' }, { v: 'battery', l: 'Battery' }]}
              onChange={v => updateAdv({ perfMode: v as any })} />
            <Slider label="Max signals on chart" min={10} max={80} step={5}
              value={a.maxSignals ?? 40} onChange={v => updateAdv({ maxSignals: v })} />
            <SwitchRow label="Auto-clean old signals" checked={a.autoCleanOld ?? true} onChange={v => updateAdv({ autoCleanOld: v, autoCleanOldSignals: v })} />
            {a.expertUnlocked && (
              <>
                <SwitchRow label="Reduce overlay density" checked={a.reduceDensity ?? false} onChange={v => updateAdv({ reduceDensity: v })} />
                <SwitchRow label="Simplified rendering" checked={a.simplifiedRendering ?? false} onChange={v => updateAdv({ simplifiedRendering: v })} />
              </>
            )}
            <SwitchRow label="Battery saver mode" help={EXPLAIN.battery} checked={a.batterySaver ?? false} onChange={v => updateAdv({ batterySaver: v })} />
          </Section>

          {/* LEARNING */}
          <Section id="learn" icon={<GraduationCap className="w-4 h-4" />} title="Learning" subtitle="Helpful explanations" openSection={openSection} setOpenSection={setOpenSection}>
            <SwitchRow label="Beginner explanations" checked={a.learnBeginnerExplanations ?? false} onChange={v => updateAdv({ learnBeginnerExplanations: v })} />
            <SwitchRow label="Educational tooltips" checked={a.learnTooltips ?? true} onChange={v => updateAdv({ learnTooltips: v })} />
            <SwitchRow label="Show why signal was generated" checked={a.learnWhySignal ?? true} onChange={v => updateAdv({ learnWhySignal: v })} />
            <SwitchRow label="Auto learning cards (first appearance)" checked={a.learnAutoCards ?? false} onChange={v => updateAdv({ learnAutoCards: v })} />
          </Section>

          {/* ALERTS */}
          <Section id="alerts" icon={<Bell className="w-4 h-4" />} title="Alerts" subtitle="Observational notifications only" openSection={openSection} setOpenSection={setOpenSection}>
            {(['bos','choch','sweep','fvg','ob'] as const).map(k => {
              const al = a.alerts?.[k] ?? { enabled: false, direction: 'both' as SmcDirectionFilter };
              const labels: Record<string, string> = { bos: 'BOS', choch: 'CHoCH', sweep: 'Liquidity Sweep', fvg: 'Fair Value Gap', ob: 'Order Block' };
              return (
                <div key={k} className="rounded-md px-2 py-1.5" style={{ background: 'hsl(var(--foreground) / 0.03)' }}>
                  <SwitchRow label={labels[k]} checked={al.enabled}
                    onChange={v => updateAdv({ alerts: { ...(a.alerts!), [k]: { ...al, enabled: v } } })} />
                  {al.enabled && (
                    <Segmented label="Direction"
                      value={al.direction}
                      options={[{ v: 'bull', l: 'Bull' }, { v: 'bear', l: 'Bear' }, { v: 'both', l: 'Both' }]}
                      onChange={v => updateAdv({ alerts: { ...(a.alerts!), [k]: { ...al, direction: v as SmcDirectionFilter } } })} />
                  )}
                </div>
              );
            })}
            <Segmented label="Delivery method"
              value={a.alerts?.method ?? 'inapp'}
              options={[{ v: 'inapp', l: 'In-app' }, { v: 'push', l: 'Push' }, { v: 'both', l: 'Both' }]}
              onChange={v => updateAdv({ alerts: { ...(a.alerts!), method: v as any } })} />
            <div className="text-[10px] text-muted-foreground px-1 leading-snug">
              Alerts dedupe by signal id with a {a.alerts?.cooldownSec ?? 30}s cooldown.
              Copy is observational only — never financial advice.
            </div>
          </Section>

          {/* PROFILES */}
          <Section id="profiles" icon={<Save className="w-4 h-4" />} title="Saved Profiles" subtitle={`${profiles.length} / ${MAX_PROFILES} saved`} openSection={openSection} setOpenSection={setOpenSection}>
            <div className="flex gap-2">
              <input
                value={profileNameDraft}
                onChange={e => setProfileNameDraft(e.target.value)}
                placeholder="Profile name"
                className="flex-1 px-2 py-1.5 rounded-md bg-foreground/5 border border-border/40 text-[12px] text-foreground placeholder:text-muted-foreground/60 outline-none focus:border-primary/50" />
              <button onClick={onSaveProfile}
                className="px-3 py-1.5 rounded-md text-[11px] font-medium text-primary-foreground bg-primary active:scale-95">
                <Save className="w-3 h-3 inline -mt-0.5 mr-1" />Save
              </button>
            </div>

            {profiles.length === 0 ? (
              <div className="text-[11px] text-muted-foreground text-center py-4">No saved profiles yet.</div>
            ) : (
              <div className="space-y-1.5">
                {profiles.map(p => (
                  <div key={p.id} className="flex items-center gap-2 px-2 py-1.5 rounded-md"
                    style={{ background: settings.activeProfileId === p.id ? 'hsl(var(--primary) / 0.08)' : 'hsl(var(--foreground) / 0.03)' }}>
                    <button onClick={() => onApplyProfile(p)} className="flex-1 text-left min-w-0">
                      <div className="text-[12px] font-medium text-foreground truncate">{p.name}</div>
                      <div className="text-[9.5px] text-muted-foreground truncate">
                        {p.basePreset ? `Based on ${p.basePreset}` : 'Custom'} · {new Date(p.updatedAt).toLocaleDateString()}
                      </div>
                    </button>
                    <button onClick={() => { const c = duplicateProfile(p.id); if (c) refreshProfiles(); }} className="w-7 h-7 rounded-md flex items-center justify-center hover:bg-foreground/5" aria-label="Duplicate"><Copy className="w-3.5 h-3.5 text-muted-foreground" /></button>
                    <button onClick={() => onExport(p)} className="w-7 h-7 rounded-md flex items-center justify-center hover:bg-foreground/5" aria-label="Export"><Download className="w-3.5 h-3.5 text-muted-foreground" /></button>
                    <button onClick={() => { if (confirm(`Delete "${p.name}"?`)) { deleteProfile(p.id); refreshProfiles(); } }} className="w-7 h-7 rounded-md flex items-center justify-center hover:bg-destructive/10" aria-label="Delete"><Trash2 className="w-3.5 h-3.5 text-destructive/80" /></button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <button onClick={() => importRef.current?.click()}
                className="flex-1 px-2 py-1.5 rounded-md text-[11px] text-foreground/80 bg-foreground/5 hover:bg-foreground/10 inline-flex items-center justify-center gap-1">
                <Upload className="w-3 h-3" />Import
              </button>
              <button onClick={resetToBalanced}
                className="flex-1 px-2 py-1.5 rounded-md text-[11px] text-foreground/80 bg-foreground/5 hover:bg-foreground/10 inline-flex items-center justify-center gap-1">
                <RotateCcw className="w-3 h-3" />Reset to Balanced
              </button>
              <input ref={importRef} type="file" accept="application/json" hidden onChange={onImportFile} />
            </div>
          </Section>

          {/* Tier disclosure */}
          <div className="px-2 pt-3 space-y-2">
            <button onClick={() => updateAdv({ showAdvanced: !(a.showAdvanced ?? false) })}
              className="w-full px-3 py-2 rounded-md text-[11.5px] text-foreground/85 bg-foreground/5 hover:bg-foreground/10 inline-flex items-center justify-center gap-1.5">
              <Activity className="w-3.5 h-3.5" />
              {a.showAdvanced ? 'Hide advanced settings' : 'Show advanced settings'}
            </button>

            {!a.expertUnlocked ? (
              <button
                onPointerDown={(e) => {
                  const target = e.currentTarget;
                  const t = setTimeout(() => {
                    if (confirm('Unlock Expert settings? These override safe defaults — change with care.')) {
                      updateAdv({ expertUnlocked: true, showAdvanced: true });
                    }
                  }, 600);
                  const cancel = () => { clearTimeout(t); target.removeEventListener('pointerup', cancel); target.removeEventListener('pointerleave', cancel); };
                  target.addEventListener('pointerup', cancel);
                  target.addEventListener('pointerleave', cancel);
                }}
                className="w-full px-3 py-2 rounded-md text-[11.5px] text-foreground/70 border border-dashed border-border/50 inline-flex items-center justify-center gap-1.5">
                <Lock className="w-3.5 h-3.5" /> Long-press to unlock Expert
              </button>
            ) : (
              <div className="px-3 py-1.5 rounded-md text-[10.5px] text-amber-500/90 bg-amber-500/8 inline-flex items-center gap-1.5">
                <ShieldAlert className="w-3 h-3" />Expert mode unlocked
              </div>
            )}
          </div>
        </div>

        {/* Sticky footer */}
        <div className="sticky bottom-0 z-10 px-3 py-2 flex gap-2"
          style={{ background: 'hsl(var(--background) / 0.92)', borderTop: '1px solid hsl(var(--border) / 0.3)', backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)' }}>
          <button onClick={resetToBalanced} className="flex-1 px-3 py-2 rounded-md text-[12px] text-foreground/80 bg-foreground/5 hover:bg-foreground/10 active:scale-[0.98] inline-flex items-center justify-center gap-1.5">
            <RotateCcw className="w-3.5 h-3.5" /> Reset to preset
          </button>
          <button onClick={openSaveModal} className="flex-1 px-3 py-2 rounded-md text-[12px] font-medium text-primary-foreground bg-primary active:scale-[0.98] inline-flex items-center justify-center gap-1.5">
            <Save className="w-3.5 h-3.5" /> Save as profile
          </button>
        </div>
      </div>

      {/* Custom Save Profile modal */}
      {saveModalOpen && (
        <div
          className="fixed inset-0 z-[9100] flex items-end sm:items-center justify-center px-4 pb-6 sm:pb-0"
          style={{ background: 'hsl(var(--background) / 0.55)', backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)' }}
          onClick={() => setSaveModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl p-4"
            style={{
              background: 'linear-gradient(180deg, hsl(var(--card-bg) / 0.98), hsl(var(--background) / 0.98))',
              border: '1px solid hsl(var(--border-color))',
              boxShadow: '0 24px 60px -10px hsl(var(--background) / 0.6)',
              animation: 'tool-sheet-up 220ms cubic-bezier(0.16, 1, 0.3, 1)',
            }}
          >
            <div className="flex items-center gap-2 mb-1">
              <div className="w-8 h-8 rounded-lg bg-primary/15 text-primary flex items-center justify-center">
                <Save className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[14px] font-semibold text-foreground leading-tight">Save SMC profile</div>
                <div className="text-[11px] text-muted-foreground leading-tight">
                  {profiles.length} / {MAX_PROFILES} saved
                </div>
              </div>
            </div>
            <div className="text-[11.5px] text-muted-foreground/90 mb-3">
              Save your current toggles & advanced settings as a reusable profile.
            </div>
            <input
              autoFocus
              value={saveModalName}
              onChange={(e) => { setSaveModalName(e.target.value); setSaveModalError(null); }}
              onKeyDown={(e) => { if (e.key === 'Enter') confirmSaveProfile(); if (e.key === 'Escape') setSaveModalOpen(false); }}
              placeholder={defaultProfileName()}
              maxLength={40}
              className="w-full px-3 py-2.5 rounded-lg bg-foreground/5 border border-border/40 text-[13px] text-foreground placeholder:text-muted-foreground/55 outline-none focus:border-primary/60"
            />
            {saveModalError && (
              <div className="mt-2 text-[11px] text-destructive">{saveModalError}</div>
            )}
            <div className="flex gap-2 mt-4">
              <button
                onClick={() => setSaveModalOpen(false)}
                className="flex-1 px-3 py-2.5 rounded-lg text-[12.5px] font-medium text-foreground/80 bg-foreground/5 hover:bg-foreground/10 active:scale-[0.98]"
              >
                Cancel
              </button>
              <button
                onClick={confirmSaveProfile}
                className="flex-1 px-3 py-2.5 rounded-lg text-[12.5px] font-semibold text-primary-foreground bg-primary active:scale-[0.98] inline-flex items-center justify-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" /> Save profile
              </button>
            </div>
          </div>
        </div>
      )}
    </ToolBottomSheet>
  );
}

// ─── Building blocks ────────────────────────────────────────────────────────

function Section({ id, icon, title, subtitle, openSection, setOpenSection, children }: {
  id: string; icon: React.ReactNode; title: string; subtitle?: string;
  openSection: string | null; setOpenSection: (v: string | null) => void; children: React.ReactNode;
}) {
  const open = openSection === id;
  return (
    <div className="rounded-xl border overflow-hidden" style={{ borderColor: 'hsl(var(--border) / 0.4)', background: 'hsl(var(--foreground) / 0.025)' }}>
      <button onClick={() => setOpenSection(open ? null : id)} className="w-full flex items-center gap-3 px-3 py-3 active:bg-foreground/5">
        <div className="w-7 h-7 rounded-md bg-primary/10 text-primary flex items-center justify-center flex-shrink-0">{icon}</div>
        <div className="flex-1 text-left min-w-0">
          <div className="text-[13px] font-semibold text-foreground leading-tight">{title}</div>
          {subtitle && <div className="text-[10.5px] text-muted-foreground leading-tight truncate">{subtitle}</div>}
        </div>
        <ChevronDown className={`w-4 h-4 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <div className="px-3 pb-3 pt-1 space-y-2.5">{children}</div>}
    </div>
  );
}

function SubGroup({ label, help, children }: { label: string; help?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-md p-2 space-y-2" style={{ background: 'hsl(var(--foreground) / 0.025)' }}>
      <div className="flex items-center gap-1.5">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</div>
        {help && <InfoDot text={help} />}
      </div>
      {children}
    </div>
  );
}

function SwitchRow({ label, help, checked, onChange }: { label: string; help?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-2 py-1.5">
      <div className="flex items-center gap-1.5 min-w-0 flex-1">
        <span className="text-[12px] text-foreground truncate">{label}</span>
        {help && <InfoDot text={help} />}
      </div>
      <Switch checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

function Segmented<T extends string>({ label, help, value, options, onChange }: {
  label?: string; help?: string; value: T; options: { v: T; l: string }[]; onChange: (v: T) => void;
}) {
  return (
    <div className="space-y-1">
      {label && (
        <div className="flex items-center gap-1.5">
          <div className="text-[11px] text-muted-foreground">{label}</div>
          {help && <InfoDot text={help} />}
        </div>
      )}
      <div className="flex rounded-md overflow-hidden border" style={{ borderColor: 'hsl(var(--border) / 0.4)' }}>
        {options.map(o => {
          const active = o.v === value;
          return (
            <button key={o.v} onClick={() => onChange(o.v)}
              className="flex-1 py-1.5 text-[11.5px] font-medium transition-colors active:scale-[0.98]"
              style={{
                background: active ? 'hsl(var(--primary))' : 'transparent',
                color: active ? 'hsl(var(--primary-foreground))' : 'hsl(var(--foreground) / 0.7)',
              }}>{o.l}</button>
          );
        })}
      </div>
    </div>
  );
}

function Slider({ label, help, suffix = '', min, max, step, value, onChange, disabled }: {
  label: string; help?: string; suffix?: string; min: number; max: number; step: number; value: number; onChange: (v: number) => void; disabled?: boolean;
}) {
  const display = step < 1 ? value.toFixed(2) : String(value);
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <div className="text-[11px] text-muted-foreground">{label}</div>
          {help && <InfoDot text={help} />}
        </div>
        <div className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-foreground/8 text-foreground/80">{display}{suffix}</div>
      </div>
      <input type="range" min={min} max={max} step={step} value={value} disabled={disabled}
        onChange={e => onChange(Number(e.target.value))}
        className="w-full accent-primary disabled:opacity-50" />
    </div>
  );
}

function Stepper({ label, min, max, value, onChange }: { label: string; min: number; max: number; value: number; onChange: (v: number) => void }) {
  return (
    <div className="flex items-center justify-between gap-2 py-1">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className="flex items-center gap-2">
        <button onClick={() => onChange(Math.max(min, value - 1))} className="w-7 h-7 rounded-md bg-foreground/8 text-foreground active:scale-95">−</button>
        <div className="w-9 text-center text-[12px] font-mono text-foreground">{value}</div>
        <button onClick={() => onChange(Math.min(max, value + 1))} className="w-7 h-7 rounded-md bg-foreground/8 text-foreground active:scale-95">+</button>
      </div>
    </div>
  );
}

function InfoDot({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative inline-flex">
      <button onClick={(e) => { e.stopPropagation(); setOpen(o => !o); }} className="w-4 h-4 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground" aria-label="Info">
        <Info className="w-3 h-3" />
      </button>
      {open && (
        <div onClick={() => setOpen(false)} className="absolute z-30 left-5 top-0 w-56 p-2 rounded-md text-[11px] leading-snug text-foreground"
          style={{ background: 'hsl(var(--popover))', border: '1px solid hsl(var(--border) / 0.5)', boxShadow: '0 6px 24px hsl(var(--background) / 0.5)' }}>
          {text}
        </div>
      )}
    </div>
  );
}

const COLOR_LABELS: Array<[keyof NonNullable<SmcAdvanced['colors']>, string]> = [
  ['bosBull', 'BOS Bull'], ['bosBear', 'BOS Bear'],
  ['chochBull', 'CHoCH Bull'], ['chochBear', 'CHoCH Bear'],
  ['sweepBull', 'Sweep Bull'], ['sweepBear', 'Sweep Bear'],
  ['fvgBull', 'FVG Bull'], ['fvgBear', 'FVG Bear'],
  ['obBull', 'OB Bull'], ['obBear', 'OB Bear'],
];

function ColorGrid({ advanced, onChange }: { advanced: SmcAdvanced; onChange: (key: keyof NonNullable<SmcAdvanced['colors']>, hex: string) => void }) {
  return (
    <div className="space-y-1.5">
      <div className="text-[11px] text-muted-foreground">Custom colors</div>
      <div className="grid grid-cols-2 gap-1.5">
        {COLOR_LABELS.map(([k, lbl]) => (
          <label key={k} className="flex items-center gap-2 px-2 py-1.5 rounded-md cursor-pointer" style={{ background: 'hsl(var(--foreground) / 0.05)' }}>
            <input type="color" value={advanced.colors?.[k] || '#22c55e'} onChange={e => onChange(k, e.target.value)}
              className="w-5 h-5 rounded border-0 bg-transparent cursor-pointer" />
            <span className="text-[10.5px] text-foreground/80 truncate">{lbl}</span>
          </label>
        ))}
      </div>
    </div>
  );
}
