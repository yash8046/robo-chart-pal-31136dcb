import { useEffect, useState, type ReactNode } from 'react';
import { Bell, BellOff, ChevronDown, Lock } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { useSubscription } from '@/hooks/useSubscription';
import { useNotificationPrefs, type NotificationPrefs, type NotificationSwitch } from '@/hooks/useNotificationPrefs';
import { useFeatureEnabled } from '@/lib/featureFlags';
import { IS_NATIVE } from '@/lib/isNative';
import { detectUserTimezone, getMarketSlots, MARKET_LABELS, type MarketId } from '@/lib/marketHours';
import { getNotificationPermissionStatus, requestPushPermission } from '@/lib/pushNotifications';
import { cn } from '@/lib/utils';
import { PAID_SWITCHES } from '../../../supabase/functions/_shared/notifications/policy';

interface Row { keys: NotificationSwitch[]; label: string; text: string }

const TRADES: Row[] = [
  { keys: ['limit_filled'], label: 'Orders', text: 'Filled, or ended without a trade' },
  { keys: ['stop_loss_hit', 'take_profit_hit'], label: 'Stop-loss and target', text: 'A position closed at your level' },
  { keys: ['sip_updates'], label: 'SIP', text: 'Bought, or could not be bought' },
];
const PRICES: Row[] = [
  { keys: ['price_alerts'], label: 'Price alerts', text: 'A price reached the level you set' },
  { keys: ['watchlist_alerts'], label: 'Watchlist', text: 'A stock you watch moved 3% or more' },
  { keys: ['portfolio_updates'], label: 'Holdings', text: 'A holding moved 3% or more' },
];
const TIPS: Row = { keys: ['education'], label: 'Learning tips', text: 'One short lesson a day' };
const NEWS: Row = { keys: ['announcements'], label: 'App news', text: 'New features and important changes' };

/** Which column also has to be on before the job sends a market time. */
const columnOf = (slot: string): NotificationSwitch =>
  slot.includes('close') ? 'market_close' : slot === 'midday' || slot === 'eod_summary' ? 'daily_summary' : 'market_open';

export default function NotificationsMarketsSection() {
  const { user, loading } = useAuth();
  const { prefs, failed, load, save } = useNotificationPrefs(user?.id ?? null);
  // The jobs behind these two are not set up on every backend.
  const marketNotices = useFeatureEnabled('market_notices_enabled', true);
  const on = prefs?.notifications_enabled !== false;
  // Unknown while the plan loads or could not be read: then the switch is neither offered nor locked.
  const { plan, loading: planLoading } = useSubscription();
  const paid = plan !== 'starter';

  const rows = (list: Row[]) => list.map((row) => (row.keys.some((k) => (PAID_SWITCHES as readonly string[]).includes(k)) && !paid ? (
    planLoading ? <SwitchRow key={row.label} label={row.label} text={row.text} disabled checked={false} onChange={() => {}} /> : <PaidRow key={row.label} label={row.label} text={row.text} />
  ) : (
    <SwitchRow
      key={row.label} label={row.label} text={row.text} disabled={!on}
      checked={!!prefs && row.keys.some((k) => prefs[k])}
      onChange={(v) => void save(Object.fromEntries(row.keys.map((k) => [k, v])))}
    />
  )));

  return (
    <section className="px-4 pt-6" aria-labelledby="notification-settings">
      <h2 id="notification-settings" className="mb-3 flex items-center gap-2 text-[11px] font-black uppercase tracking-wider text-foreground">
        <Bell className="h-4 w-4 text-primary" /> Notifications
      </h2>
      {!user ? (
        <Card>{loading ? <Skeleton className="my-4 h-10" /> : <p className="py-4 text-sm text-muted-foreground">Sign in to choose your notifications.</p>}</Card>
      ) : !prefs ? (
        <Card>
          {failed ? (
            <div className="flex items-center justify-between gap-3 py-4 text-sm">
              <span className="text-muted-foreground">Your notification settings could not be loaded.</span>
              <Button size="sm" variant="outline" onClick={() => void load()}>Try again</Button>
            </div>
          ) : <div className="space-y-4 py-4" aria-label="Loading"><Skeleton className="h-9" /><Skeleton className="h-9" /><Skeleton className="h-9" /></div>}
        </Card>
      ) : (
        <div className="space-y-3">
          <Card>
            <SwitchRow label="All notifications" text={on ? 'Off keeps your choices below' : 'Everything is paused. Messages still arrive in the inbox'} checked={on} onChange={(v) => void save({ notifications_enabled: v })} />
            {on && <DevicePermission userId={user.id} />}
          </Card>
          <Card title="Your practice trades" dim={!on}>{rows(TRADES)}</Card>
          <Card title="Prices you follow" dim={!on}>{rows(PRICES)}</Card>
          {marketNotices && <MarketTimes prefs={prefs} disabled={!on} save={save} />}
          <Card title="From Algo Insight" dim={!on}>{rows(marketNotices ? [TIPS, NEWS] : [NEWS])}</Card>
          <p className="px-1 text-xs text-muted-foreground">Messages about your payments and your plan are always sent.</p>
        </div>
      )}
    </section>
  );
}

function Card({ title, dim, children }: { title?: string; dim?: boolean; children: ReactNode }) {
  return (
    <div className={cn('rounded-2xl border border-border bg-card px-4 transition-opacity', dim && 'opacity-50')}>
      {title && <h3 className="pt-3.5 text-xs font-medium text-muted-foreground">{title}</h3>}
      <div className="divide-y divide-border/60">{children}</div>
    </div>
  );
}

export function SwitchRow({ label, text, checked, disabled, onChange }: { label: string; text?: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex min-h-14 cursor-pointer items-center justify-between gap-4 py-2.5">
      <span className="min-w-0">
        <span className="block text-sm font-medium text-foreground">{label}</span>
        {text && <span className="block text-xs text-muted-foreground">{text}</span>}
      </span>
      <Switch aria-label={label} checked={checked} disabled={disabled} onCheckedChange={onChange} className="shrink-0" />
    </label>
  );
}

/** A message of the paid plans. The server checks the plan as well, whatever is saved here. */
function PaidRow({ label, text }: { label: string; text: string }) {
  return (
    <div className="flex min-h-14 items-center justify-between gap-4 py-2.5">
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 text-sm font-medium text-foreground"><Lock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />{label}</span>
        <span className="block text-xs text-muted-foreground">{text}. Part of the paid plans.</span>
      </span>
      <Button asChild size="sm" variant="outline" className="min-h-9 shrink-0"><Link to="/credits" aria-label={`${label}: see the plans`}>See plans</Link></Button>
    </div>
  );
}

/** Says only something when this device would stay silent. */
function DevicePermission({ userId }: { userId: string }) {
  const [state, setState] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const look = () => { if (!document.hidden) getNotificationPermissionStatus().then(setState, () => {}); };
    look();
    document.addEventListener('visibilitychange', look); // coming back from the device settings
    return () => document.removeEventListener('visibilitychange', look);
  }, []);
  if (!state || state === 'granted') return null;
  if (state === 'unsupported') return <p className="py-3 text-xs text-muted-foreground">This browser cannot show notifications. They still arrive in the inbox.</p>;
  const denied = state === 'denied';
  return (
    <div className="flex items-center justify-between gap-3 py-3">
      <p className="flex min-w-0 items-start gap-2 text-xs text-warning">
        <BellOff className="mt-px h-4 w-4 shrink-0" />
        {!denied ? 'This device does not show notifications yet.'
          : IS_NATIVE ? 'Blocked on this device. Open the device settings, choose Algo Insight and allow notifications.'
            : 'Blocked in this browser. Allow notifications for this site in the browser settings.'}
      </p>
      {!denied && (
        <Button size="sm" className="shrink-0" disabled={busy} onClick={async () => {
          setBusy(true);
          try { await requestPushPermission(userId); } catch { /* the state below says how it went */ }
          setState(await getNotificationPermissionStatus());
          setBusy(false);
        }}>Turn on</Button>
      )}
    </div>
  );
}

function MarketTimes({ prefs, disabled, save }: { prefs: NotificationPrefs; disabled: boolean; save: (patch: Partial<NotificationPrefs>) => Promise<void> }) {
  const zone = detectUserTimezone();
  const chosen = prefs.selected_notification_markets ?? [];
  const isOn = (market: MarketId, slot: string) => !!prefs.market_schedule_preferences?.[market]?.[slot] && prefs[columnOf(slot)];
  const setSlot = (market: MarketId, slot: string, value: boolean) => {
    const all = prefs.market_schedule_preferences ?? {};
    const column = columnOf(slot);
    const next: Record<string, Record<string, boolean>> = { ...all, [market]: { ...all[market], [slot]: value } };
    // The column holds back every time of its kind. Switching it on must not wake the others.
    if (value && !prefs[column]) {
      for (const m of Object.keys(next)) {
        next[m] = Object.fromEntries(Object.entries(next[m]).map(([s, v]) => [s, columnOf(s) === column ? m === market && s === slot : v]));
      }
    }
    void save({ market_schedule_preferences: next, ...(value ? { [column]: true } : {}) });
  };
  return (
    <Card title="Market times" dim={disabled}>
      {(['IN', 'FNO', 'MCX', 'US', 'CRYPTO'] as MarketId[]).map((market) => {
        const slots = getMarketSlots(market, zone);
        const on = chosen.includes(market);
        const active = slots.filter((s) => isOn(market, s.id));
        return (
          <Collapsible key={market}>
            <div className="flex min-h-14 items-center gap-2">
              <CollapsibleTrigger disabled={!on} className="group flex min-h-14 min-w-0 flex-1 items-center gap-2 text-left">
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-foreground">{MARKET_LABELS[market].label}</span>
                  <span className="block truncate text-xs text-muted-foreground">{!on ? 'Off' : active.length ? active.map((s) => s.localTime).join(', ') : 'No times chosen'}</span>
                </span>
                {on && <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />}
              </CollapsibleTrigger>
              <Switch
                aria-label={MARKET_LABELS[market].label} checked={on} disabled={disabled}
                onCheckedChange={(v) => void save({ selected_notification_markets: v ? [...chosen, market] : chosen.filter((m) => m !== market) })}
              />
            </div>
            {on && (
              <CollapsibleContent className="mb-3 ml-1 border-l border-border pl-3">
                {slots.map((s) => <SwitchRow key={s.id} label={s.label} text={s.localTime} disabled={disabled} checked={isOn(market, s.id)} onChange={(v) => setSlot(market, s.id, v)} />)}
              </CollapsibleContent>
            )}
          </Collapsible>
        );
      })}
      <p className="py-3 text-xs text-muted-foreground">Special sessions such as Muhurat trading come with the same switches.</p>
    </Card>
  );
}
