import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { AdminError, AdminPageHeader, RefreshButton } from '@/components/admin/AdminPage';
import { applyPreset, killFlags, switchPlacement, toEditable } from '@/components/admin/adSettings';
import { saveFlag } from '@/components/admin/adminFlags';
import { useConfirm } from '@/components/admin/useConfirm';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import type { AdPlacement, AdSystemConfig, AdType, PlacementConfig, PresetMode } from '@/config/adSystem';
import { toast } from '@/hooks/use-toast';
import { errorMessage } from '@/lib/adminRequests';
import { useAllFlags } from '@/lib/featureFlags';
import { cn } from '@/lib/utils';
import { loadAdConfig, saveAdConfig } from '@/services/adConfigRemote';

const PRESETS: [PresetMode, string][] = [['easy', 'Few'], ['normal', 'Normal'], ['aggressive', 'Many']];
const ADS: [AdPlacement, label: string, where: string][] = [
  ['startup', 'When the app starts', 'Once, on the first screen.'],
  ['resume', 'When the user comes back', 'The app returns from the background.'],
  ['navigation', 'While moving through the app', 'After a number of page changes.'],
  ['stock_detail_open', 'When a stock page opens', 'Counts for every stock.'],
  ['post_trade', 'After an action', 'After an order, a SIP or an AI answer.'],
  ['pre_action', 'When no rewarded ad is available', 'Replaces the ad a user wanted to watch for a reward.'],
];
const REWARDS: [AdPlacement, label: string][] = [
  ['reward_ai_signal', 'AI insights'], ['reward_chart_explain', 'Explain chart'], ['reward_strategy', 'Strategy builder'], ['reward_credits', 'Free credits'],
];
const inRange = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max;

export default function AdminAdsPage() {
  const flags = useAllFlags();
  const { confirm, dialog } = useConfirm();
  const [stored, setStored] = useState<{ config: AdSystemConfig; version: number } | null>(null);
  const [draft, setDraft] = useState<AdSystemConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try { const { config, version } = await loadAdConfig(); const editable = toEditable(config); setStored({ config: editable, version }); setDraft(editable); setError(null); }
    catch (e) { setError(errorMessage(e)); }
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const changed = useMemo(() => !!draft && JSON.stringify(draft) !== JSON.stringify(stored?.config), [draft, stored]);
  const master = flags.ads_global_kill;
  const adsOn = !!stored && !master?.enabled && stored.config.flags.adsEnabled;

  const problem = !draft ? null
    : !inRange(draft.global.globalCooldownSeconds, 0, 600) ? 'The time between two ads must be 0 to 600 seconds.'
    : !inRange(draft.global.maxAdsPerSession, 1, 100) ? 'The number of ads per visit must be 1 to 100.'
    : ADS.some(([p]) => !inRange(draft.placements[p].cooldownSeconds, 0, 3600)) ? 'The pause of an ad must be 0 to 3600 seconds.'
    : ADS.some(([p]) => draft.placements[p].enabled && !inRange(Math.round(draft.placements[p].probability * 100), 1, 100)) ? 'The chance of an ad must be 1 to 100%.'
    : !inRange(draft.placements.navigation.navigationThreshold ?? 0, 1, 50) ? 'The number of page changes must be 1 to 50.' : null;

  const store = async (config: AdSystemConfig, done: string) => {
    if (!stored) return;
    setBusy(true);
    try { await saveAdConfig(config, stored.version); setStored({ config, version: stored.version + 1 }); setDraft(config); toast({ title: done, description: 'Installed apps follow within a minute.' }); }
    catch (e) { toast({ title: 'Not saved', description: errorMessage(e), variant: 'destructive' }); }
    setBusy(false);
  };
  const save = async () => {
    if (!draft) return;
    const test = draft.global.simulationMode && !stored?.config.global.simulationMode;
    if (await confirm({
      title: test ? 'Turn on test mode for everyone?' : 'Save for all users?',
      description: test ? 'No user sees a real ad, you earn nothing, and rewards are given without an ad until you turn it off.' : 'The new ad settings apply to every installed app.',
      confirmLabel: test ? 'Turn on test mode' : 'Save for all users', destructive: test,
    }) === null) return;
    void store(draft, 'Ad settings saved');
  };
  const setMaster = async (on: boolean) => {
    if (!stored || !master) return;
    if (await confirm({ title: on ? 'Show ads again?' : 'Stop all ads?', description: on ? 'Users without a paid plan see ads again.' : 'No user sees an ad and nobody can watch one for a reward until you turn them back on.', confirmLabel: on ? 'Show ads' : 'Stop all ads', destructive: !on }) === null) return;
    setBusy(true);
    try {
      await saveFlag(master, { enabled: !on });
      toast({ title: on ? 'Ads are on' : 'Ads are off' });
    } catch (e) { toast({ title: 'Not changed', description: errorMessage(e), variant: 'destructive' }); setBusy(false); return; }
    setBusy(false);
    if (on && !stored.config.flags.adsEnabled) await store({ ...stored.config, flags: { ...stored.config.flags, adsEnabled: true } }, 'Ads are on');
  };

  const setAd = (p: AdPlacement, patch: Partial<PlacementConfig>) => setDraft((d) => d && { ...d, placements: { ...d.placements, [p]: { ...d.placements[p], ...patch } } });
  const setGlobal = (patch: Partial<AdSystemConfig['global']>) => setDraft((d) => d && { ...d, global: { ...d.global, ...patch } });
  const stopped = (p: AdPlacement) => draft && killFlags(p, draft.placements[p].adType).map((k) => flags[k]).find((f) => f?.enabled);

  const toggle = (p: AdPlacement, label: string, hint?: string) => {
    const flag = draft!.placements[p].enabled ? stopped(p) : null;
    return (
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={`ad-${p}`} className="min-w-0"><span className="block text-sm font-medium">{label}</span>{hint && <span className="block text-xs font-normal text-muted-foreground">{hint}</span>}{flag && <span className="block text-xs font-normal text-warning">Stopped by the feature flag “{flag.name}”.</span>}</Label>
        <Switch id={`ad-${p}`} checked={draft!.placements[p].enabled} onCheckedChange={(on) => setDraft((d) => d && switchPlacement(d, p, on))} />
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <AdminPageHeader title="Ads" description="Ads in the Android and iOS apps. Users with a paid plan only see one when they choose to watch it for a reward.">
        <RefreshButton onClick={load} loading={loading} />
      </AdminPageHeader>
      <AdminError message={error} onRetry={load} />
      {!draft ? !error && <Card className="border-border/50 bg-muted/30 p-10 text-center text-sm text-muted-foreground">Loading…</Card> : <>
        <Section title="All ads">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="ads-master"><span className="block text-sm font-medium">{adsOn ? 'Ads are shown' : 'Ads are stopped'}</span><span className="block text-xs font-normal text-muted-foreground">Changes at once, also for banners.</span></Label>
            <Switch id="ads-master" checked={adsOn} disabled={busy || !master} onCheckedChange={setMaster} />
          </div>
        </Section>

        <Section title="How often">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="How many ads">{PRESETS.map(([value, label]) => <Button key={value} size="sm" variant="outline" className={cn(draft.preset === value && 'border-primary bg-primary/15 text-primary')} aria-pressed={draft.preset === value} onClick={() => setDraft(applyPreset(draft, value))}>{label}</Button>)}</div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Num id="gap" label="Seconds between two ads" value={Math.max(draft.global.globalCooldownSeconds, draft.global.minGapBetweenAdsSeconds)} onChange={(n) => setGlobal({ globalCooldownSeconds: n, minGapBetweenAdsSeconds: Math.min(n, 15) })} />
            <Num id="max" label="Most ads per visit" value={draft.global.maxAdsPerSession} onChange={(n) => setGlobal({ maxAdsPerSession: n })} />
          </div>
        </Section>

        <Section title="Full-screen ads">
          {ADS.map(([p, label, where]) => {
            const ad = draft.placements[p];
            return (
              <div key={p} className="space-y-3 border-t border-border/50 pt-3 first-of-type:border-t-0 first-of-type:pt-0">
                {toggle(p, label, where)}
                {ad.enabled && <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {(p === 'startup' || p === 'resume') && <div className="space-y-1.5"><Label htmlFor={`type-${p}`} className="text-xs text-muted-foreground">Kind</Label><Select value={ad.adType} onValueChange={(v) => setAd(p, { adType: v as AdType })}><SelectTrigger id={`type-${p}`}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="app_open">App open ad</SelectItem><SelectItem value="interstitial">Interstitial</SelectItem></SelectContent></Select></div>}
                  {p === 'navigation' && <Num id="nav" label="After page changes" value={ad.navigationThreshold ?? 4} onChange={(n) => setAd(p, { navigationThreshold: n })} />}
                  {p !== 'startup' && <Num id={`cool-${p}`} label="Pause in seconds" value={ad.cooldownSeconds} onChange={(n) => setAd(p, { cooldownSeconds: n })} />}
                  <Num id={`chance-${p}`} label="Chance in %" value={Math.round(ad.probability * 100)} onChange={(n) => setAd(p, { probability: n / 100 })} />
                </div>}
              </div>
            );
          })}
        </Section>

        <Section title="Ads for a reward">{REWARDS.map(([p, label]) => <div key={p}>{toggle(p, label)}</div>)}</Section>

        <Section title="Safety and testing">
          <Toggle id="auth" label="No ads while signing in" checked={draft.global.suppressDuringAuth} onChange={(v) => setGlobal({ suppressDuringAuth: v })} />
          <Toggle id="critical" label="No full-screen ads while an order, a payment or an AI request is running" checked={draft.global.blockDuringCriticalActions} onChange={(v) => setGlobal({ blockDuringCriticalActions: v })} />
          <Toggle id="sim" label="Test mode for everyone" hint="No real ads. Rewards are given without one." checked={draft.global.simulationMode} onChange={(v) => setGlobal({ simulationMode: v })} />
          <Toggle id="log" label="Write ad decisions to the device log" checked={draft.global.devLogging} onChange={(v) => setGlobal({ devLogging: v })} />
        </Section>

        {(changed || problem) && <Card className="sticky bottom-3 flex flex-wrap items-center justify-between gap-3 border-border bg-background p-3">
          <p role="status" className={problem ? 'text-sm text-warning' : 'text-sm'}>{problem ?? 'Not saved yet.'}</p>
          <div className="flex gap-2"><Button size="sm" variant="outline" disabled={busy} onClick={() => setDraft(stored!.config)}>Undo</Button><Button size="sm" disabled={busy || !!problem || !changed} onClick={save}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Save for all users</Button></div>
        </Card>}
      </>}
      {dialog}
    </div>
  );
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => <Card className="space-y-3 border-border/50 bg-muted/30 p-4"><h2 className="text-sm font-semibold">{title}</h2>{children}</Card>;

function Num({ id, label, value, onChange }: { id: string; label: string; value: number; onChange: (n: number) => void }) {
  return <div className="space-y-1.5"><Label htmlFor={`ad-num-${id}`} className="text-xs text-muted-foreground">{label}</Label><Input id={`ad-num-${id}`} type="number" inputMode="numeric" min={0} value={Number.isNaN(value) ? '' : value} onChange={(e) => onChange(e.target.value === '' ? NaN : Number(e.target.value))} /></div>;
}
function Toggle({ id, label, hint, checked, onChange }: { id: string; label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <div className="flex items-center justify-between gap-3"><Label htmlFor={`ad-t-${id}`}><span className="block text-sm font-medium">{label}</span>{hint && <span className="block text-xs font-normal text-muted-foreground">{hint}</span>}</Label><Switch id={`ad-t-${id}`} checked={checked} onCheckedChange={onChange} /></div>;
}
