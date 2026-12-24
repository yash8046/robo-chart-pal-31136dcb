import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  AlertTriangle, Ban, Bell, Copy, CreditCard, Crown, FlaskConical, KeyRound,
  Loader2, Mail, RotateCcw, Send, ShieldCheck, ShieldOff, ShieldPlus, Sparkles,
  Trash2, TrendingUp, User as UserIcon, Wallet,
} from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { AchievementProfitAdminSection } from '@/components/admin/AchievementProfitAdminSection';
import { AdminError } from '@/components/admin/AdminPage';
import { useConfirm } from '@/components/admin/useConfirm';
import { isPaid, planExpiry, ROLE_INFO, type UserRow } from '@/components/admin/adminUsers';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from '@/hooks/use-toast';
import { useAdminRole, type AppRole } from '@/hooks/useAdminRole';
import { adminFunction, adminRpc, errorMessage } from '@/lib/adminRequests';
import { ACHIEVEMENTS } from '@/lib/gamificationEngine';
import { planLabel } from '@/lib/planNames';
import { cn } from '@/lib/utils';

type Num = number | string | null | undefined;
type Trade = { id: string; symbol: string; side: string; mode?: string | null; quantity: Num; price: Num; currency?: string | null; pnl: Num; created_at: string };
type Order = { id: string; symbol: string; side: string; quantity: Num; limit_price: Num; status: string; created_at: string };
type Detail = {
  profile?: Partial<Record<'user_region' | 'display_currency' | 'country' | 'preferred_language' | 'contact_number' | 'gender' | 'theme_preference' | 'notification_timezone' | 'onboarding_completed_at', string | null>>
    & { age?: number | null; onboarding_completed?: boolean | null; notification_markets?: string[] | null };
  subscription?: { plan?: string | null; billing_cycle_start?: string | null; billing_cycle_end?: string | null; razorpay_subscription_status?: string | null } | null;
  credit_balance?: { daily_credits?: number; monthly_credits?: number; bonus_credits?: number; topup_credits?: number; bonus_expires_at?: string | null } | null;
  entitlement?: { source?: string | null; status?: string | null; current_period_end?: string | null } | null;
  ban?: { reason?: string | null; expires_at?: string | null; auto_banned?: boolean; ban_source?: string | null; detection_signals?: Record<string, unknown> | null } | null;
  roles?: AppRole[];
  stats?: Record<string, Num>;
  gamification?: { xp?: number; level?: number; tag?: string; achievements_unlocked?: number; current_streak?: number; longest_streak?: number };
  recent_trades?: Trade[];
  recent_orders?: Order[];
};
/** Runs one action: busy state, one clear message, then reloads the user. Resolves to true on success. */
type Act = (done: string, action: () => Promise<string | void>, failed?: string) => Promise<boolean>;
type SectionProps = { user: UserRow; detail: Detail; busy: boolean; act: Act; confirm: ReturnType<typeof useConfirm>['confirm'] };

const number = (n: Num, digits = 0) => (n == null || n === '' ? '—' : Number(n).toLocaleString('en-IN', { maximumFractionDigits: digits }));
const rupees = (n: Num) => (n == null ? '—' : `${Number(n) < 0 ? '-' : ''}₹${number(Math.abs(Number(n)))}`);
const dateTime = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' });
const tone = (n: Num) => (Number(n) > 0 ? 'text-gain' : Number(n) < 0 ? 'text-loss' : '');

const STORE: Record<string, string> = { google_play: 'Google Play', apple_app_store: 'the App Store', razorpay: 'the website' };
const MARKET: Record<string, string> = { IN_STOCKS: 'Indian stocks', US_STOCKS: 'US stocks', CRYPTO: 'Crypto' };
const BAN_SOURCE: Record<string, string> = {
  manual: 'By an admin', rapid_trades: 'Rapid trading', credit_abuse: 'Credit or AI quota abuse',
  rate_limit: 'Repeated rate limits', multi_account: 'Several accounts on one network',
};
const PLANS = ['starter', 'starter_plus', 'trader', 'pro'] as const;

export default function UserDetailSheet({ user, onClose, onChanged }: { user: UserRow; onClose: () => void; onChanged: () => void }) {
  const { has, isSuperAdmin } = useAdminRole();
  const { confirm, dialog } = useConfirm();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const data = await adminRpc<Detail | null>('admin_user_detail', { _user_id: user.id });
      if (!data) throw new Error('This account no longer exists.');
      setDetail(data);
      setError(null);
    } catch (e) { setError(errorMessage(e)); }
  }, [user.id]);
  useEffect(() => { void refresh(); }, [refresh]);

  const act = useCallback<Act>(async (done, action, failed = 'That did not work') => {
    setBusy(true);
    try {
      const description = await action();
      toast({ title: done, description: description || user.email });
      onChanged();
      await refresh();
      return true;
    } catch (e) {
      toast({ title: failed, description: errorMessage(e), variant: 'destructive' });
      return false;
    } finally { setBusy(false); }
  }, [onChanged, refresh, user.email]);

  const section = detail && { user, detail, busy, act, confirm };
  return (
    <Sheet open onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent side="right" className="w-full overflow-y-auto border-border/50 bg-background text-foreground sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="text-left">{user.full_name || user.email}</SheetTitle>
          <SheetDescription className="break-all text-left text-xs">{user.email}<br />{user.id}</SheetDescription>
        </SheetHeader>
        <div className="mt-4 space-y-4">
          <AdminError message={error} onRetry={refresh} />
          {!section ? !error && <div className="grid place-items-center py-10"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Loading" /></div> : <>
            <Suspension {...section} canChange={has(['admin', 'moderator'])} />
            <Overview detail={section.detail} />
            <Activity detail={section.detail} />
            <Profile detail={section.detail} />
            {has('admin') && <>
              <Plan {...section} />
              <Credits {...section} />
              <BonusCash {...section} />
              <Message {...section} />
              <Password {...section} />
              <Tester {...section} />
              <AchievementProfitAdminSection userId={user.id} confirm={confirm} onChanged={refresh} />
            </>}
            {isSuperAdmin && <>
              <Roles {...section} />
              <Danger {...section} onDeleted={() => { onChanged(); onClose(); }} />
            </>}
          </>}
        </div>
        {dialog}
      </SheetContent>
    </Sheet>
  );
}

function Panel({ icon: Icon, title, badge, danger, children }: { icon: LucideIcon; title: string; badge?: ReactNode; danger?: boolean; children: ReactNode }) {
  return (
    <Card className={cn('border-border/50 bg-muted/30 p-3', danger && 'border-destructive/30')}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className={cn('flex items-center gap-2 text-sm font-semibold', danger && 'text-destructive')}><Icon className="h-4 w-4 shrink-0" />{title}</h2>
        {badge}
      </div>
      {children}
    </Card>
  );
}
const Hint = ({ children }: { children: ReactNode }) => <p className="mb-3 text-xs text-muted-foreground">{children}</p>;

function Stat({ label, value, hint, className }: { label: string; value: ReactNode; hint?: string; className?: string }) {
  return (
    <div className="min-w-0 rounded-md border border-border/50 bg-muted/30 px-3 py-2">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className={cn('mt-0.5 break-words text-sm font-semibold tabular-nums', className)}>{value}</div>
      {hint && <div className="text-[11px] text-muted-foreground">{hint}</div>}
    </div>
  );
}

function Overview({ detail }: { detail: Detail }) {
  const s = detail.stats ?? {};
  const g = detail.gamification ?? {};
  // A SIP purchase is stored both as a trade and as a SIP transaction; count it once.
  const regular = Number(s.regular_trades ?? s.trades ?? 0);
  const sip = Number(s.sip_transactions ?? 0);
  const unlocked = Number(g.achievements_unlocked ?? 0);
  return (
    <Panel icon={TrendingUp} title="Trading and progress">
      <div className="grid grid-cols-2 gap-2">
        <Stat label="Trades" value={number(regular + sip)} hint={`${number(regular)} regular, ${number(sip)} SIP`} />
        <Stat label="Open now" value={`${number(s.positions)} positions`} hint={`${number(s.open_orders)} waiting orders`} />
        <Stat label="Total profit or loss" value={rupees(s.total_pnl)} className={tone(s.total_pnl)} hint={`${rupees(s.realized_pnl)} closed, ${rupees(s.unrealized_pnl)} open`} />
        <Stat label="Wins and losses" value={`${number(s.winning_trades)} / ${number(s.losing_trades)}`} hint={`${rupees(s.total_volume)} traded`} />
        <Stat label="Level" value={number(g.level)} hint={`${number(g.xp)} XP${g.tag ? `, ${g.tag}` : ''}`} />
        <Stat label="Achievements" value={`${number(unlocked)} of ${ACHIEVEMENTS.length}`} hint={`${number(g.current_streak)} day reward streak`} />
      </div>
    </Panel>
  );
}

function Activity({ detail }: { detail: Detail }) {
  const trades = detail.recent_trades ?? [];
  const orders = detail.recent_orders ?? [];
  return (
    <Panel icon={Sparkles} title="Latest activity">
      {trades.length === 0 && orders.length === 0 && <p className="text-xs text-muted-foreground">No trades or orders yet.</p>}
      {trades.length > 0 && <ActivityList label="Trades" rows={trades.map((t) => ({
        id: t.id, symbol: t.symbol, side: t.side, detail: `${number(t.quantity, 4)} at ${t.currency === 'USD' ? '$' : '₹'}${number(t.price, 2)}`,
        right: t.side === 'buy' || t.pnl == null ? (t.mode === 'sip' ? 'SIP' : '') : rupees(t.pnl), rightClass: t.side === 'buy' ? '' : tone(t.pnl), at: t.created_at,
      }))} />}
      {orders.length > 0 && <ActivityList label="Limit orders" rows={orders.map((o) => ({
        id: o.id, symbol: o.symbol, side: o.side, detail: `${number(o.quantity, 4)} at ₹${number(o.limit_price, 2)}`, right: o.status, rightClass: 'text-muted-foreground', at: o.created_at,
      }))} />}
    </Panel>
  );
}

function ActivityList({ label, rows }: { label: string; rows: { id: string; symbol: string; side: string; detail: string; right: string; rightClass: string; at: string }[] }) {
  return (
    <div className="mt-2 first:mt-0">
      <h3 className="mb-1 text-[11px] font-medium text-muted-foreground">{label}</h3>
      <ul className="max-h-56 divide-y divide-border/50 overflow-y-auto rounded-md border border-border/50" tabIndex={0} aria-label={`Latest ${label.toLowerCase()}`}>
        {rows.map((r) => (
          <li key={r.id} className="flex items-center justify-between gap-3 px-2.5 py-2 text-xs">
            <div className="min-w-0">
              <div className="truncate font-medium">{r.symbol} <span className={r.side === 'buy' ? 'text-gain' : 'text-loss'}>{r.side}</span></div>
              <div className="truncate text-[11px] text-muted-foreground">{r.detail}</div>
            </div>
            <div className="shrink-0 text-right">
              <div className={cn('font-medium tabular-nums', r.rightClass)}>{r.right}</div>
              <div className="text-[11px] text-muted-foreground">{dateTime(r.at)}</div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Profile({ detail }: { detail: Detail }) {
  const p = detail.profile ?? {};
  const region = p.user_region === 'GLOBAL' ? 'Global' : p.user_region === 'INDIA' ? 'India' : '—';
  const markets = p.notification_markets ?? [];
  return (
    <Panel icon={UserIcon} title="Profile">
      <div className="grid grid-cols-2 gap-2">
        <Stat label="Region" value={region} hint={p.display_currency ? `Prices in ${p.display_currency}` : undefined} />
        <Stat label="Country" value={p.country || '—'} />
        <Stat label="Language" value={p.preferred_language || '—'} />
        <Stat label="Time zone" value={p.notification_timezone || '—'} />
        <Stat label="Age" value={p.age ?? '—'} />
        <Stat label="Gender" value={p.gender || '—'} />
        {p.contact_number !== undefined && <Stat label="Phone" value={p.contact_number || '—'} />}
        <Stat label="Finished setup" value={p.onboarding_completed ? 'Yes' : 'No'} hint={p.onboarding_completed_at ? dateTime(p.onboarding_completed_at) : undefined} />
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Notifications for: {markets.length ? markets.map((m) => MARKET[m] ?? m).join(', ') : 'no markets'}</p>
    </Panel>
  );
}

function Suspension({ user, detail, busy, act, confirm, canChange }: SectionProps & { canChange: boolean }) {
  const ban = detail.ban && (!detail.ban.expires_at || new Date(detail.ban.expires_at).getTime() > Date.now()) ? detail.ban : null;
  if (!ban && !canChange) return null;

  const suspend = async () => {
    const reason = await confirm({
      title: 'Suspend this account?', confirmLabel: 'Suspend', destructive: true,
      description: `${user.email} is signed out and cannot use the app until someone restores the account.`,
      input: { label: 'Reason (the user can see it)', placeholder: 'For example: several accounts used to collect rewards' },
    });
    if (reason === null) return;
    await act('Account suspended', async () => { await adminFunction('admin-user-ban', { action: 'ban', user_id: user.id, reason: reason || null }); }, 'Not suspended');
  };
  const restore = async () => {
    if (await confirm({ title: 'Restore this account?', description: `${user.email} can sign in again at once.`, confirmLabel: 'Restore' }) === null) return;
    await act('Account restored', async () => { await adminFunction('admin-user-ban', { action: 'unban', user_id: user.id }); }, 'Not restored');
  };

  if (!ban) {
    return <Button variant="outline" disabled={busy} className="w-full text-destructive" onClick={suspend}><Ban className="h-4 w-4" /> Suspend account</Button>;
  }
  const signals = Object.entries(ban.detection_signals ?? {});
  return (
    <Panel icon={AlertTriangle} title={ban.auto_banned ? 'Suspended automatically' : 'Suspended'} danger badge={<Badge variant="outline">{BAN_SOURCE[ban.ban_source ?? 'manual'] ?? ban.ban_source}</Badge>}>
      <p className="text-sm">{ban.reason || 'No reason given.'}</p>
      <p className="mt-1 text-xs text-muted-foreground">{ban.expires_at ? `Ends ${dateTime(ban.expires_at)}` : 'No end date'}</p>
      {signals.length > 0 && <dl className="mt-2 rounded border border-border/50 p-2 text-[11px]">{signals.map(([key, value]) => <div key={key} className="flex justify-between gap-3"><dt className="text-muted-foreground">{key.replace(/_/g, ' ')}</dt><dd className="break-all text-right">{String(value)}</dd></div>)}</dl>}
      {canChange && <Button size="sm" variant="outline" disabled={busy} className="mt-3 w-full" onClick={restore}><ShieldCheck className="h-4 w-4" /> Restore account</Button>}
    </Panel>
  );
}

function Plan({ user, detail, busy, act, confirm }: SectionProps) {
  const [amount, setAmount] = useState('30');
  const [unit, setUnit] = useState<'days' | 'months'>('days');
  const current = detail.subscription?.plan === 'free' || !detail.subscription?.plan ? 'starter' : detail.subscription.plan;
  const end = detail.subscription?.billing_cycle_end;
  const expiry = planExpiry(end);
  const store = STORE[detail.entitlement?.source ?? ''];
  const storeActive = !!store && isPaid(current) && (!end || new Date(end).getTime() > Date.now());
  const days = Math.round(Number(amount)) * (unit === 'months' ? 30 : 1);
  const validDays = Number.isFinite(days) && days >= 1 && days <= 3650;

  const change = async (plan: string) => {
    const paid = plan !== 'starter';
    const answer = await confirm({
      title: paid ? `Give ${planLabel(plan)} for ${days} days?` : 'Move to the Free plan?',
      confirmLabel: paid ? `Give ${planLabel(plan)}` : 'Move to Free',
      destructive: !paid,
      description: <>
        {paid ? `${user.email} gets a new period from today with full monthly credits.` : `${user.email} loses paid features and plan credits at once.`}
        {storeActive && <strong className="mt-2 block text-warning">This person pays through {store}. That subscription keeps charging and can set the plan back. Ask them to cancel it there first.</strong>}
      </>,
    });
    if (answer === null) return;
    await act('Plan changed', async () => { await adminRpc('admin_set_plan', { _user_id: user.id, _plan: plan, _duration_days: paid ? days : 30 }); return `${planLabel(plan)} for ${user.email}`; }, 'Plan not changed');
  };

  return (
    <Panel icon={Crown} title="Plan" badge={<Badge variant="outline">{planLabel(current)}</Badge>}>
      <Hint>
        {isPaid(current) ? <>{end ? `Runs until ${dateTime(end)}` : 'No end date'}{expiry && end && <span className={cn('ml-1', expiry.className)}>({expiry.label.toLowerCase()})</span>}{store ? `, paid through ${store}.` : ', given by an admin.'}</> : 'No paid plan.'}
      </Hint>
      <Label htmlFor="plan-length" className="text-xs">Length of a new paid plan</Label>
      <div className="mb-3 mt-1 flex gap-2">
        <Input id="plan-length" type="number" inputMode="numeric" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={!validDays} className="min-w-0 flex-1" />
        {(['days', 'months'] as const).map((u) => <Button key={u} size="sm" variant={unit === u ? 'secondary' : 'outline'} aria-pressed={unit === u} onClick={() => setUnit(u)}>{u}</Button>)}
      </div>
      {!validDays && <p role="alert" className="mb-2 text-xs text-destructive">Enter 1 to 3650 days.</p>}
      <div className="grid grid-cols-2 gap-2">
        {PLANS.map((plan) => (
          <Button key={plan} size="sm" variant={current === plan ? 'secondary' : 'outline'} disabled={busy || (plan === 'starter' ? current === 'starter' : !validDays)} onClick={() => change(plan)}>
            {planLabel(plan)}{current === plan ? ' (now)' : ''}
          </Button>
        ))}
      </div>
    </Panel>
  );
}

function Credits({ user, detail, busy, act, confirm }: SectionProps) {
  const b = detail.credit_balance ?? {};
  const bonusActive = !b.bonus_expires_at || new Date(b.bonus_expires_at).getTime() > Date.now();
  const now = { daily: b.daily_credits ?? 0, monthly: b.monthly_credits ?? 0, bonus: bonusActive ? b.bonus_credits ?? 0 : 0, purchased: b.topup_credits ?? 0 };
  const keys = ['daily', 'monthly', 'bonus', 'purchased'] as const;
  const [edits, setEdits] = useState<Partial<Record<typeof keys[number], string>>>({});
  const next = Object.fromEntries(keys.map((k) => [k, edits[k] === undefined ? now[k] : Math.max(0, Math.floor(Number(edits[k]) || 0))])) as typeof now;
  const changed = keys.filter((k) => next[k] !== now[k]);

  const save = async () => {
    const answer = await confirm({
      title: 'Change these credits?', confirmLabel: 'Save credits', destructive: changed.some((k) => next[k] < now[k]),
      description: changed.map((k) => `${k}: ${now[k]} to ${next[k]}`).join(', '),
    });
    if (answer === null) return;
    if (await act('Credits saved', async () => { await adminRpc('admin_set_credits', { _user_id: user.id, _daily: next.daily, _monthly: next.monthly, _bonus: next.bonus, _purchased: next.purchased }); }, 'Credits not saved')) setEdits({});
  };
  return (
    <Panel icon={CreditCard} title="Credits">
      <div className="grid grid-cols-2 gap-2">
        {keys.map((k) => (
          <label key={k} className="block text-xs text-muted-foreground">
            <span className="first-letter:uppercase inline-block">{k === 'purchased' ? 'bought' : k}</span>
            <Input type="number" inputMode="numeric" min={0} value={edits[k] ?? String(now[k])} onChange={(e) => setEdits((v) => ({ ...v, [k]: e.target.value }))} className="mt-1 text-foreground" />
          </label>
        ))}
      </div>
      <Button size="sm" className="mt-3 w-full" disabled={busy || changed.length === 0} onClick={save}>Save credits</Button>
    </Panel>
  );
}

function BonusCash({ user, busy, act, confirm }: SectionProps) {
  const { user: me } = useAuth();
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const value = Math.trunc(Number(amount));
  const valid = Number.isFinite(value) && value !== 0;
  const submit = async () => {
    const text = `${value > 0 ? 'Add' : 'Take'} ₹${number(Math.abs(value))}`;
    if (await confirm({ title: `${text}?`, description: `${value > 0 ? 'Goes to' : 'Comes from'} the practice wallet of ${user.email}. No real money moves.`, confirmLabel: text, destructive: value < 0 }) === null) return;
    const ok = await act('Practice cash changed', async () => {
      const result = await adminRpc<{ new_balance?: number }>('admin_add_bonus_cash', { _user_id: user.id, _market: 'stock', _amount: value, _note: note.trim() || null });
      const balance = Number(result?.new_balance);
      if (!Number.isFinite(balance)) return;
      if (me?.id === user.id) window.dispatchEvent(new CustomEvent('portfolio-balance-updated', { detail: { balance } }));
      return `New balance ₹${number(balance)}`;
    }, 'Practice cash not changed');
    if (ok) { setAmount(''); setNote(''); }
  };
  return (
    <Panel icon={Wallet} title="Practice cash">
      <Hint>Adds to the wallet shared by stocks and crypto. Use a minus sign to take cash away.</Hint>
      <div className="space-y-2">
        <Input type="number" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Amount in ₹" aria-label="Amount in rupees" />
        <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Note for the audit log (optional)" aria-label="Note for the audit log" />
        <Button size="sm" className="w-full" disabled={busy || !valid} onClick={submit}>{valid ? `${value > 0 ? 'Add' : 'Take'} ₹${number(Math.abs(value))}` : 'Enter an amount'}</Button>
      </div>
    </Panel>
  );
}

function Message({ user, busy, act }: SectionProps) {
  const empty = { title: '', body: '', link: '' };
  const [form, setForm] = useState(empty);
  const link = form.link.trim();
  const badLink = !!link && !/^(\/|https:\/\/)/.test(link);
  const send = async () => {
    const ok = await act('Message sent', async () => {
      const result = await adminFunction<{ sent?: number }>('send-push', {
        user_ids: [user.id], title: form.title.trim(), body: form.body.trim(), data: { source: 'admin', ...(link && { deep_link: link }) },
        category: 'announcement', ignore_quiet_hours: true, ignore_daily_cap: true,
      });
      return result?.sent ? `Saved to the inbox and pushed to ${result.sent} device(s).` : 'Saved to the inbox. No device received a push.';
    }, 'Message not sent');
    if (ok) setForm(empty);
  };
  return (
    <Panel icon={Bell} title="Send a message">
      <Hint>Goes only to this user, as a push and in their inbox, even during quiet hours.</Hint>
      <div className="space-y-2">
        <Input placeholder="Title" aria-label="Title" value={form.title} maxLength={80} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        <Textarea placeholder="Message" aria-label="Message" value={form.body} maxLength={300} rows={3} onChange={(e) => setForm({ ...form, body: e.target.value })} />
        <Input placeholder="Page to open, for example /credits (optional)" aria-label="Page to open" value={form.link} aria-invalid={badLink} onChange={(e) => setForm({ ...form, link: e.target.value })} />
        {badLink && <p role="alert" className="text-xs text-destructive">Start with / or https://</p>}
        <Button size="sm" className="w-full" disabled={busy || !form.title.trim() || !form.body.trim() || badLink} onClick={send}><Send className="h-4 w-4" /> Send message</Button>
      </div>
    </Panel>
  );
}

function Password({ user, detail, busy, act, confirm }: SectionProps) {
  const { isSuperAdmin } = useAdminRole();
  const [password, setPassword] = useState('');
  if (detail.roles?.length && !isSuperAdmin) return null; // the server refuses this too
  const generate = () => {
    const letters = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    setPassword(Array.from(crypto.getRandomValues(new Uint32Array(16)), (n) => letters[n % letters.length]).join(''));
  };
  const copy = () => navigator.clipboard.writeText(password).then(() => toast({ title: 'Password copied' }), () => toast({ title: 'Copy failed. Select the text instead.', variant: 'destructive' }));
  const save = async () => {
    if (await confirm({ title: 'Replace the password?', description: `The old password of ${user.email} stops working at once.`, confirmLabel: 'Replace password', destructive: true }) === null) return;
    if (await act('Password replaced', async () => { await adminFunction('admin-reset-password', { user_id: user.id, mode: 'set_password', new_password: password }); return 'Give it to the user in a safe way.'; }, 'Password not replaced')) setPassword('');
  };
  return (
    <Panel icon={KeyRound} title="Password">
      <Hint>Email a reset link, or set a temporary password yourself.</Hint>
      <Button size="sm" className="w-full" disabled={busy} onClick={() => act('Reset link sent', async () => { await adminFunction('admin-reset-password', { user_id: user.id, mode: 'send_email' }); }, 'Reset link not sent')}><Mail className="h-4 w-4" /> Email a reset link</Button>
      <div className="mt-3 flex gap-2">
        <Input value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Temporary password" aria-label="Temporary password" autoComplete="off" maxLength={72} className="min-w-0 flex-1 font-mono" />
        {password ? <Button size="icon" variant="outline" onClick={copy} aria-label="Copy password"><Copy className="h-4 w-4" /></Button> : <Button size="sm" variant="outline" onClick={generate}>Generate</Button>}
      </div>
      <Button size="sm" variant="outline" className="mt-2 w-full" disabled={busy || password.length < 8} onClick={save}>{password && password.length < 8 ? 'Use at least 8 characters' : 'Set this password'}</Button>
    </Panel>
  );
}

function Tester({ user, busy, act, confirm }: SectionProps) {
  const [state, setState] = useState<{ on: boolean; note: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const load = useCallback(async () => {
    const { data, error: failed } = await supabase.from('purchase_testers').select('note').eq('user_id', user.id).maybeSingle();
    if (failed) { setError(errorMessage(failed)); return; }
    setError(null);
    setState({ on: !!data, note: data?.note ?? '' });
  }, [user.id]);
  useEffect(() => { void load(); }, [load]);
  const toggle = async (on: boolean) => {
    if (on && await confirm({ title: 'Mark as a purchase tester?', description: 'All past and future purchases of this user count as tests and leave the revenue numbers.', confirmLabel: 'Mark as tester' }) === null) return;
    if (await act(on ? 'Marked as tester' : 'No longer a tester', async () => {
      await adminRpc('admin_set_tester', { _user_id: user.id, _is_tester: on, _note: on ? note.trim() || null : null });
      return on ? 'Past purchases now count as tests.' : 'New purchases count as real. Past ones stay marked as tests.';
    }, 'Not changed')) await load();
  };
  return (
    <Panel icon={FlaskConical} title="Purchase tester" badge={state?.on && <Badge variant="outline" className="border-warning/40 text-warning">Tester</Badge>}>
      <AdminError message={error} onRetry={load} />
      {!error && !state && <Loader2 className="mx-auto h-4 w-4 animate-spin text-muted-foreground" aria-label="Loading" />}
      {state && !error && (state.on ? <>
        <Hint>{state.note || 'Purchases by this user are left out of revenue.'}</Hint>
        <Button size="sm" variant="outline" className="w-full" disabled={busy} onClick={() => toggle(false)}>Stop marking as tester</Button>
      </> : <>
        <Hint>Purchases by testers are left out of revenue.</Hint>
        <Input placeholder="Note (optional)" aria-label="Note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} className="mb-2" />
        <Button size="sm" variant="outline" className="w-full" disabled={busy} onClick={() => toggle(true)}>Mark as tester</Button>
      </>)}
    </Panel>
  );
}

function Roles({ user, detail, busy, act, confirm }: SectionProps) {
  const roles = detail.roles ?? [];
  const toggle = async (role: typeof ROLE_INFO[number], give: boolean) => {
    if (await confirm({
      title: give ? `Make ${user.email} a ${role.label.toLowerCase()}?` : `Remove the ${role.label.toLowerCase()} role?`,
      description: give ? `This role covers: ${role.description.toLowerCase()}.` : `${user.email} loses this access at once.`,
      confirmLabel: give ? 'Give role' : 'Remove role', destructive: !give || role.key === 'super_admin',
    }) === null) return;
    await act(give ? 'Role given' : 'Role removed', async () => { await adminRpc(give ? 'admin_assign_role' : 'admin_revoke_role', { _user_id: user.id, _role: role.key }); return `${role.label}: ${user.email}`; }, 'Role not changed');
  };
  return (
    <Panel icon={ShieldPlus} title="Staff roles">
      <ul className="divide-y divide-border/50">
        {ROLE_INFO.map((role) => {
          const active = roles.includes(role.key);
          return (
            <li key={role.key} className="flex items-center justify-between gap-3 py-1.5">
              <div className="min-w-0"><div className="text-xs font-medium">{role.label}{active && <span className="ml-2 text-gain">Active</span>}</div><div className="text-[11px] text-muted-foreground">{role.description}</div></div>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => toggle(role, !active)} aria-label={`${active ? 'Remove' : 'Give'} ${role.label}`}>{active ? 'Remove' : 'Give'}</Button>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function Danger({ user, detail, busy, act, confirm, onDeleted }: SectionProps & { onDeleted: () => void }) {
  const { user: me } = useAuth();
  const [deleting, setDeleting] = useState(false);
  const store = ['google_play', 'apple_app_store'].includes(detail.entitlement?.source ?? '') && isPaid(detail.subscription?.plan) ? STORE[detail.entitlement!.source!] : null;
  const reset = async () => {
    if (await confirm({
      title: 'Reset this practice portfolio?', confirmLabel: 'Reset portfolio', destructive: true, typeToConfirm: 'RESET',
      description: `Deletes every stock and crypto trade, position and waiting order of ${user.email} and puts the wallet back to its starting balance. SIPs and F&O practice are not touched. This cannot be undone.`,
    }) === null) return;
    await act('Portfolio reset', async () => {
      const r = await adminRpc<{ trades_deleted?: number; positions_deleted?: number; orders_deleted?: number }>('admin_reset_portfolio', { _user_id: user.id });
      return `Removed ${number(r?.trades_deleted)} trades, ${number(r?.positions_deleted)} positions and ${number(r?.orders_deleted)} orders.`;
    }, 'Portfolio not reset');
  };
  const remove = async () => {
    const reason = await confirm({
      title: 'Delete this account for good?', confirmLabel: 'Delete account', destructive: true, typeToConfirm: user.email,
      description: <>
        Removes the sign-in, profile, portfolio, journal, credits and settings. A website subscription is cancelled. Payment records stay for the books. This cannot be undone.
        {store && <strong className="mt-2 block text-warning">The subscription in {store} is not cancelled by this. Only the user can cancel it there.</strong>}
      </>,
    });
    if (reason === null) return;
    setDeleting(true);
    try {
      await adminFunction('admin-user-delete', { user_id: user.id });
      toast({ title: 'Account deleted', description: user.email });
      onDeleted();
    } catch (e) {
      toast({ title: 'Account not deleted', description: errorMessage(e), variant: 'destructive' });
      setDeleting(false);
    }
  };
  return (
    <Panel icon={ShieldOff} title="Cannot be undone" danger>
      <div className="space-y-2">
        <Button size="sm" variant="outline" disabled={busy || deleting} className="w-full" onClick={reset}><RotateCcw className="h-4 w-4" /> Reset practice portfolio</Button>
        {me?.id !== user.id && <Button size="sm" variant="destructive" disabled={busy || deleting} className="w-full" onClick={remove}>{deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} Delete account</Button>}
      </div>
    </Panel>
  );
}
