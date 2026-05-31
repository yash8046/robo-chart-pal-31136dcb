import { useState, useEffect } from 'react';
import { ArrowLeft, Globe, Bell, Check, AlertTriangle, Clock } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useUserRegion, type NotificationMarket, type UserRegion } from '@/hooks/useUserRegion';
import { supabase } from '@/integrations/supabase/client';
import DesktopLayout from '@/components/DesktopLayout';
import TopBar from '@/components/TopBar';
import NotificationSettings from '@/components/NotificationSettings';
import { Switch } from '@/components/ui/switch';
import { toast } from 'sonner';
import { getUsdToInrRate } from '@/lib/exchangeRate';

// Fixed cron-driven schedules (UTC hours/minutes). Mirrors supabase cron jobs.
// Display only — these are not user-configurable.
const MARKET_SCHEDULES: Record<NotificationMarket, { label: string; utc: [number, number] }[]> = {
  IN_STOCKS: [
    { label: 'Opening bell',   utc: [4, 0] },   // 09:30 IST
    { label: 'Closing bell',   utc: [10, 0] },  // 15:30 IST
    { label: 'Top movers',     utc: [6, 30] },  // 12:00 IST
    { label: 'Evening recap',  utc: [15, 30] }, // 21:00 IST
  ],
  US_STOCKS: [
    { label: 'Opening bell',   utc: [13, 30] }, // 09:30 ET
    { label: 'Closing bell',   utc: [17, 30] }, // 13:30 ET (pre-close)
  ],
  CRYPTO: [
    { label: 'Movers (AM)',    utc: [5, 30] },
    { label: 'Movers (Mid)',   utc: [11, 30] },
    { label: 'Movers (PM)',    utc: [13, 30] },
  ],
};

function formatUtcInTz(h: number, m: number, tz: string): string {
  try {
    const d = new Date(Date.UTC(2025, 0, 6, h, m)); // a Monday
    return new Intl.DateTimeFormat('en-US', {
      hour: 'numeric', minute: '2-digit', hour12: true, timeZone: tz,
    }).format(d);
  } catch {
    return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')} UTC`;
  }
}


const MARKETS: { value: NotificationMarket; label: string; emoji: string }[] = [
  { value: 'IN_STOCKS', label: 'Indian Stocks', emoji: '🇮🇳' },
  { value: 'US_STOCKS', label: 'US Stocks',     emoji: '🇺🇸' },
  { value: 'CRYPTO',    label: 'Crypto',        emoji: '₿' },
];

const TIMEZONES = [
  'Asia/Kolkata', 'America/New_York', 'America/Los_Angeles',
  'Europe/London', 'Asia/Singapore', 'Asia/Dubai', 'Australia/Sydney',
];

export default function SettingsPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const region = useUserRegion();
  const [confirmSwitch, setConfirmSwitch] = useState<UserRegion | null>(null);
  const [switching, setSwitching] = useState(false);
  const [previewRate, setPreviewRate] = useState<number | null>(null);
  const [prefs, setPrefs] = useState<Record<string, boolean>>({});

  // Load live FX rate whenever the confirm modal opens so the warning shows
  // the actual converted amount the user will receive.
  useEffect(() => {
    if (!confirmSwitch) { setPreviewRate(null); return; }
    let cancelled = false;
    getUsdToInrRate().then((r) => { if (!cancelled) setPreviewRate(r); }).catch(() => {});
    return () => { cancelled = true; };
  }, [confirmSwitch]);

  useEffect(() => {
    if (!user) return;
    (async () => {
      const { data } = await (supabase as any)
        .from('notification_preferences')
        .select('*')
        .eq('user_id', user.id)
        .maybeSingle();
      if (data) setPrefs(data);
    })();
  }, [user]);

  const updatePref = async (key: string, value: any) => {
    if (!user) return;
    setPrefs((p) => ({ ...p, [key]: value }));
    await (supabase as any)
      .from('notification_preferences')
      .upsert({ user_id: user.id, [key]: value }, { onConflict: 'user_id' });
  };


  const toggleMarket = async (m: NotificationMarket) => {
    const next = region.notification_markets.includes(m)
      ? region.notification_markets.filter(x => x !== m)
      : [...region.notification_markets, m];
    await region.update({ notification_markets: next });
  };

  const switchRegion = async (next: UserRegion) => {
    if (!user) return;
    setSwitching(true);
    try {
      const newCurrency: 'INR' | 'USD' = next === 'GLOBAL' ? 'USD' : 'INR';
      const rate = await getUsdToInrRate();

      // 1. Pull current portfolio_balance rows so we can convert in place.
      const { data: rows } = await (supabase as any)
        .from('portfolio_balance')
        .select('market, balance, initial_balance, currency')
        .eq('user_id', user.id);

      // 2. Convert each row to the new currency using the live rate.
      if (Array.isArray(rows) && rows.length > 0) {
        const updates = rows
          .filter((r: any) => r.currency !== newCurrency)
          .map((r: any) => {
            const factor = r.currency === 'USD' && newCurrency === 'INR' ? rate
              : r.currency === 'INR' && newCurrency === 'USD' ? 1 / rate
              : 1;
            return {
              user_id: user.id,
              market: r.market,
              balance: Number((r.balance * factor).toFixed(2)),
              initial_balance: Number((r.initial_balance * factor).toFixed(2)),
              currency: newCurrency,
            };
          });
        if (updates.length > 0) {
          await (supabase as any)
            .from('portfolio_balance')
            .upsert(updates, { onConflict: 'user_id,market' });
        }
      }

      // 3. Persist the new region/currency.
      await region.update({
        user_region: next,
        display_currency: newCurrency,
      });

      toast.success(
        next === 'GLOBAL'
          ? `Switched to Global ($). Balance converted at ₹${rate.toFixed(2)}/$`
          : `Switched to Indian (₹). Balance converted at ₹${rate.toFixed(2)}/$`
      );
      setConfirmSwitch(null);
    } catch (e) {
      console.warn('Region switch failed', e);
      toast.error('Could not switch region. Please try again.');
    } finally {
      setSwitching(false);
    }
  };

  const CATEGORIES: { key: string; label: string; desc: string }[] = [
    { key: 'market_open',       label: 'Market open reminder',     desc: 'Heads-up at session start' },
    { key: 'market_close',      label: 'Market close reminder',    desc: 'Heads-up before session ends' },
    { key: 'daily_summary',     label: 'Daily market summary',     desc: 'End-of-day recap' },
    { key: 'watchlist_alerts',  label: 'Watchlist alerts',         desc: 'Big moves in your watchlist' },
    { key: 'limit_filled',      label: 'Limit order filled',       desc: 'When your limit order executes' },
    { key: 'stop_loss_hit',     label: 'Stop loss triggered',      desc: 'When SL is hit' },
    { key: 'take_profit_hit',   label: 'Take profit triggered',    desc: 'When TP is hit' },
    { key: 'ai_insights',       label: 'AI Insights',              desc: 'New AI insights for your watchlist' },
    { key: 'breaking_news',     label: 'Breaking news',            desc: 'Major market-moving headlines' },
    { key: 'major_price_moves', label: 'Major price movement',     desc: 'Anything moving >5% in your markets' },
  ];

  return (
    <DesktopLayout>
      <div className="flex h-[100dvh] flex-col overflow-hidden bg-background">
        <div className="md:hidden"><TopBar /></div>
        <div className="flex items-center gap-3 border-b border-border/30 px-4 py-3">
          <button onClick={() => navigate(-1)} className="grid h-10 w-10 place-items-center rounded-2xl bg-card/60 active:scale-95">
            <ArrowLeft className="h-5 w-5 text-muted-foreground" />
          </button>
          <h1 className="text-lg font-black text-foreground">Settings</h1>
        </div>

        <main className="flex-1 overflow-y-auto pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))]">

          {/* ─── Account Region ─── */}
          <section className="px-4 pt-5">
            <div className="flex items-center gap-2 mb-3">
              <Globe className="w-4 h-4 text-primary" />
              <h2 className="text-[11px] font-black uppercase tracking-wider text-foreground">Account Region</h2>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {([
                { v: 'INDIA',  emoji: '🇮🇳', title: 'Indian',  bal: '₹1,00,00,000', curr: '₹ INR' },
                { v: 'GLOBAL', emoji: '🌍', title: 'Global',  bal: '$100,000',  curr: '$ USD' },
              ] as const).map(opt => {
                const active = region.user_region === opt.v;
                return (
                  <button
                    key={opt.v}
                    onClick={() => !active && setConfirmSwitch(opt.v)}
                    className={`p-3.5 rounded-2xl border-2 text-left transition-all active:scale-[0.98] ${
                      active ? 'border-primary bg-primary/10' : 'border-border/30 bg-card/40'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xl">{opt.emoji}</span>
                      {active && <span className="px-1.5 py-0.5 rounded-md bg-primary/20 text-primary text-[8px] font-extrabold">CURRENT</span>}
                    </div>
                    <p className="text-sm font-bold text-foreground mt-2">{opt.title}</p>
                    <p className="text-[10px] text-muted-foreground/70 font-mono mt-0.5">{opt.bal}</p>
                    <p className="text-[9px] text-muted-foreground/50 mt-0.5">{opt.curr}</p>
                  </button>
                );
              })}
            </div>
            <p className="text-[10px] text-muted-foreground/60 mt-2 px-1">
              Switching regions changes display currency only. Existing balances and trade history are preserved.
            </p>
          </section>

          {/* ─── Notification Markets ─── */}
          <section className="px-4 pt-6">
            <div className="flex items-center gap-2 mb-3">
              <Bell className="w-4 h-4 text-primary" />
              <h2 className="text-[11px] font-black uppercase tracking-wider text-foreground">Markets & Notifications</h2>
            </div>

            <div className="rounded-2xl p-4 space-y-3" style={{
              background: 'linear-gradient(135deg, rgba(20,30,48,0.9) 0%, rgba(10,15,25,0.95) 100%)',
              border: '1px solid rgba(255,255,255,0.06)',
            }}>
              <p className="text-[11px] font-bold text-foreground">Notify me about</p>
              <div className="space-y-2">
                {MARKETS.map(m => {
                  const active = region.notification_markets.includes(m.value);
                  return (
                    <button
                      key={m.value}
                      onClick={() => toggleMarket(m.value)}
                      className={`w-full p-3 rounded-xl border flex items-center gap-3 active:scale-[0.98] transition-all ${
                        active ? 'border-primary/50 bg-primary/10' : 'border-border/30 bg-card/30'
                      }`}
                    >
                      <span className="text-lg">{m.emoji}</span>
                      <span className="flex-1 text-left text-xs font-bold text-foreground">{m.label}</span>
                      <div className={`w-5 h-5 rounded-md border-2 grid place-items-center ${
                        active ? 'bg-primary border-primary' : 'border-border/50'
                      }`}>
                        {active && <Check className="w-3.5 h-3.5 text-primary-foreground" />}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Per-market schedule — read-only, driven by server cron */}
              {region.notification_markets.length > 0 && (
                <div className="pt-3 mt-1 border-t border-border/15 space-y-3">
                  <p className="text-[11px] font-bold text-foreground flex items-center gap-1.5">
                    <Clock className="w-3 h-3" /> Notification schedule
                  </p>
                  <p className="text-[9px] text-muted-foreground/60 -mt-1.5">
                    Sent automatically at these times in your timezone.
                  </p>
                  {region.notification_markets.map(m => {
                    const meta = MARKETS.find(x => x.value === m)!;
                    const slots = MARKET_SCHEDULES[m] || [];
                    return (
                      <div key={m} className="rounded-xl bg-background/40 border border-border/20 p-2.5">
                        <p className="text-[11px] font-bold text-foreground mb-1.5">
                          {meta.emoji} {meta.label}
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {slots.map((s, i) => (
                            <div key={i} className="flex items-center gap-1 px-2 py-1 rounded-md bg-primary/10 border border-primary/20">
                              <span className="text-[9px] font-semibold text-primary">{s.label}</span>
                              <span className="text-[9px] font-mono text-foreground/80">
                                {formatUtcInTz(s.utc[0], s.utc[1], region.notification_timezone || 'Asia/Kolkata')}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}


              {/* Timezone */}
              <div className="pt-2 mt-2 border-t border-border/15 flex items-center justify-between">
                <span className="text-[11px] font-bold text-foreground">Timezone</span>
                <select
                  value={region.notification_timezone}
                  onChange={(e) => region.update({ notification_timezone: e.target.value })}
                  className="text-[11px] bg-background/60 border border-border/30 rounded-md px-2 py-1 text-foreground"
                >
                  {TIMEZONES.map(tz => <option key={tz} value={tz}>{tz}</option>)}
                </select>
              </div>
            </div>
          </section>

          {/* ─── Notification Categories ─── */}
          <section className="px-4 pt-6">
            <div className="rounded-2xl p-4 space-y-2.5" style={{
              background: 'linear-gradient(135deg, rgba(20,30,48,0.9) 0%, rgba(10,15,25,0.95) 100%)',
              border: '1px solid rgba(255,255,255,0.06)',
            }}>
              <p className="text-[11px] font-bold text-foreground mb-1">Notification types</p>
              {CATEGORIES.map(c => (
                <div key={c.key} className="flex items-center justify-between gap-3 py-1">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-foreground">{c.label}</p>
                    <p className="text-[9px] text-muted-foreground/60 leading-snug">{c.desc}</p>
                  </div>
                  <Switch
                    checked={!!prefs[c.key]}
                    onCheckedChange={(v) => updatePref(c.key, v)}
                  />

                </div>
              ))}
            </div>
          </section>

          {/* Push & quiet hours (existing component) */}
          <section className="pt-6">
            <NotificationSettings />
          </section>
        </main>

        {/* Confirm switch modal */}
        {confirmSwitch && (
          <div className="fixed inset-0 z-[400] grid place-items-center p-4 bg-black/60" onClick={() => !switching && setConfirmSwitch(null)}>
            <div className="w-full max-w-sm glass-card-strong rounded-3xl p-5 border border-border/40" onClick={e => e.stopPropagation()}>
              <div className="flex items-start gap-3">
                <div className="shrink-0 w-10 h-10 rounded-xl bg-warning/15 grid place-items-center">
                  <AlertTriangle className="w-5 h-5 text-warning" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-foreground">
                    Switch to {confirmSwitch === 'GLOBAL' ? 'Global ($)' : 'Indian (₹)'} mode?
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-1 leading-snug">
                    Your paper-money balance will be <span className="font-bold text-foreground">converted</span> to {confirmSwitch === 'GLOBAL' ? 'USD' : 'INR'} at the current live mid-market exchange rate.
                  </p>
                </div>
              </div>

              {/* Live rate preview */}
              <div className="mt-3 rounded-xl border border-border/30 bg-card/40 p-3">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-muted-foreground">Live FX rate</span>
                  <span className="font-mono font-bold text-foreground">
                    {previewRate ? `1 USD = ₹${previewRate.toFixed(2)}` : 'Loading…'}
                  </span>
                </div>
                <div className="mt-2 pt-2 border-t border-border/15 flex items-center justify-between text-[11px]">
                  <span className="text-muted-foreground">Rate refreshes</span>
                  <span className="font-mono text-foreground/80">every 60s</span>
                </div>
              </div>

              {/* Warning bullets */}
              <ul className="mt-3 space-y-1.5 text-[10.5px] text-muted-foreground/90 leading-snug">
                <li className="flex gap-1.5"><span className="text-warning">•</span><span>Open positions stay open — their P&amp;L will re-quote in the new currency.</span></li>
                <li className="flex gap-1.5"><span className="text-warning">•</span><span>Past trade history remains in its original currency for accuracy.</span></li>
                <li className="flex gap-1.5"><span className="text-warning">•</span><span>FX rates fluctuate — the converted balance is a snapshot at switch time.</span></li>
              </ul>

              <div className="flex gap-2 mt-4">
                <button
                  disabled={switching}
                  onClick={() => setConfirmSwitch(null)}
                  className="flex-1 py-2.5 rounded-xl bg-card/40 border border-border/30 text-xs font-bold text-foreground active:scale-[0.98] disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  disabled={switching || !previewRate}
                  onClick={() => switchRegion(confirmSwitch)}
                  className="flex-[2] py-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold active:scale-[0.98] disabled:opacity-60"
                >
                  {switching ? 'Converting…' : `Convert & Switch`}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </DesktopLayout>
  );
}
      </div>
    </DesktopLayout>
  );
}
