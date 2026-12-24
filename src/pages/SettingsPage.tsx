import { useState, useEffect } from 'react';
import { ArrowLeft, Globe, AlertTriangle } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useUserRegion, type UserRegion } from '@/hooks/useUserRegion';
import { supabase } from '@/integrations/supabase/client';
import DesktopLayout from '@/components/DesktopLayout';
import TopBar from '@/components/TopBar';
import NotificationsMarketsSection from '@/components/settings/NotificationsMarketsSection';
import ProfileSettingsSection from '@/components/settings/ProfileSettingsSection';
import DeleteAccountSection from '@/components/settings/DeleteAccountSection';

import { Switch } from '@/components/ui/switch';
import { toast } from 'sonner';
import { getUsdToInrRate, setActiveCurrency } from '@/lib/exchangeRate';
import { useTradingStore } from '@/stores/tradingStore';
import { usesLocalIosPreferences } from '@/lib/iosPrivacy';

export default function SettingsPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const region = useUserRegion();
  const guestMarket = useTradingStore((s) => s.marketRegion);
  const currentRegion: UserRegion = user ? region.user_region : guestMarket === 'US' ? 'GLOBAL' : 'INDIA';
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

  // Cache-first: render the last saved preferences instantly from
  // localStorage, then refresh from the server in the background.
  const PREFS_CACHE_KEY = user ? `settings:notif-prefs:${user.id}` : null;
  useEffect(() => {
    if (!user || !PREFS_CACHE_KEY) return;
    try {
      const cached = localStorage.getItem(PREFS_CACHE_KEY);
      if (cached) setPrefs(JSON.parse(cached));
    } catch {}
    let cancelled = false;
    (async () => {
      const { data } = await (supabase as any)
        .from('notification_preferences')
        .select('*')
        .eq('user_id', user.id)
        .maybeSingle();
      if (!cancelled && data) {
        setPrefs(data);
        try { localStorage.setItem(PREFS_CACHE_KEY, JSON.stringify(data)); } catch {}
      }
    })();
    return () => { cancelled = true; };
    // Keyed on user.id (not the user object) so token refreshes don't
    // re-run the loader and overwrite an in-flight optimistic toggle.
  }, [user?.id]);

  // Map a top-level "Notification type" key to the per-market schedule slots
  // it covers. When the user toggles one of these, cascade the same value to
  // every matching slot across all markets so the behavior is consistent.
  const CATEGORY_SLOT_MAP: Record<string, Partial<Record<'IN' | 'US' | 'CRYPTO', string[]>>> = {
    market_open:     { IN: ['open'], US: ['open'], CRYPTO: ['morning_brief'] },
    market_close:    { IN: ['close'], US: ['close'] },
    daily_summary:   { IN: ['midday', 'eod_summary'], US: ['midday', 'eod_summary'], CRYPTO: ['midday', 'eod_summary'] },
    limit_filled:    { IN: ['limit_executed'], US: ['limit_executed'], CRYPTO: ['limit_executed'] },
    stop_loss_hit:   { IN: ['stop_loss_hit'], US: ['stop_loss_hit'], CRYPTO: ['stop_loss_hit'] },
    take_profit_hit: { IN: ['take_profit_hit'], US: ['take_profit_hit'], CRYPTO: ['take_profit_hit'] },
  };

  const updatePref = async (key: string, value: any) => {
    if (!user) return;
    const slotMap = CATEGORY_SLOT_MAP[key];
    let patch: Record<string, any> = { [key]: value };

    if (slotMap) {
      const currentSchedule = (prefs as any).market_schedule_preferences || {};
      const nextSchedule: Record<string, Record<string, boolean>> = { ...currentSchedule };
      for (const [market, slots] of Object.entries(slotMap)) {
        nextSchedule[market] = { ...(currentSchedule[market] || {}) };
        for (const slot of slots || []) {
          nextSchedule[market][slot] = !!value;
        }
      }
      patch.market_schedule_preferences = nextSchedule;
    }

    const nextPrefs = { ...prefs, ...patch };
    setPrefs(nextPrefs);

    // Send the FULL merged row, not just the patch. On the first ever save
    // for a user, an INSERT with only a single column would leave every
    // other column at its DB default — which then "resets" the user's
    // other toggles on the next load. Persisting the full snapshot keeps
    // every switch in sync with what the UI shows.
    const { user_timezone, ...deliveryPrefs } = nextPrefs;
    await (supabase as any)
      .from('notification_preferences')
      .upsert({ user_id: user.id, ...(usesLocalIosPreferences() ? deliveryPrefs : nextPrefs) }, { onConflict: 'user_id' });

    // Notify the per-market section to re-sync its UI state immediately.
    window.dispatchEvent(new CustomEvent('notification-prefs-updated', { detail: patch }));
  };

  const switchRegion = async (next: UserRegion) => {
    if (!user) {
      // Guests have no profile row: save the choice where GuestRegionPicker does.
      // Balance is stored in INR and shown at the fixed peg, so it stays as is.
      const market = next === 'GLOBAL' ? 'US' : 'IN';
      useTradingStore.getState().setMarketRegion(market);
      setActiveCurrency(next === 'GLOBAL' ? 'USD' : 'INR');
      try { localStorage.setItem('algoinsight_guest_region_chosen', market); } catch { /* noop */ }
      setConfirmSwitch(null);
      return;
    }
    setSwitching(true);
    try {
      const newCurrency: 'INR' | 'USD' = next === 'GLOBAL' ? 'USD' : 'INR';

      // CASH PEG: Cash Available is rendered via formatCashINR which applies
      // a FIXED 1 USD = ₹100 peg directly to the stored INR value. That means
      // the same stored INR (e.g. ₹1 Cr) automatically displays as $100,000
      // in Global mode and ₹1,00,00,000 in India mode — perfectly symmetric
      // in both directions WITHOUT rewriting the stored balance.
      //
      // Previously we rewrote stored balance using the live FX rate, which
      // (a) was redundant given the peg formatter and (b) made the round-trip
      // asymmetric for users who started in Global, because the live rate
      // changes between switches. So we now simply flip the region/currency
      // and leave the stored INR balance untouched. The cash display updates
      // instantly because the formatter reacts to display_currency.
      window.dispatchEvent(new CustomEvent('portfolio-balance-updated'));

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
          <button aria-label="Back" onClick={() => navigate(-1)} className="grid h-10 w-10 place-items-center rounded-2xl bg-card/60 active:scale-95">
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
                const active = currentRegion === opt.v;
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
                      {active && <span className="px-1.5 py-0.5 rounded-md bg-primary/20 text-primary text-[10px] font-extrabold">CURRENT</span>}
                    </div>
                    <p className="text-sm font-bold text-foreground mt-2">{opt.title}</p>
                    <p className="text-[10px] text-muted-foreground/70 font-mono mt-0.5">{opt.bal}</p>
                    <p className="text-[10px] text-muted-foreground/50 mt-0.5">{opt.curr}</p>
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
          {user && <section className="px-4 pt-6">
            <div className="rounded-2xl p-4 space-y-2.5 bg-card border border-border">

              <p className="text-[11px] font-bold text-foreground mb-1">Notification types</p>
              {CATEGORIES.map(c => (
                <div key={c.key} className="flex items-center justify-between gap-3 py-1">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-foreground">{c.label}</p>
                    <p className="text-[10px] text-muted-foreground/60 leading-snug">{c.desc}</p>
                  </div>
                  <Switch
                    aria-label={c.label}
                    checked={!!prefs[c.key]}
                    onCheckedChange={(v) => updatePref(c.key, v)}
                  />

                </div>
              ))}
            </div>
          </section>}

          {/* ─── Account & Data (deletion) ─── */}
          <DeleteAccountSection />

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
                {cashBalance !== null ? (() => {
                  const toSym = confirmSwitch === 'GLOBAL' ? '$' : '₹';
                  const locale = confirmSwitch === 'GLOBAL' ? 'en-US' : 'en-IN';
                  const fmt = (v: number) => toSym + v.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                  // Cash uses the fixed 1 USD = ₹100 peg (symmetric in both directions).
                  const displayed = confirmSwitch === 'GLOBAL' ? cashBalance / 100 : cashBalance;
                  return (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-muted-foreground">New cash available</span>
                        <span className="font-mono font-bold text-foreground">{fmt(displayed)}</span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] pt-2 border-t border-border/15">
                        <span className="text-muted-foreground">Holdings FX rate (live)</span>
                        <span className="font-mono font-bold text-foreground">
                          {previewRate ? `1 USD = ₹${previewRate.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'}
                        </span>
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
                  disabled={switching}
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


