import { useEffect, useMemo, useState } from 'react';
import { DEFAULT_MARKET_SCHEDULE, defaultNotificationMarkets } from '../../../supabase/functions/_shared/notifications/timing';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useTheme } from 'next-themes';
import {
 Zap, ArrowRight, Check,
 BellRing, Sun, Moon, Smartphone, Sparkles, Bell, ChevronLeft, BarChart3, Globe,
} from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { resolveDisplayName, setCanonicalName, loadCanonicalName } from '@/lib/displayName';
import { useUserRegion, type UserRegion, type NotificationMarket } from '@/hooks/useUserRegion';
import { Switch } from '@/components/ui/switch';
import { toast } from 'sonner';
import {
  MARKET_LABELS, type MarketId, detectUserTimezone,
  getMarketOpenCloseUtc, MARKET_SESSIONS,
  getStockMarketSlots, getCryptoScheduledSlots, getDerivativeSlots,
  COMMON_TIMEZONES, allTimezones,
} from '@/lib/marketHours';
import { requestPushPermission } from '@/lib/pushNotifications';
import { COUNTRIES_193 } from '@/lib/countries';
import { haptics } from '@/lib/haptics';
import { isPlausiblePhone, minPhoneDigits } from '@/lib/phoneValidation';
import BrandWordmark from '@/components/BrandWordmark';
import { Capacitor } from '@capacitor/core';
import { PLAN_LIMITS, useSubscription } from '@/hooks/useSubscription';
import { planAdds, planFeatures } from '@/lib/planFeatures';

// Apple 5.1.1(v): phone must be optional on iOS. Required on Android/web.
const PHONE_OPTIONAL = Capacitor.getPlatform() === 'ios';

const COUNTRIES = COUNTRIES_193;

const GENDERS = [
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
  { value: 'prefer_not_to_say', label: 'Prefer Not To Say' },
  { value: 'other', label: 'Other' },
] as const;

type Profile = {
  full_name: string;
  gender: string;
  contact_number: string;
  country: string;
  timezone: string;
  age: string; // free-form input; defaults to 18 if left blank
};


type NotifPrefs = {
  notifications_enabled: boolean;
  selected_notification_markets: MarketId[];
  market_schedule_preferences: Record<string, Record<string, boolean>>;
  top_gainers_frequency: string;
  top_losers_frequency: string;
  breaking_news: boolean;
  major_price_moves: boolean;
  daily_summary: boolean;
  // Trading & account alerts (added v5.0)
  price_alerts: boolean;
  watchlist_alerts: boolean;
  portfolio_updates: boolean;
  limit_filled: boolean;
  stop_loss_hit: boolean;
  take_profit_hit: boolean;
  sip_updates: boolean;
  // Insight & content alerts
  ai_insights: boolean;
  market_insights: boolean;
  education: boolean;
  announcements: boolean;
};

const DEFAULT_PREFS: NotifPrefs = {
  notifications_enabled: true,
  selected_notification_markets: ['IN', 'CRYPTO'],
  market_schedule_preferences: {
    IN: { ...DEFAULT_MARKET_SCHEDULE.IN },
    FNO: { ...DEFAULT_MARKET_SCHEDULE.FNO },
    MCX: { ...DEFAULT_MARKET_SCHEDULE.MCX },
    US: { ...DEFAULT_MARKET_SCHEDULE.US },
    CRYPTO: { ...DEFAULT_MARKET_SCHEDULE.CRYPTO, limit_executed: true, stop_loss_hit: true, take_profit_hit: true },
  },
  top_gainers_frequency: 'open_close',
  top_losers_frequency: 'off',
  breaking_news: false,
  major_price_moves: true,
  daily_summary: true,
  price_alerts: true,
  watchlist_alerts: true,
  portfolio_updates: true,
  limit_filled: true,
  stop_loss_hit: true,
  take_profit_hit: true,
  sip_updates: true,
  ai_insights: true,
  market_insights: true,
  education: false,
  announcements: true,
};

const TOTAL_STEPS = 8; // Welcome, Region, Profile, Markets, NotifConfig, Theme, Permission, Complete

// Map NotificationMarket (region hook) <-> MarketId (notification prefs)
const REGION_MARKET: Partial<Record<MarketId, NotificationMarket>> = { IN: 'IN_STOCKS', US: 'US_STOCKS', CRYPTO: 'CRYPTO' };
const toRegionMarkets = (ids: MarketId[]): NotificationMarket[] => ids.flatMap((m) => REGION_MARKET[m] ?? []);
/** F&O belongs to the Indian market here; Settings can switch each on its own. */
const withFno = (ids: MarketId[]): MarketId[] => [...ids.filter((m) => m !== 'FNO'), ...(ids.includes('IN') ? ['FNO' as const] : [])];

export default function OnboardingFlow({ onComplete }: { onComplete: () => void }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { setTheme, theme: activeTheme } = useTheme();
  const userRegion = useUserRegion();
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [region, setRegion] = useState<UserRegion | null>(null);

  const [profile, setProfile] = useState<Profile>({
    full_name: '',
    gender: '',
    contact_number: '',
    country: 'India',
    timezone: detectUserTimezone(),
    age: '',
  });


  const [prefs, setPrefs] = useState<NotifPrefs>(DEFAULT_PREFS);
  // Seed the step-5 selector with whatever theme is currently active so the
  // wizard reflects (and preserves) the user's system/light/dark preference
  // instead of forcing 'system' — which on some Android WebViews resolves to
  // dark even when the OS is in light mode.
  const [theme, setLocalTheme] = useState<'system' | 'dark' | 'light'>(
    () => ((activeTheme as any) === 'light' || (activeTheme as any) === 'dark' || (activeTheme as any) === 'system')
      ? (activeTheme as 'system' | 'dark' | 'light')
      : 'system'
  );

  // Hydrate name from the canonical profile name (falls back to the provider name).
  useEffect(() => {
    if (!user) return;
    (async () => {
      await loadCanonicalName(user);
      const initial = resolveDisplayName(user);
      setProfile(p => ({ ...p, full_name: p.full_name || initial }));
    })();
  }, [user]);

  // NOTE: We intentionally do NOT call setTheme(theme) on mount — that would
  // clobber the user's stored theme preference the moment the wizard opens.
  // The theme is only applied when the user explicitly picks one on step 5
  // (see the setLocalTheme handler and the finish() persistence below).

  useEffect(() => { haptics.prepare(); }, []);

  /**
   * Persists the current profile state. Returns true on success, false on
   * failure. Previously this swallowed Supabase errors silently, which let
   * users with a failed write at step 2 continue all the way through to
   * `finish()` — landing with a blank profile but onboarding_completed=true.
   * Now we surface the error and let the caller block navigation.
   */
  const persistProfile = async (patch: Partial<Profile>): Promise<boolean> => {
    if (!user) return false;
    const next = { ...profile, ...patch };
    setProfile(next);
    const parsedAge = parseInt(String(next.age ?? '').replace(/[^\d]/g, ''), 10);
    const safeAge = Number.isFinite(parsedAge) && parsedAge >= 1 && parsedAge <= 120 ? parsedAge : 18;
    const cleanedPhone = (next.contact_number ?? '').replace(/\D/g, '');
    // Refuse to persist an implausible phone. The server trigger now rejects
    // these on every write, so writing anyway would just surface a generic
    // check_violation. Fail fast client-side with a clear message.
    if (cleanedPhone && !isPlausiblePhone(cleanedPhone, next.country)) {
      toast.error('That phone number looks invalid. Please enter a real mobile number.');
      return false;
    }
    const { error } = await supabase.from('profiles').update({
      full_name: next.full_name?.trim() || null,
      gender: next.gender || null,
      contact_number: cleanedPhone || null,
      country: next.country || null,
      notification_timezone: next.timezone,
      age: safeAge,
    } as any).eq('id', user.id);
    if (error) {
      console.error('[onboarding] persistProfile failed', error);
      const msg = String(error.message || '');
      if (msg.includes('onboarding_invalid_phone')) {
        toast.error('That phone number looks invalid. Please enter a real mobile number.');
      } else {
        toast.error('Could not save your profile. Please check your connection and try again.');
      }
      return false;
    }
    return true;
  };


  const persistPrefs = async (patch: Partial<NotifPrefs>) => {
    if (!user) return;
    const next = { ...prefs, ...patch };
    setPrefs(next);
    await (supabase as any).from('notification_preferences').upsert({
      user_id: user.id,
      user_timezone: profile.timezone,
      notifications_enabled: next.notifications_enabled,
      selected_notification_markets: withFno(next.selected_notification_markets),
      market_schedule_preferences: next.market_schedule_preferences,
      top_gainers_frequency: next.top_gainers_frequency,
      top_losers_frequency: next.top_losers_frequency,
      breaking_news: next.breaking_news,
      major_price_moves: next.major_price_moves,
      daily_summary: next.daily_summary,
      price_alerts: next.price_alerts,
      watchlist_alerts: next.watchlist_alerts,
      portfolio_updates: next.portfolio_updates,
      limit_filled: next.limit_filled,
      stop_loss_hit: next.stop_loss_hit,
      take_profit_hit: next.take_profit_hit,
      sip_updates: next.sip_updates,
      ai_insights: next.ai_insights,
      market_insights: next.market_insights,
      education: next.education,
      announcements: next.announcements,
    }, { onConflict: 'user_id' });
  };

  const persistRegion = async (): Promise<boolean> => {
    if (!region) return true;
    try {
      await userRegion.completeRegionSelection(region, toRegionMarkets(prefs.selected_notification_markets));
      return true;
    } catch {
      toast.error('Your region could not be saved. Check your connection and try again.');
      return false;
    }
  };

  // `redirectTo`: when given, the app navigates there right after onboarding
  // completes (used by the "View Plans" button on the final step).
  const finish = async (redirectTo?: string) => {
    if (!user || saving) return;
    haptics.success();
    setSaving(true);
    try {
      // Defense in depth: re-validate the profile here. The step-2 Continue
      // button is the primary gate, but if anything bypassed it (failed
      // write, race condition, third-party WebView ignoring `disabled`),
      // we must NOT mark onboarding complete with a blank profile.
      const parsedAge = parseInt(String(profile.age ?? '').replace(/[^\d]/g, ''), 10);
      const ageOk = Number.isFinite(parsedAge) && parsedAge >= 1 && parsedAge <= 120;
      const phoneBlank = profile.contact_number.replace(/\D/g, '') === '';
      const phoneOk = (PHONE_OPTIONAL && phoneBlank) || isPlausiblePhone(profile.contact_number, profile.country);
      const countryOk = (profile.country ?? '').trim().length >= 2;
      const profileComplete =
        profile.full_name.trim().length >= 2 &&
        !!profile.gender &&
        phoneOk &&
        ageOk &&
        countryOk;
      if (!profileComplete) {
        if (!phoneOk) {
          toast.error('That phone number looks invalid. Please enter a real mobile number.');
        } else {
          toast.error('Please complete your profile before finishing.');
        }
        setStep(2);
        return;
      }

      // Normalise phone to plain digits so it matches server-side
      // is_plausible_phone() (which strips non-digits) and avoids
      // any surprise character issues from paste / IME input.
      const cleanedPhone = profile.contact_number.replace(/\D/g, '');

      // Re-persist the profile alongside the completion flags so a single
      // round-trip writes everything atomically. If THIS update fails we
      // refuse to mark onboarding complete.
      const { error: profileErr } = await supabase.from('profiles').update({
        full_name: profile.full_name.trim(),
        gender: profile.gender,
        contact_number: cleanedPhone || null,
        country: profile.country || null,
        notification_timezone: profile.timezone,
        age: parsedAge,
        theme_preference: theme,
        onboarding_completed: true,
        onboarding_completed_at: new Date().toISOString(),
      } as any).eq('id', user.id);
      if (profileErr) {
        console.error('[onboarding] finish profile update failed', profileErr);
        const msg = String(profileErr.message || '');
        if (msg.includes('onboarding_invalid_phone')) {
          toast.error('That phone number looks invalid. Please enter a real number and try again.');
          setStep(2);
        } else if (msg.includes('onboarding_incomplete')) {
          toast.error('Some required fields are missing. Please review your profile.');
          setStep(2);
        } else if (msg.includes('account_country is locked')) {
          toast.error('Your account country is locked. Contact support to change it.');
        } else if (msg.toLowerCase().includes('banned')) {
          toast.error('Your account is restricted. Please contact support.');
        } else {
          toast.error(`Could not save your details: ${profileErr.message || 'unknown error'}`);
        }
        return;
      }
      // The name chosen here is the user's own choice — make it canonical.
      setCanonicalName(user.id, profile.full_name.trim());


      // Ensure region is persisted even if user back-tracked.
      if (region && !userRegion.region_chosen_at) {
        await userRegion.completeRegionSelection(
          region,
          toRegionMarkets(prefs.selected_notification_markets),
        );
      }
      setTheme(theme);
      onComplete();
      if (redirectTo) navigate(redirectTo);
    } catch (e) {
      console.warn('[onboarding] finish failed', e);
      toast.error('Could not save preferences. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const goNext = () => { haptics.medium(); setStep(s => Math.min(s + 1, TOTAL_STEPS - 1)); };
  const goBack = () => { haptics.medium(); setStep(s => Math.max(s - 1, 0)); };

  const phoneDigits = profile.contact_number.replace(/\D/g, '');
  const phoneValid = (PHONE_OPTIONAL && phoneDigits === '') || isPlausiblePhone(phoneDigits, profile.country);
  const ageNum = parseInt(String(profile.age ?? '').replace(/[^\d]/g, ''), 10);
  const ageValid = Number.isFinite(ageNum) && ageNum >= 1 && ageNum <= 120;
  // Final step shows the 3 paid plans; Continue unlocks after a 1s delay so they get seen.
  const [plansReady, setPlansReady] = useState(false);
  useEffect(() => {
    if (step !== 7) { setPlansReady(false); return; }
    const t = setTimeout(() => setPlansReady(true), 1000);
    return () => clearTimeout(t);
  }, [step]);

  const canAdvance = (() => {
    if (step === 7) return plansReady;
    if (step === 1) return region !== null;
    if (step === 2) {
      return profile.full_name.trim().length >= 2
        && profile.gender !== ''
        && phoneValid
        && ageValid
        && (profile.country ?? '').trim().length >= 2;
    }
    if (step === 3) return prefs.selected_notification_markets.length > 0;
    return true;
  })();

  return (
    <div
      data-no-pull-refresh="true"
      className="fixed inset-0 z-[10050] flex flex-col overflow-hidden bg-background text-foreground pointer-events-auto"
    >
      {/* Ambient gradient background — subtle, single layer for perf on Android */}
      <div
        aria-hidden
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle at 20% 0%, rgba(45,212,191,0.10) 0%, transparent 55%)',
        }}
      />

      {/* Top bar */}
      <div
        className="relative flex items-center gap-3 px-4 pt-3 pb-3 border-b border-border/40"
        style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
      >
        {step > 0 ? (
          <button
            onClick={goBack}
            className="grid h-9 w-9 place-items-center rounded-xl bg-card/80 border border-border/40 active:scale-95 transition-transform"
            aria-label="Back"
          >
            <ChevronLeft className="h-4 w-4 text-muted-foreground" />
          </button>
        ) : <div className="w-9" />}

        <div className="flex-1">
          <ProgressBar step={step} total={TOTAL_STEPS} />
        </div>

        <span className="text-[10px] font-bold text-muted-foreground tabular-nums tracking-wider">
          {step + 1}/{TOTAL_STEPS}
        </span>
      </div>

      {/* Step body */}
      <div className="relative flex-1 overflow-y-auto">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={step}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16, ease: 'linear' }}
            className="px-5 py-6 max-w-md mx-auto w-full"
          >
            {step === 0 && <StepWelcome onContinue={goNext} />}
            {step === 1 && (
              <StepRegion region={region} onChange={(r) => { setRegion(r); setPrefs(p => ({ ...p, selected_notification_markets: defaultNotificationMarkets(r) })); }} />
            )}
            {step === 2 && (
              <StepProfile
                profile={profile}
                phoneValid={phoneValid}
                onChange={(patch) => setProfile(p => ({ ...p, ...patch }))}
              />
            )}
            {step === 3 && (
              <StepMarkets
                selected={prefs.selected_notification_markets}
                onToggle={(m) => {
                  const set = new Set(prefs.selected_notification_markets);
                  set.has(m) ? set.delete(m) : set.add(m);
                  setPrefs(p => ({ ...p, selected_notification_markets: Array.from(set) as MarketId[] }));
                }}
              />
            )}
            {step === 4 && (
              <StepNotificationConfig
                prefs={prefs}
                timezone={profile.timezone}
                onPrefs={(patch) => setPrefs(p => ({ ...p, ...patch }))}
              />
            )}
            {step === 5 && <StepTheme theme={theme} onChange={(t) => { setLocalTheme(t); setTheme(t); }} />}
            {step === 6 && (
              <StepNotificationPermission
                onEnable={async () => {
                  if (!user) return;
                  const isNative = typeof window !== 'undefined' && (window as any).Capacitor?.isNativePlatform?.();
                  const inIframe = typeof window !== 'undefined' && window.self !== window.top;
                  // Browsers block Notification.requestPermission() inside cross-origin iframes
                  // (e.g. the Lovable in-editor preview). Detect & explain instead of failing silently.
                  if (!isNative && inIframe) {
                    toast.message('Preview limitation', {
                      description: 'Notification permission can\'t be requested inside the editor preview. Open your published site to enable it.',
                    });
                    setPrefs(p => ({ ...p, notifications_enabled: false }));
                    goNext();
                    return;
                  }
                  const ok = await requestPushPermission(user.id);
                  setPrefs(p => ({ ...p, notifications_enabled: ok }));
                  if (!ok) {
                    const denied = typeof Notification !== 'undefined' && Notification.permission === 'denied';
                    toast.message(
                      denied ? 'Notifications blocked' : 'Not enabled',
                      {
                        description: denied
                          ? (isNative
                              ? 'Enable notifications for Algo Insight in your phone\'s system settings.'
                              : 'You\'ve blocked notifications. Enable them in your browser\'s site settings, then try again from Settings.')
                          : 'You can enable notifications anytime from Settings.',
                      }
                    );
                  }
                  goNext();
                }}
                onSkip={() => {
                  setPrefs(p => ({ ...p, notifications_enabled: false }));
                  goNext();
                }}
              />
            )}
            {step === 7 && <StepComplete name={profile.full_name} />}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Sticky CTA — hidden on steps that have their own */}
      {step !== 0 && step !== 6 && (
        <div
          className="relative px-5 pt-3 pb-5 border-t border-border/40 bg-background"
          style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 20px)' }}
        >
          <button
            disabled={!canAdvance || saving}
            onClick={async () => {
              haptics.medium();
              if (step === 1 && !(await persistRegion())) return;
              // CRITICAL: if profile save fails, do NOT advance. Previously
              // the silent failure here is how users landed on step 7 with
              // a blank profile and onboarding_completed=true.
              if (step === 2) {
                const ok = await persistProfile({});
                if (!ok) return;
              }
              if (step === 3 || step === 4) await persistPrefs({});
              if (step === 7) { await finish(); return; }
              goNext();
            }}
            className="w-full h-12 rounded-2xl font-bold text-[14px] text-[#0B0F1A] active:scale-[0.98] transition-all disabled:opacity-50 disabled:active:scale-100 flex items-center justify-center gap-2"
            style={{
              background: 'linear-gradient(135deg, #2DD4BF 0%, #22D3EE 100%)',
              boxShadow: '0 8px 28px -8px rgba(45,212,191,0.55)',
            }}
          >
            {step === 7 ? (saving ? 'Finishing…' : 'Enter Algo Insight') : 'Continue'}
            <ArrowRight className="h-4 w-4" />
          </button>

          {/* Final step secondary CTA: jump straight to the Credits page
              (completes onboarding first so the wizard overlay lifts). */}
          {step === 7 && (
            <button
              disabled={saving}
              onClick={() => { haptics.medium(); void finish('/credits'); }}
              className="mt-3 w-full h-12 rounded-2xl font-bold text-[14px] text-foreground active:scale-[0.98] transition-all disabled:opacity-50 disabled:active:scale-100 border border-border/60 bg-card/60"
            >
              View Plans
            </button>
          )}
        </div>
      )}

      <FieldStyles />
    </div>
  );
}

/* ───────────────────────── components ───────────────────────── */

function ProgressBar({ step, total }: { step: number; total: number }) {
  const pct = ((step + 1) / total) * 100;
  return (
    <div className="h-1 w-full bg-muted/40 rounded-full overflow-hidden">
      <motion.div
        className="h-full rounded-full"
        style={{
          background: 'linear-gradient(90deg, #2DD4BF, #22D3EE)',
          boxShadow: '0 0 10px rgba(45,212,191,0.6)',
        }}
        animate={{ width: `${pct}%` }}
        transition={{ duration: 0.4, ease: [0.4, 0, 0.2, 1] }}
      />
    </div>
  );
}

function StepHeader({ eyebrow, title, sub }: { eyebrow?: string; title: string; sub?: string }) {
  return (
    <div className="mb-6">
      {eyebrow && (
        <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#2DD4BF] mb-2">
          {eyebrow}
        </p>
      )}
      <h1 className="text-[26px] font-black tracking-tight text-foreground leading-tight">{title}</h1>
      {sub && <p className="text-[13px] text-muted-foreground mt-2 leading-relaxed">{sub}</p>}
    </div>
  );
}

/* ── Step 0 — Welcome ── (Language step removed) */

/* ── Step 1 — Welcome ── */
function StepWelcome({ onContinue }: { onContinue: () => void }) {
  return (
    <div className="flex flex-col items-center text-center pt-6 pb-8">
      <motion.div
        initial={{ scale: 0.85, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ duration: 0.6, ease: 'easeOut' }}
        className="relative mb-7"
      >
        <div
          className="absolute inset-0 rounded-[28px] blur-2xl opacity-70"
          style={{ background: 'radial-gradient(circle, rgba(45,212,191,0.55) 0%, transparent 70%)' }}
        />
        <div
          className="relative p-6 rounded-[28px] border"
          style={{
            background: 'linear-gradient(135deg, rgba(45,212,191,0.22), rgba(34,211,238,0.10))',
            borderColor: 'rgba(45,212,191,0.30)',
          }}
        >
          <Zap className="w-14 h-14 text-[#2DD4BF]" strokeWidth={2.2} />
        </div>
      </motion.div>

      <motion.h1
        initial={{ y: 12, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 0.15, duration: 0.4 }}
        className="text-[32px] font-black tracking-tight text-foreground"
      >
        Welcome to <BrandWordmark />
      </motion.h1>

      <motion.p
        initial={{ y: 12, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 0.25, duration: 0.4 }}
        className="text-[14px] text-muted-foreground mt-3 leading-relaxed max-w-[320px]"
      >
        Build smarter strategies, track markets globally, and receive personalized market insights.
      </motion.p>

      {/* Feature pills */}
      <div className="grid grid-cols-3 gap-2 mt-8 w-full max-w-sm">
        {[
          { icon: BarChart3, label: 'Live charts' },
          { icon: Sparkles, label: 'AI insights' },
          { icon: Bell, label: 'Smart alerts' },
        ].map((f, i) => (
          <motion.div
            key={f.label}
            initial={{ y: 14, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.35 + i * 0.07, duration: 0.35 }}
            className="rounded-2xl p-3 border border-border/50 bg-card/60 flex flex-col items-center gap-1.5"
          >
            <f.icon className="w-4 h-4 text-[#2DD4BF]" />
            <span className="text-[10px] font-semibold text-foreground/85">{f.label}</span>
          </motion.div>
        ))}
      </div>

      <button
        onClick={() => { haptics.medium(); onContinue(); }}
        className="mt-10 w-full max-w-sm h-12 rounded-2xl font-bold text-[14px] text-[#0B0F1A] active:scale-[0.98] flex items-center justify-center gap-2"
        style={{
          background: 'linear-gradient(135deg, #2DD4BF 0%, #22D3EE 100%)',
          boxShadow: '0 8px 28px -8px rgba(45,212,191,0.55)',
        }}
      >
        Continue <ArrowRight className="h-4 w-4" />
      </button>
    </div>
  );
}

/* ── Step 1 — Account Region ── */
function StepRegion({
  region, onChange,
}: { region: UserRegion | null; onChange: (r: UserRegion) => void }) {
  const opts: Array<{ v: UserRegion; emoji: string; title: string; desc: string; balance: string; balanceLabel: string }> = [
    { v: 'INDIA',  emoji: '🇮🇳', title: 'Indian',  desc: 'Built for Indian markets — NSE, BSE & INR pricing.', balance: '₹1,00,00,000', balanceLabel: '1 Crore virtual INR to practice with' },
    { v: 'GLOBAL', emoji: '🌍', title: 'Global',  desc: 'Dollar-based view — US stocks, crypto & INR-converted Indian stocks.', balance: '$100,000', balanceLabel: '100,000 virtual USD to practice with' },
  ];

  return (
    <div>
      <StepHeader
        eyebrow="Step 1"
        title="Choose your account region"
        sub="This sets your display currency. You can still trade everything — you can change this later in Settings."
      />

      <div className="space-y-3">
        {opts.map(opt => {
          const active = region === opt.v;
          return (
              <button
                  key={opt.v}
                  onClick={() => { haptics.selection(); onChange(opt.v); }}
                  className={`w-full text-left p-4 rounded-2xl border-2 transition-all active:scale-[0.98] ${
                active
                  ? 'border-[#2DD4BF] bg-[#2DD4BF]/10 shadow-[0_0_24px_rgba(45,212,191,0.18)]'
                  : 'border-border/50 bg-card/60'
              }`}
            >
              <div className="flex items-start gap-3">
                <span className="text-2xl leading-none">{opt.emoji}</span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <p className="text-[14px] font-bold text-foreground flex items-center gap-2">
                      <Globe className="w-3.5 h-3.5 text-[#2DD4BF]" />
                      {opt.title}
                    </p>
                    {active && <Check className="w-4 h-4 text-[#2DD4BF]" strokeWidth={3} />}
                  </div>
                  <p className="text-[11.5px] text-muted-foreground mt-1 leading-snug">{opt.desc}</p>
                  <div
                    className="mt-2.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border"
                    style={{
                      background: 'rgba(45,212,191,0.08)',
                      borderColor: 'rgba(45,212,191,0.25)',
                    }}
                  >
                    <span className="text-[13px] font-mono font-bold text-[#2DD4BF] tracking-tight">{opt.balance}</span>
                    <span className="text-[10px] font-semibold text-muted-foreground/80 uppercase tracking-wider">virtual</span>
                  </div>
                  <p className="text-[10px] text-muted-foreground/70 mt-1 leading-snug">{opt.balanceLabel}</p>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      <p className="text-[10px] text-muted-foreground/70 mt-4 leading-snug">
        Region affects display currency only — your portfolio, watchlists and trading access remain the same across regions.
      </p>
    </div>
  );
}

/* ── Step 2 — Profile ── */
function StepProfile({
  profile, phoneValid, onChange,
}: { profile: Profile; phoneValid: boolean; onChange: (p: Partial<Profile>) => void }) {
  const tzList = useMemo(() => allTimezones(), []);

  return (
    <div>
      <StepHeader eyebrow="Step 2" title="Tell us about you" sub="A few quick details to personalize your experience." />

      <div className="space-y-4">
        <Field label="Full name" required>
          <input
            type="text"
            value={profile.full_name}
            onChange={(e) => onChange({ full_name: e.target.value })}
            placeholder="Your name"
            className="onb-input"
            maxLength={80}
          />
        </Field>

        <Field label="Age" required>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={120}
            value={profile.age}
            onChange={(e) => onChange({ age: e.target.value.replace(/[^\d]/g, '').slice(0, 3) })}
            placeholder="e.g. 24"
            className="onb-input"
            autoFocus={!profile.age}
          />
        </Field>

        <Field label="Gender" required>
          <div className="grid grid-cols-2 gap-2">
            {GENDERS.map(g => {
              const active = profile.gender === g.value;
              return (
                <button
                  key={g.value}
                  onClick={() => { haptics.selection(); onChange({ gender: g.value }); }}
                  className={`h-11 px-3 rounded-xl border text-[12px] font-semibold transition-colors active:scale-[0.98] flex items-center gap-2 ${
                    active
                      ? 'border-[#2DD4BF] bg-[#2DD4BF]/12 text-foreground'
                      : 'border-border/50 bg-card/60 text-muted-foreground'
                  }`}
                >
                  <span
                    className={`shrink-0 grid place-items-center h-4 w-4 rounded-full border-2 transition-colors ${
                      active ? 'border-[#2DD4BF]' : 'border-muted-foreground/40'
                    }`}
                  >
                    {active && <span className="h-2 w-2 rounded-full bg-[#2DD4BF]" />}
                  </span>
                  <span className="flex-1 text-left">{g.label}</span>
                </button>
              );
            })}
          </div>
        </Field>

        <Field label={PHONE_OPTIONAL ? "Contact number (optional)" : "Contact number"} required={!PHONE_OPTIONAL}>
          <input
            type="tel"
            inputMode="tel"
            value={profile.contact_number}
            onChange={(e) => onChange({ contact_number: e.target.value.replace(/[^\d+\s-]/g, '').slice(0, 20) })}
            placeholder="+91 98765 43210"
            className="onb-input"
          />
          {profile.contact_number.replace(/\D/g, '').length >= minPhoneDigits(profile.country) && !phoneValid && (
            <p className="mt-1 text-[11px] text-red-700 dark:text-red-400">
              That doesn't look like a real number. Please enter your actual phone number.
            </p>
          )}
        </Field>



        <Field label="Country">
          <select
            value={profile.country}
            onChange={(e) => onChange({ country: e.target.value })}
            className="onb-input"
          >
            {COUNTRIES.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </Field>

        <Field label="Timezone" hint="Auto-detected, editable">
          <select
            value={profile.timezone}
            onChange={(e) => onChange({ timezone: e.target.value })}
            className="onb-input font-mono text-[12px]"
          >
            <optgroup label="Common">
              {COMMON_TIMEZONES.map(tz => <option key={tz} value={tz}>{tz}</option>)}
            </optgroup>
            {tzList.length > COMMON_TIMEZONES.length && (
              <optgroup label="All">
                {tzList.filter(tz => !COMMON_TIMEZONES.includes(tz)).map(tz => (
                  <option key={tz} value={tz}>{tz}</option>
                ))}
              </optgroup>
            )}
          </select>
        </Field>
      </div>
    </div>
  );
}

function Field({
  label, required, hint, children,
}: { label: string; required?: boolean; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="flex items-center justify-between mb-1.5">
        <span className="text-[11px] font-bold text-foreground/80 uppercase tracking-wider">
          {label}{required && <span className="text-[#2DD4BF] ml-0.5">*</span>}
        </span>
        {hint && <span className="text-[10px] text-muted-foreground/70">{hint}</span>}
      </span>
      {children}
    </label>
  );
}

function FieldStyles() {
  return (
    <style>{`
      .onb-input {
        width: 100%;
        height: 44px;
        padding: 0 14px;
        border-radius: 12px;
        background: hsl(var(--card) / 0.7);
        border: 1px solid hsl(var(--border));
        color: hsl(var(--foreground));
        font-size: 13px;
        font-weight: 500;
        outline: none;
        transition: border-color .18s, background .18s;
      }
      .onb-input::placeholder { color: hsl(var(--muted-foreground) / 0.55); }
      .onb-input:focus {
        border-color: rgba(45,212,191,0.55);
        background: hsl(var(--card));
        box-shadow: 0 0 0 3px rgba(45,212,191,0.10);
      }
      select.onb-input {
        appearance: none;
        background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%232DD4BF' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E");
        background-repeat: no-repeat;
        background-position: right 14px center;
        padding-right: 36px;
      }
      select.onb-input option { background: hsl(var(--card)); color: hsl(var(--foreground)); }
    `}</style>
  );
}

/* ── Step 3 — Markets ── */
function StepMarkets({
  selected, onToggle,
}: { selected: MarketId[]; onToggle: (m: MarketId) => void }) {
  const options: Array<{ id: MarketId; title: string; desc: string; emoji: string; tint: string }> = [
    { id: 'IN', title: 'Indian Stocks', desc: 'NSE & BSE — Nifty, Sensex, top equities', emoji: '🇮🇳', tint: 'rgba(45,212,191,0.10)' },
    { id: 'US', title: 'US Stocks',     desc: 'NYSE & Nasdaq — Apple, Tesla, SPY and more', emoji: '🇺🇸', tint: 'rgba(34,211,238,0.10)' },
    { id: 'CRYPTO', title: 'Crypto',    desc: '24/7 — BTC, ETH, top altcoins', emoji: '₿', tint: 'rgba(168,85,247,0.10)' },
  ];

  return (
    <div>
      <StepHeader
        eyebrow="Step 3"
        title="Which markets interest you?"
        sub="We'll personalize notifications, watchlists and insights. Pick at least one."
      />

      <div className="space-y-3">
        {options.map(opt => {
          const active = selected.includes(opt.id);
          return (
            <button
              key={opt.id}
              onClick={() => { haptics.selection(); onToggle(opt.id); }}
              className={`w-full text-left flex items-center gap-3 p-4 rounded-2xl border transition-all active:scale-[0.99] ${
                active ? 'border-[#2DD4BF]/60 bg-card/80' : 'border-border/50 bg-card/60'
              }`}
              style={active ? { backgroundImage: `linear-gradient(135deg, ${opt.tint}, transparent)` } : undefined}
            >
              <div className="text-3xl">{opt.emoji}</div>
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-bold text-foreground">{opt.title}</p>
                <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">{opt.desc}</p>
              </div>
              <div
                className={`shrink-0 grid place-items-center h-6 w-6 rounded-md border transition-all ${
                  active ? 'border-[#2DD4BF] bg-[#2DD4BF]' : 'border-border bg-transparent'
                }`}
              >
                {active && <Check className="h-4 w-4 text-[#0B0F1A]" strokeWidth={3} />}
              </div>
            </button>
          );
        })}
      </div>

      <p className="text-[10px] text-muted-foreground/70 mt-4 leading-snug">
        These selections are used for notifications and personalization only. Your portfolio balance and trading region stay unchanged.
      </p>
    </div>
  );
}

/* ── Step 4 — Notification setup ── */
function StepNotificationConfig({
  prefs, timezone, onPrefs,
}: {
  prefs: NotifPrefs;
  timezone: string;
  onPrefs: (p: Partial<NotifPrefs>) => void;
}) {
  const { plan } = useSubscription();
  const setSlot = (market: MarketId, slot: string, v: boolean) => {
    onPrefs({
      market_schedule_preferences: {
        ...prefs.market_schedule_preferences,
        [market]: { ...(prefs.market_schedule_preferences[market] || {}), [slot]: v },
      },
    });
  };

  return (
    <div>
      <StepHeader
        eyebrow="Step 4"
        title="Notification setup"
        sub="Fine-tune what you want to hear about. Times shown in your local timezone."
      />

      <div className="space-y-3">
        {/* Trading & account alerts (v5.0) — these fire from your own positions/orders */}
        <div className="rounded-2xl border border-border/50 p-4 bg-card/60">
          <div className="flex items-center gap-2 mb-3">
            <span className="text-lg">⚡</span>
            <p className="text-[13px] font-bold text-foreground">Trading & account alerts</p>
          </div>
          <Row label="Price alerts" desc="When a symbol crosses your set price" checked={prefs.price_alerts} onChange={(v) => onPrefs({ price_alerts: v })} />
          <Row label="Watchlist movers" desc="Any watchlist symbol moving ≥3% today" checked={prefs.watchlist_alerts} onChange={(v) => onPrefs({ watchlist_alerts: v })} />
          {/* Part of the paid plans, so a new free account is not offered the switch. */}
          {plan !== 'starter' && <Row label="Portfolio movers" desc="A holding moves ≥3% (at most hourly)" checked={prefs.portfolio_updates} onChange={(v) => onPrefs({ portfolio_updates: v })} />}
          <Row label="Limit order filled" desc="Your limit BUY/SELL order executes" checked={prefs.limit_filled} onChange={(v) => onPrefs({ limit_filled: v })} />
          <Row label="Stop-loss hit" desc="A stop-loss order triggers" checked={prefs.stop_loss_hit} onChange={(v) => onPrefs({ stop_loss_hit: v })} />
          <Row label="Target / take-profit hit" desc="A take-profit order fills" checked={prefs.take_profit_hit} onChange={(v) => onPrefs({ take_profit_hit: v })} />
          <Row label="SIP updates" desc="SIP allocation executed or failed" checked={prefs.sip_updates} onChange={(v) => onPrefs({ sip_updates: v })} last />
        </div>

        {/* Insights, education & announcements */}
        <div className="rounded-2xl border border-border/50 p-4 bg-card/60">
          <div className="flex items-center gap-2 mb-3">
            <span className="text-lg">💡</span>
            <p className="text-[13px] font-bold text-foreground">Insights & updates</p>
          </div>
          <Row label="Learning tips" desc="Daily educational nuggets" checked={prefs.education} onChange={(v) => onPrefs({ education: v })} />
          <Row label="App announcements" desc="New features & important updates" checked={prefs.announcements} onChange={(v) => onPrefs({ announcements: v })} last />
        </div>

        {prefs.selected_notification_markets.includes('IN') && (
          <>
            <StockMarketCard market="IN" timezone={timezone} slots={prefs.market_schedule_preferences['IN'] || {}} onSlot={(s, v) => setSlot('IN', s, v)} />
            <FnoMarketCard timezone={timezone} slots={prefs.market_schedule_preferences['FNO'] || {}} onSlot={(s, v) => setSlot('FNO', s, v)} />
          </>
        )}
        {prefs.selected_notification_markets.includes('US') && (
          <StockMarketCard market="US" timezone={timezone} slots={prefs.market_schedule_preferences['US'] || {}} onSlot={(s, v) => setSlot('US', s, v)} />
        )}
        {prefs.selected_notification_markets.includes('CRYPTO') && (
          <CryptoMarketCard timezone={timezone} slots={prefs.market_schedule_preferences['CRYPTO'] || {}} onSlot={(s, v) => setSlot('CRYPTO', s, v)} />
        )}
      </div>
    </div>
  );
}

function StockMarketCard({
  market, timezone, slots, onSlot,
}: {
  market: 'IN' | 'US';
  timezone: string;
  slots: Record<string, boolean>;
  onSlot: (slot: string, v: boolean) => void;
}) {
  const meta = MARKET_LABELS[market];
  const _session = MARKET_SESSIONS[market];
  const { open, close } = getMarketOpenCloseUtc(market);
  const fmtLocal = (utcMs: number) =>
    new Intl.DateTimeFormat('en-US', { timeZone: timezone, hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(utcMs));
  const slotList = useMemo(() => getStockMarketSlots(market, timezone), [market, timezone]);

  return (
    <div className="rounded-2xl border border-border/50 p-4 bg-card/60">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <span className="text-lg">{meta.emoji}</span>
          <p className="text-[13px] font-bold text-foreground">{meta.label.replace(' (NSE/BSE)', '')}</p>
        </div>
        <div className="text-right">
          <p className="text-[10px] text-muted-foreground/70 uppercase tracking-wider">Open · Close</p>
          <p className="text-[10.5px] font-mono text-[#2DD4BF]">
            {fmtLocal(open)} – {fmtLocal(close)}
          </p>
        </div>
      </div>
      {slotList.map((s, i) => (
        <Row
          key={s.id}
          label={s.label}
          desc={s.localTime}
          checked={!!slots[s.id]}
          onChange={(v) => onSlot(s.id, v)}
          last={i === slotList.length - 1}
        />
      ))}
    </div>
  );
}

function FnoMarketCard({ timezone, slots, onSlot }: { timezone: string; slots: Record<string, boolean>; onSlot: (slot: string, v: boolean) => void }) {
  const list = useMemo(() => getDerivativeSlots('FNO', timezone), [timezone]);
  return (
    <div className="rounded-2xl border border-border/50 p-4 bg-card/60">
      <div className="flex items-center gap-2 mb-3">
        <span className="text-lg">{MARKET_LABELS.FNO.emoji}</span>
        <p className="text-[13px] font-bold text-foreground">Futures & options</p>
      </div>
      {list.map((s, i) => (
        <Row key={s.id} label={s.label} desc={s.localTime} checked={!!slots[s.id]} onChange={(v) => onSlot(s.id, v)} last={i === list.length - 1} />
      ))}
    </div>
  );
}

function CryptoMarketCard({
  timezone, slots, onSlot,
}: {
  timezone: string;
  slots: Record<string, boolean>;
  onSlot: (slot: string, v: boolean) => void;
}) {
  const slotList = useMemo(() => getCryptoScheduledSlots(timezone), [timezone]);
  return (
    <div className="rounded-2xl border border-border/50 p-4 bg-card/60">
      <div className="flex items-center gap-2 mb-3">
        <span className="text-lg">₿</span>
        <p className="text-[13px] font-bold text-foreground">Crypto · 24/7 Market</p>
      </div>
      <p className="text-[10px] text-muted-foreground/70 mb-2 -mt-1">
        Crypto trades 24/7. Daily summaries fire at your local time below.
      </p>
      {slotList.map((s, i) => (
        <Row
          key={s.id}
          label={s.label}
          desc={`${s.localTime} · ${timezone}`}
          checked={slots[s.id] === true}
          onChange={(v) => onSlot(s.id, v)}
          last={i === slotList.length - 1}
        />
      ))}
    </div>
  );
}

function Row({
  label, desc, checked, onChange, last,
}: { label: string; desc?: string; checked: boolean; onChange: (v: boolean) => void; last?: boolean }) {
  return (
    <div className={`flex items-center justify-between gap-3 py-2.5 ${last ? '' : 'border-b border-border/30'}`}>
      <div className="min-w-0">
        <p className="text-[12px] font-semibold text-foreground">{label}</p>
        {desc && <p className="text-[10px] text-muted-foreground/70 leading-snug">{desc}</p>}
      </div>
      <Switch aria-label={label} checked={checked} onCheckedChange={(v) => { haptics.light(); onChange(v); }} />
    </div>
  );
}

/* ── Step 5 — Theme ── */
function StepTheme({
  theme, onChange,
}: { theme: 'system' | 'dark' | 'light'; onChange: (t: 'system' | 'dark' | 'light') => void }) {
  const options = [
    { value: 'system' as const, icon: Smartphone, label: 'System Default', desc: 'Match your device' },
    { value: 'dark'   as const, icon: Moon,       label: 'Dark Mode',      desc: 'Easier on the eyes' },
    { value: 'light'  as const, icon: Sun,        label: 'Light Mode',     desc: 'Bright & airy' },
  ];

  return (
    <div>
      <StepHeader eyebrow="Step 5" title="Choose your experience" sub="You can change this anytime in Settings → Appearance." />

      <div className="space-y-3">
        {options.map(opt => {
          const active = theme === opt.value;
          return (
            <button
              key={opt.value}
              onClick={() => { haptics.selection(); onChange(opt.value); }}
              className={`w-full flex items-center gap-3 p-4 rounded-2xl border transition-all active:scale-[0.99] ${
                active ? 'border-[#2DD4BF]/60 bg-[#2DD4BF]/8' : 'border-border/50 bg-card/60'
              }`}
            >
              <ThemePreview kind={opt.value} active={active} />
              <div className="min-w-0 flex-1 text-left">
                <div className="flex items-center gap-1.5">
                  <opt.icon className="h-4 w-4 text-[#2DD4BF]" />
                  <p className="text-[13px] font-bold text-foreground">{opt.label}</p>
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5">{opt.desc}</p>
              </div>
              <div
                className={`shrink-0 grid place-items-center h-6 w-6 rounded-full border transition-all ${
                  active ? 'border-[#2DD4BF] bg-[#2DD4BF]' : 'border-border'
                }`}
              >
                {active && <Check className="h-3.5 w-3.5 text-[#0B0F1A]" strokeWidth={3} />}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ThemePreview({ kind, active }: { kind: 'system' | 'dark' | 'light'; active?: boolean }) {
  const bg = kind === 'light' ? '#F4F7FB' : '#000000';
  const fg = kind === 'light' ? '#0F172A' : '#fff';
  const accent = '#2DD4BF';
  return (
    <div
      className="shrink-0 w-12 h-14 rounded-lg overflow-hidden border"
      style={{
        background: kind === 'system' ? `linear-gradient(135deg, #000 50%, #F4F7FB 50%)` : bg,
        borderColor: active ? accent : 'hsl(var(--border))',
      }}
    >
      <div className="h-2 w-6 mx-auto mt-2 rounded-full" style={{ background: accent, opacity: 0.85 }} />
      <div className="h-1 w-8 mx-auto mt-1.5 rounded-full" style={{ background: fg, opacity: 0.3 }} />
      <div className="h-1 w-5 mx-auto mt-1 rounded-full" style={{ background: fg, opacity: 0.2 }} />
    </div>
  );
}

/* ── Step 6 — Permission ── */
function StepNotificationPermission({
  onEnable, onSkip,
}: { onEnable: () => void; onSkip: () => void }) {
  const benefits = [
    { icon: BellRing,   text: 'Receive market open and close alerts' },
    { icon: BarChart3,  text: 'Track watchlist movements' },
  ];

  return (
    <div className="flex flex-col items-center text-center pt-4 pb-4">
      <motion.div
        animate={{ y: [0, -6, 0] }}
        transition={{ duration: 2.4, ease: 'easeInOut', repeat: Infinity }}
        className="relative mb-6"
      >
        <div
          className="absolute inset-0 rounded-full blur-2xl opacity-70"
          style={{ background: 'radial-gradient(circle, rgba(45,212,191,0.6) 0%, transparent 70%)' }}
        />
        <div
          className="relative w-20 h-20 rounded-3xl grid place-items-center border"
          style={{
            background: 'linear-gradient(135deg, rgba(45,212,191,0.22), rgba(34,211,238,0.10))',
            borderColor: 'rgba(45,212,191,0.35)',
          }}
        >
          <BellRing className="w-10 h-10 text-[#2DD4BF]" strokeWidth={2.2} />
        </div>
      </motion.div>

      <h1 className="text-[26px] font-black text-foreground tracking-tight">Stay ahead of the market</h1>
      <p className="text-[13px] text-muted-foreground mt-2 max-w-[320px]">
        Enable notifications to get timely, personalized market intelligence.
        {' '}
        {typeof window !== 'undefined' && (window as any).Capacitor?.isNativePlatform?.()
          ? 'Your phone will ask for permission next.'
          : 'Your browser will ask for permission next.'}
      </p>

      <div className="w-full max-w-sm mt-7 space-y-2.5">
        {benefits.map((b, i) => (
          <motion.div
            key={b.text}
            initial={{ opacity: 0, x: -10 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: i * 0.06, duration: 0.3 }}
            className="flex items-center gap-3 px-4 py-3 rounded-xl border border-border/50 bg-card/60 text-left"
          >
            <div className="shrink-0 w-8 h-8 rounded-lg grid place-items-center bg-[#2DD4BF]/12">
              <b.icon className="h-4 w-4 text-[#2DD4BF]" />
            </div>
            <span className="text-[12px] text-foreground/85 font-medium">{b.text}</span>
          </motion.div>
        ))}
      </div>

      <button
        onClick={() => { haptics.medium(); onEnable(); }}
        className="mt-8 w-full max-w-sm h-12 rounded-2xl font-bold text-[14px] text-[#0B0F1A] active:scale-[0.98] flex items-center justify-center gap-2"
        style={{
          background: 'linear-gradient(135deg, #2DD4BF 0%, #22D3EE 100%)',
          boxShadow: '0 8px 28px -8px rgba(45,212,191,0.55)',
        }}
      >
        <BellRing className="h-4 w-4" /> Enable Notifications
      </button>
      <button
        onClick={() => { haptics.light(); onSkip(); }}
        className="mt-3 text-[12px] font-semibold text-muted-foreground active:text-foreground"
      >
        Maybe Later
      </button>
    </div>
  );
}

/* ── Step 7 — Complete ── */
function StepComplete({ name }: { name: string }) {
  const first = (name || '').trim().split(/\s+/)[0];
  return (
    <div className="flex flex-col items-center text-center pt-6 pb-8">
      <motion.div
        initial={{ scale: 0.6, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ duration: 0.45, ease: 'backOut' }}
        className="relative mb-7"
      >
        <div
          className="absolute inset-0 rounded-full blur-2xl opacity-70"
          style={{ background: 'radial-gradient(circle, rgba(45,212,191,0.55) 0%, transparent 70%)' }}
        />
        <div
          className="relative w-24 h-24 rounded-full grid place-items-center border"
          style={{
            background: 'linear-gradient(135deg, rgba(45,212,191,0.22), rgba(34,211,238,0.10))',
            borderColor: 'rgba(45,212,191,0.35)',
          }}
        >
          <Check className="w-12 h-12 text-[#2DD4BF]" strokeWidth={3} />
        </div>
      </motion.div>

      <h1 className="text-[28px] font-black text-foreground tracking-tight">
        {first ? `You're set, ${first}` : 'You\u2019re all set'}
      </h1>
      <p className="text-[14px] text-muted-foreground mt-2 max-w-[300px]">
        Your trading workspace is ready.
      </p>
      <OnboardingPlans />
    </div>
  );
}

const ONBOARDING_PLANS = ['starter_plus', 'trader', 'pro'] as const;

function OnboardingPlans() {
  return (
    <div className="w-full mt-7 text-left space-y-2.5">
      <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground text-center">
        Paid plans · upgrade anytime from Credits
      </p>
      {ONBOARDING_PLANS.map(key => {
        const l = PLAN_LIMITS[key];
        return (
          <div key={key} className="rounded-2xl border border-border/50 bg-card/70 p-3.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[15px] font-bold text-foreground">{l.label}</span>
              <span className="text-[13px] font-mono font-bold text-primary">{l.price}</span>
            </div>
            <ul className="mt-1.5 space-y-1">
              {(key === 'starter_plus' ? planFeatures(key).slice(0, 5) : planAdds(key).slice(0, 4)).map(p => (
                <li key={p.key} className="flex items-start gap-1.5 text-[12px] text-muted-foreground">
                  <Check className="h-3.5 w-3.5 mt-0.5 text-primary shrink-0" />{p.label}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
