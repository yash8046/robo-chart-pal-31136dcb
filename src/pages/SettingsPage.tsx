import { useState, useEffect } from 'react';
import { ArrowLeft, Check, Globe } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useUserRegion, type UserRegion } from '@/hooks/useUserRegion';
import { supabase } from '@/integrations/supabase/client';
import DesktopLayout from '@/components/DesktopLayout';
import TopBar from '@/components/TopBar';
import NotificationsMarketsSection, { SwitchRow } from '@/components/settings/NotificationsMarketsSection';
import ProfileSettingsSection from '@/components/settings/ProfileSettingsSection';
import DeleteAccountSection from '@/components/settings/DeleteAccountSection';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { toast } from 'sonner';
import { formatInCurrency, setActiveCurrency, VIRTUAL_USD_INR_RATE } from '@/lib/exchangeRate';
import { hapticsStore } from '@/lib/appPreferences';
import { haptics } from '@/lib/haptics';
import { IS_NATIVE } from '@/lib/isNative';
import { useTradingStore } from '@/stores/tradingStore';

export default function SettingsPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const region = useUserRegion();
  const guestMarket = useTradingStore((s) => s.marketRegion);
  const currentRegion: UserRegion = user ? region.user_region : guestMarket === 'US' ? 'GLOBAL' : 'INDIA';
  const [confirmSwitch, setConfirmSwitch] = useState<UserRegion | null>(null);
  const target: UserRegion = currentRegion === 'GLOBAL' ? 'INDIA' : 'GLOBAL';
  const [switching, setSwitching] = useState(false);
  const [cashBalance, setCashBalance] = useState<number | null>(null);
  const [vibration, setVibration] = useState(() => hapticsStore.get());

  // The dialog shows the cash as it will look after the switch.
  useEffect(() => {
    if (!confirmSwitch || !user) { setCashBalance(null); return; }
    let cancelled = false;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the generated types do not know this column
    void (supabase as any).from('portfolio_balance').select('balance').eq('user_id', user.id).eq('market', 'stock').maybeSingle()
      .then(({ data, error }: { data: { balance: number } | null; error: unknown }) => {
        if (!cancelled && !error && data) setCashBalance(Number(data.balance));
      });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a renewed session is the same user
  }, [confirmSwitch, user?.id]);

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

      // Cash is stored in rupees and shown at the fixed rate of 1 USD = 100 INR, so a switch
      // changes only how it is written, never the amount.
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

          {IS_NATIVE && (
            <section className="px-4 pt-5">
              <div className="rounded-2xl border border-border bg-card px-4">
                <SwitchRow label="Vibration" text="A light tap when you press or place an order" checked={vibration} onChange={(on) => { hapticsStore.set(on); setVibration(on); if (on) haptics.medium(); }} />
              </div>
            </section>
          )}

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
                    aria-pressed={active}
                    onClick={() => !active && setConfirmSwitch(opt.v)}
                    className={`p-3.5 rounded-2xl border-2 text-left transition-all active:scale-[0.98] ${
                      active ? 'border-primary bg-primary/10' : 'border-border/30 bg-card/40'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xl">{opt.emoji}</span>
                      {active && <Check className="h-5 w-5 text-primary" aria-hidden />}
                    </div>
                    <p className="text-sm font-bold text-foreground mt-2">{opt.title}</p>
                    <p className="text-[10px] text-muted-foreground/70 font-mono mt-0.5">{opt.bal}</p>
                    <p className="text-[10px] text-muted-foreground/50 mt-0.5">{opt.curr}</p>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 px-1 text-xs text-muted-foreground">
              Changes the currency and the markets you see first. Your cash, positions and history stay as they are.
            </p>
          </section>

          <NotificationsMarketsSection />

          {/* ─── Account & Data (deletion) ─── */}
          <DeleteAccountSection />

        </main>

        <Dialog open={!!confirmSwitch} onOpenChange={(open) => { if (!open && !switching) setConfirmSwitch(null); }}>
          <DialogContent className="max-w-sm">
            <DialogHeader className="pr-8 text-left">
              <DialogTitle>Show everything in {target === 'GLOBAL' ? 'US dollars' : 'Indian rupees'}?</DialogTitle>
              <DialogDescription>Nothing is bought, sold or exchanged. You can switch back at any time.</DialogDescription>
            </DialogHeader>
            <ul className="space-y-2 text-sm text-muted-foreground">
              <li>
                {cashBalance !== null
                  ? <>Your cash shows as <span className="font-medium tabular-nums text-foreground">{formatInCurrency(target === 'GLOBAL' ? cashBalance / VIRTUAL_USD_INR_RATE : cashBalance, target === 'GLOBAL' ? 'USD' : 'INR')}</span>, at the fixed rate of $1 = ₹{VIRTUAL_USD_INR_RATE}.</>
                  : <>Cash uses the fixed rate of $1 = ₹{VIRTUAL_USD_INR_RATE}.</>}
              </li>
              <li>Open positions stay open. Their value follows the live exchange rate.</li>
            </ul>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" disabled={switching} onClick={() => setConfirmSwitch(null)}>Cancel</Button>
              <Button disabled={switching} onClick={() => void switchRegion(target)}>{switching ? 'Switching…' : 'Switch'}</Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </DesktopLayout>
  );
}


