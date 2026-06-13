import { useState, useEffect } from 'react';
import { ArrowLeft, Globe, AlertTriangle } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useUserRegion, type UserRegion } from '@/hooks/useUserRegion';
import { supabase } from '@/integrations/supabase/client';
import DesktopLayout from '@/components/DesktopLayout';
import TopBar from '@/components/TopBar';
import NotificationSettings from '@/components/NotificationSettings';
import NotificationsMarketsSection from '@/components/settings/NotificationsMarketsSection';
import ProfileSettingsSection from '@/components/settings/ProfileSettingsSection';

import { Switch } from '@/components/ui/switch';
import { toast } from 'sonner';
import { getUsdToInrRate } from '@/lib/exchangeRate';

export default function SettingsPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const region = useUserRegion();
  const [confirmSwitch, setConfirmSwitch] = useState<UserRegion | null>(null);
  const [switching, setSwitching] = useState(false);
  const [previewRate, setPreviewRate] = useState<number | null>(null);
  const [cashBalance, setCashBalance] = useState<number | null>(null);
  const [prefs, setPrefs] = useState<Record<string, boolean>>({});

  // Load live FX rate + current balances whenever the confirm modal opens so
  // we can preview the post-switch cash available to the user.
  useEffect(() => {
    if (!confirmSwitch || !user) { setPreviewRate(null); setCashBalance(null); return; }
    let cancelled = false;
    getUsdToInrRate().then((r) => { if (!cancelled) setPreviewRate(r); }).catch(() => {});
    (async () => {
      const { data } = await (supabase as any)
        .from('portfolio_balance')
        .select('balance')
        .eq('user_id', user.id)
        .eq('market', 'stock')
        .maybeSingle();
      if (!cancelled) setCashBalance(Number(data?.balance) || 0);
    })();
    return () => { cancelled = true; };
  }, [confirmSwitch, user]);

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

  const switchRegion = async (next: UserRegion) => {
    if (!user) return;
    setSwitching(true);
    try {
      const newCurrency: 'INR' | 'USD' = next === 'GLOBAL' ? 'USD' : 'INR';
      const rate = await getUsdToInrRate();

      // CASH-ONLY FIXED CONVERSION: per product rule, when the user switches
      // account region, only the available cash balance is converted at the
      // fixed reference rate 1 USD = 100 INR. Everything else (positions,
      // trade history, prices) keeps using the live FX rate via formatters.
      //
      // All balances are stored in INR internally and formatters divide by
      // the live rate to render USD. To make the displayed cash reflect the
      // fixed 100:1 ratio, we must rewrite the stored INR value:
      //   INDIA  -> GLOBAL : displayed_usd = stored_inr / 100
      //                      new_stored_inr = (stored_inr / 100) * live_rate
      //   GLOBAL -> INDIA : displayed_usd_before = stored_inr / live_rate
      //                      displayed_inr_after  = displayed_usd_before * 100
      //                      new_stored_inr = stored_inr * 100 / live_rate
      const prev = region.user_region;
      const { data: cashRow } = await (supabase as any)
        .from('portfolio_balance')
        .select('balance')
        .eq('user_id', user.id)
        .eq('market', 'stock')
        .maybeSingle();

      if (cashRow && prev !== next) {
        const cur = Number(cashRow.balance) || 0;
        let nextInr = cur;
        if (prev === 'INDIA' && next === 'GLOBAL') {
          nextInr = (cur / 100) * rate;
        } else if (prev === 'GLOBAL' && next === 'INDIA') {
          nextInr = (cur * 100) / rate;
        }
        await (supabase as any)
          .from('portfolio_balance')
          .update({ balance: nextInr })
          .eq('user_id', user.id)
          .eq('market', 'stock');
        window.dispatchEvent(new CustomEvent('portfolio-balance-updated', { detail: { balance: nextInr } }));
      }

      await region.update({
        user_region: next,
        display_currency: newCurrency,
      });

      // Invalidate cached pricing so Credits page reflects the new region's currency.
      try {
        localStorage.removeItem('algo_pricing_v1');
        localStorage.removeItem('algo_pricing_v2');
      } catch { /* noop */ }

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
    { key: 'limit_filled',      label: 'Limit order filled',       desc: 'When your limit order executes' },
    { key: 'stop_loss_hit',     label: 'Stop loss triggered',      desc: 'When SL is hit' },
    { key: 'take_profit_hit',   label: 'Take profit triggered',    desc: 'When TP is hit' },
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

          {/* ─── Appearance ─── */}
          <ProfileSettingsSection showProfile={false} />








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
              Switching regions converts your available virtual cash at the fixed reference rate. Existing positions and trade history are preserved.
            </p>
          </section>

          {/* ─── Notifications & Markets (timezone-aware) ─── */}
          <NotificationsMarketsSection />

          {/* ─── Notification Categories ─── */}
          <section className="px-4 pt-6">
            <div className="rounded-2xl p-4 space-y-2.5 bg-card border border-border">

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
                    Your paper-money balance will be <span className="font-bold text-foreground">converted</span> to {confirmSwitch === 'GLOBAL' ? 'USD' : 'INR'} at the fixed virtual-funds exchange rate.
                  </p>
                </div>
              </div>

              {/* New cash available preview */}
              <div className="mt-3 rounded-xl border border-border/30 bg-card/40 p-3">
                {cashBalance !== null && (region.user_region !== 'GLOBAL' || confirmSwitch !== 'INDIA' || previewRate) ? (() => {
                  const prev = region.user_region;
                  const toSym = confirmSwitch === 'GLOBAL' ? '$' : '₹';
                  const locale = confirmSwitch === 'GLOBAL' ? 'en-US' : 'en-IN';
                  const fmt = (v: number) => toSym + v.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                  let displayed = cashBalance;
                  if (prev === 'INDIA' && confirmSwitch === 'GLOBAL') displayed = cashBalance / 100;
                  else if (prev === 'GLOBAL' && confirmSwitch === 'INDIA' && previewRate) displayed = (cashBalance / previewRate) * 100;
                  return (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-muted-foreground">New cash available</span>
                        <span className="font-mono font-bold text-foreground">{fmt(displayed)}</span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] pt-2 border-t border-border/15">
                        <span className="text-muted-foreground">Exchange rate</span>
                        <span className="font-mono font-bold text-foreground">1 USD = ₹{previewRate ? previewRate.toFixed(2) : '—'}</span>
                      </div>
                    </div>
                  );
                })() : (
                  <p className="text-[11px] text-muted-foreground">Loading…</p>
                )}
              </div>

              {/* Warning bullets */}
              <ul className="mt-3 space-y-1.5 text-[10.5px] text-muted-foreground/90 leading-snug">
                <li className="flex gap-1.5"><span className="text-warning">•</span><span>Cash is converted at a fixed reference rate of <span className="font-bold text-foreground">1 USD = ₹100</span> (not the live FX rate) to prevent misuse of virtual funds via repeated region switching.</span></li>
                <li className="flex gap-1.5"><span className="text-warning">•</span><span>Open positions stay open — their P&amp;L will re-quote in the new currency at the live market rate.</span></li>
                <li className="flex gap-1.5"><span className="text-warning">•</span><span>Past trade history remains in its original currency for accuracy.</span></li>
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


