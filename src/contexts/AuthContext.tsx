import { createContext, useCallback, useContext, useEffect, useMemo, useState, ReactNode } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { useTradingStore } from '@/stores/tradingStore';
import { useCryptoStore } from '@/stores/cryptoStore';
import { applyNativeStartMode, isGuestMode, setGuestMode, subscribeGuestMode } from '@/lib/guestMode';
import { forgetSavedSession, readSavedSession } from '@/lib/savedSession';
import { setActiveCurrency } from '@/lib/exchangeRate';
import { setSmcStorageUserId } from '@/lib/smcStorage';
import { setLearningStorageUserId } from '@/lib/tradingEducation';
import { ensureAuthenticatedAccount } from '@/lib/appleAuthFlow';
import { usesLocalIosPreferences } from '@/lib/iosPrivacy';
import { OPEN_LIST_KEY, WATCHLISTS_KEY } from '@/lib/watchlists';
import { SAVED_BASKETS_KEY } from '@/lib/fno/savedBaskets';
import { Capacitor } from '@capacitor/core';

interface AuthContextType {
  /** Set without a `session` when the app started while the server could not be
   *  reached: the device's account, shown until its session can be checked. */
  user: User | null;
  session: Session | null;
  loading: boolean;
  isGuest: boolean;
  /** True when the signed-in user is a Supabase anonymous (guest) account
   *  that hasn't been claimed with an email yet. Features that require a
   *  real account (AI, plan upgrade, personal push) should gate on this. */
  isAnonymous: boolean;
  enterGuestMode: () => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  session: null,
  loading: true,
  isGuest: false,
  isAnonymous: false,
  enterGuestMode: () => {},
  signOut: async () => {},
});

export const useAuth = () => useContext(AuthContext);

/**
 * Clears all per-user persisted state from zustand stores + localStorage.
 * Called on SIGNED_OUT and when a different user signs in.
 */
function resetUserScopedState({ keepAlerts = false } = {}) {
  try {
    // Clear persisted zustand stores
    localStorage.removeItem('trading-store');
    localStorage.removeItem('crypto-store');
    localStorage.removeItem('algoinsight_guest_region_chosen');
    localStorage.removeItem('display_currency');

    // Clear legacy unscoped tracking keys that cause cross-account data leakage
    const legacyTrackingKeys = [
      'ai_insight_uses', 'backtest_uses', 'watchlist_count', 'drawing_uses',
      'indicator_uses', 'sip_count', 'strategy_uses', 'export_uses',
      'price_alert_count', 'fullscreen_uses', 'explain_chart_uses',
      'stocks_viewed_count', 'missions_completed', 'strategy_info_views',
      'fundamentals_views', 'crypto_views', 'profile_visits', 'avatar_changed',
      'theme_toggled', 'notifications_opened', 'price_alert_triggered',
      'limit_orders_placed', 'mover_taps', 'search_uses', 'region_switched',
      'timeframe_changes', 'magnet_uses', 'crosshair_uses', 'pattern_views',
      'ai_explain_uses', 'sip_executed_count', 'concept_views_unique',
    ];
    for (const key of legacyTrackingKeys) {
      localStorage.removeItem(key);
    }

    // Clear unscoped learning progress
    localStorage.removeItem('algoinsight_learning_progress');

    // Clear ad-free entitlement cache so next account gets fresh ad state
    localStorage.removeItem('__backend_ad_free_entitlement');
    localStorage.removeItem('__billing_subs');

    // Feature caches that are NOT user-scoped in their own module. Without
    // these the next account briefly sees the previous account's alerts,
    // credit balance, pinned tools and saved chart drawings.
    // A guest who signs in keeps the own price alerts: they move to the account.
    if (!keepAlerts) localStorage.removeItem('price_alerts');
    localStorage.removeItem('algoinsight_credits_cache');
    localStorage.removeItem('algoinsight_pinned_tools');
    localStorage.removeItem('algoinsight:chart-prefs-unsaved');
    // Extra watchlists and saved baskets belong to the account, which keeps its own copy.
    for (const key of [WATCHLISTS_KEY, OPEN_LIST_KEY, SAVED_BASKETS_KEY]) localStorage.removeItem(key);
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key && ['chart_drawings', 'algoinsight.subscription:', 'price_alerts:', 'notification_prefs:', 'settings:notif-prefs:'].some((start) => key.startsWith(start))) localStorage.removeItem(key);
    }
  } catch {}

  // Reset in-memory zustand state to defaults
  setActiveCurrency('INR');
  useTradingStore.setState({
    balance: 10000000,
    initialBalance: 10000000,
    positions: [],
    trades: [],
    watchlist: [],
    watchlistLoaded: false,
    currentChartPrice: 0,
    selectedSymbol: 'NIFTY 50',
  });
  useCryptoStore.setState({
    balance: 10000000,
    initialBalance: 10000000,
    positions: [],
    trades: [],
    // L5 fix: clear stale limit/bracket orders so a guest's pending crypto
    // orders never bleed into the next signed-in user's session.
    limitOrders: [],
  } as any);
}

/**
 * On first sign-in (or for legacy accounts still on 'default'), pick a random
 * preset avatar so each account starts with a unique look. The user can change
 * it any time from the avatar picker.
 *
 * IMPORTANT: This must NEVER overwrite a user's explicit choice. We check
 * (a) the localStorage override written by AvatarPicker, and (b) the persisted
 * `profiles.avatar_preset` row, before falling back to a random pick.
 */
async function assignRandomAvatarIfMissing(user: User | null) {
  if (!user) return;
  if (usesLocalIosPreferences()) {
    if (!localStorage.getItem(`avatar_preset:${user.id}`)) {
      const { pickRandomAvatarPresetId } = await import('@/lib/gamificationEngine');
      localStorage.setItem(`avatar_preset:${user.id}`, pickRandomAvatarPresetId(user.id));
    }
    return;
  }
  try {
    const metaCurrent = (user.user_metadata as { avatar_preset?: string } | null)?.avatar_preset;
    if (metaCurrent && metaCurrent !== 'default') return;

    // Respect a local override (set immediately when user picks an avatar —
    // survives stale cached JWT metadata after reload).
    try {
      const override = localStorage.getItem(`avatar_preset:${user.id}`);
      if (override && override !== 'default') {
        // Re-sync server-side metadata so future reads are consistent, but
        // never clobber the user's choice.
        supabase.auth.updateUser({ data: { avatar_preset: override } }).catch(() => {});
        return;
      }
    } catch {}

    // Check the profiles row before randomising — the user may have picked
    // an avatar on a previous device/session.
    const { data: prof } = await supabase
      .from('profiles')
      .select('avatar_preset')
      .eq('id', user.id)
      .maybeSingle();
    const profCurrent = (prof as { avatar_preset?: string | null } | null)?.avatar_preset;
    if (profCurrent && profCurrent !== 'default') {
      try { localStorage.setItem(`avatar_preset:${user.id}`, profCurrent); } catch {}
      supabase.auth.updateUser({ data: { avatar_preset: profCurrent } }).catch(() => {});
      return;
    }

    const { pickRandomAvatarPresetId } = await import('@/lib/gamificationEngine');
    const next = pickRandomAvatarPresetId(user.id);
    try { localStorage.setItem(`avatar_preset:${user.id}`, next); } catch {}
    await supabase.auth.updateUser({ data: { avatar_preset: next } });
    await supabase.from('profiles').upsert({ id: user.id, email: user.email, avatar_preset: next }, { onConflict: 'id' });
  } catch {}
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [isGuest, setIsGuest] = useState<boolean>(() => {
    // Native (Android/iOS) must land on the stocks dashboard on cold
    // start, never on the login page. Settle guest mode synchronously so
    // the very first render of ProtectedRoute already sees it.
    if (Capacitor.isNativePlatform()) applyNativeStartMode();
    return isGuestMode();
  });

  // Keep React state in sync with the guestMode flag (changed from other modules).
  useEffect(() => subscribeGuestMode((on) => setIsGuest(on)), []);

  // A real authenticated session always wins over guest mode.
  useEffect(() => {
    if (!user) return;
    if (isGuestMode()) setGuestMode(false);
    try { localStorage.removeItem('algoinsight_guest_region_chosen'); } catch {}
  }, [user]);

  const enterGuestMode = useCallback(() => {
    // Wipe any leftover data from a previous account so guests start clean
    // (no stale crypto limit orders, paper positions, watchlist, etc.).
    resetUserScopedState();
    setGuestMode(true);
    setIsGuest(true);
  }, []);

  /**
   * If the signed-in user is banned, sign them out and route to /banned.
   * Returns true if the user was banned (caller should stop further setup).
   */
  const enforceBanIfNeeded = useCallback(async (): Promise<boolean> => {
    try {
      const { data, error } = await (supabase as any).rpc('check_my_ban_status');
      if (error || !data || data.is_banned !== true) return false;
      // Persist info so /banned can show reason after the signOut wipes session
      try {
        const { setBanInfo } = await import('@/pages/BannedPage');
        setBanInfo({
          reason: data.reason ?? null,
          banned_at: data.banned_at ?? null,
          expires_at: data.expires_at ?? null,
        });
      } catch {}
      setSession(null);
      setUser(null);
      try { await supabase.auth.signOut(); } catch {}
      try {
        if (!window.location.hash.startsWith('#/banned')) {
          window.location.hash = '#/banned';
        }
      } catch {}
      return true;
    } catch {
      return false;
    }
  }, []);

  useEffect(() => {
    let prevUserId: string | null = null;
    let readyUserId: string | null = null;
    let disposed = false;
    let authRevision = 0;
    // Account shown from the saved session, not yet confirmed by the server.
    let restoredUserId: string | null = null;
    let signedInOnce = false;

    const markReady = (userId: string | null) => {
      readyUserId = userId;
      restoredUserId = null;
      if (userId) signedInOnce = true;
    };

    /**
     * "No session" at startup while one is still saved means its token could
     * not be refreshed. Keep that account on screen without a `session`; the
     * auth client keeps retrying and reports TOKEN_REFRESHED or SIGNED_OUT.
     */
    const restoreSavedUser = (): boolean => {
      const saved = readSavedSession();
      if (!saved) return false;
      prevUserId = restoredUserId = saved.user.id;
      setSmcStorageUserId(prevUserId);
      setLearningStorageUserId(prevUserId);
      setUser(saved.user);
      setLoading(false);
      return true;
    };

    // On NATIVE (Android/iOS) every signed-out boot — first launch or any
    // subsequent one after sign-out / expired token — enters client-side
    // guest mode so the user lands on the stocks dashboard, never the
    // login page. Trades, watchlist and positions go through the existing
    // local Dexie store (src/lib/localDb). AI features prompt sign-in via
    // the aiGate helper. On a plan upgrade the local state is synced to
    // the cloud by upgradeSync.ts.
    // On WEB we still keep the public landing page for Google
    // verification + SEO; guest mode kicks in from ProtectedRoute when
    // the visitor opens a specific content route.
    const enterGuestIfSignedOutBoot = () => {
      if (signedInOnce || isGuestMode() || !Capacitor.isNativePlatform()) return;
      setGuestMode(true);
      setIsGuest(true);
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (disposed) return;
      const revision = ++authRevision;
      if (event === 'INITIAL_SESSION' && !session && restoreSavedUser()) return;
      const newUserId = session?.user?.id ?? null;
      const recovered = !!newUserId && newUserId === restoredUserId;
      // Supabase can emit SIGNED_IN again when an existing session regains focus.
      // This is revalidation, not a new login: keep the mounted route and state.
      if (event === 'SIGNED_IN' && newUserId && newUserId === readyUserId) {
        setSession(session);
        setUser(current => current?.id === newUserId ? current : session?.user ?? null);
        setLoading(false);
        setTimeout(() => { if (!disposed && revision === authRevision) enforceBanIfNeeded(); }, 0);
        return;
      }
      // Namespace SMC localStorage by user so settings don't leak across accounts on shared devices.
      setSmcStorageUserId(newUserId);
      // Learning progress is per-account too — otherwise a second account on the
      // same device inherits the first account's learning achievements.
      setLearningStorageUserId(newUserId);

      // Reset state on signout, user-switch, OR guest → signed-in transition.
      // BUG-16 fix: previously a guest who placed orders / accumulated balance
      // in localStorage would carry that state into their first sign-in render
      // because prevUserId was null and isUserSwitch evaluated false. We now
      // also reset when entering an authenticated session from guest mode so
      // the new account starts clean before loadFromDB hydrates it.
      const isUserSwitch = !!(newUserId && prevUserId && newUserId !== prevUserId);
      const wasGuest = isGuestMode();
      const isFirstSignIn = event === 'SIGNED_IN' && !prevUserId && wasGuest;
      let detachPromise: Promise<void> | null = null;
      if (event === 'SIGNED_OUT' || isUserSwitch || isFirstSignIn) {
        const oldUserId = prevUserId;
        supabase.removeAllChannels();
        detachPromise = import('@/lib/pushNotifications')
          .then(m => m.detachPushNotifications(oldUserId))
          .catch(() => {});
        resetUserScopedState({ keepAlerts: isFirstSignIn });
      }

      // Init push notifications on sign-in (deferred to avoid auth deadlocks)
      if (event === 'SIGNED_IN' && newUserId && !recovered) {
        setLoading(true);
        // Claim the id SYNCHRONOUSLY: a second auth event can arrive before the
        // deferred work below runs, and a stale prevUserId there would either
        // wipe the new account's state or skip the reset on a real switch.
        prevUserId = newUserId;
        // Defer ban check so it doesn't deadlock the auth callback.
        setTimeout(async () => {
          if (disposed || revision !== authRevision) return;
          const banned = await enforceBanIfNeeded();
          if (disposed || revision !== authRevision) return;
          if (banned) { setLoading(false); return; }
          try {
            if (session?.user) await ensureAuthenticatedAccount(session.user);
          } catch (error) {
            console.error('[Auth] Account setup reconciliation failed', error);
          }
          if (disposed || revision !== authRevision) return;
          markReady(newUserId);
          setSession(session);
          setUser(session?.user ?? null);
          setLoading(false);
          import('@/lib/adService').then(m => {
            m.setAuthenticatedForAds(true);
            m.suppressAdsFor(3_000);
            m.skipStartupAdsFor(4_000);
          }).catch(() => {});
          // Ensure prior user's token detach completes BEFORE we re-register
          // for this new user — otherwise listeners can be torn down right
          // after the new register() call and the FCM token is never saved.
          (async () => {
            try { if (detachPromise) await detachPromise; } catch {}
            try {
              const m = await import('@/lib/pushNotifications');
              await m.initPushNotifications(newUserId);
              // Every login → force-refresh the FCM/APNs token so
              // reinstall / token-rotation / cross-device sign-in flows
              // always end up with an up-to-date device_tokens row.
              await m.refreshPushTokenForUser(newUserId);
            } catch {}
          })();
          import('@/lib/analytics').then(m => m.setAnalyticsUserId(newUserId)).catch(() => {});
          assignRandomAvatarIfMissing(session?.user ?? null);
          // Signing back in during the 30-day window revokes a pending
          // account-deletion request (App Store / Play Store requirement).
          (async () => {
            try {
              const { data } = await (supabase as any).rpc('cancel_my_account_deletion');
              if (data === true) {
                const { toast } = await import('sonner');
                toast.success('Welcome back — your scheduled account deletion has been cancelled.');
              }
            } catch { /* non-fatal */ }
          })();
        }, 0);
        return;
      }
      if (event === 'SIGNED_OUT') {
        import('@/lib/displayName').then(m => m.clearCanonicalName()).catch(() => {});
        import('@/lib/adService').then(m => m.setAuthenticatedForAds(false)).catch(() => {});
        import('@/lib/analytics').then(m => m.setAnalyticsUserId(null)).catch(() => {});
      }

      prevUserId = newUserId;
      if (!newUserId) enterGuestIfSignedOutBoot();
      markReady(newUserId);
      setSession(session);
      setUser(session?.user ?? null);
      setLoading(false);

      // The connection is back for an account restored offline: run the server
      // checks the start could not, then replace what its screens failed to load.
      // Deferred like the sign-in work above to avoid auth deadlocks.
      if (recovered) {
        setTimeout(async () => {
          if (disposed || await enforceBanIfNeeded()) return;
          if (disposed || readyUserId !== newUserId) return;
          import('@/lib/adService').then(m => m.setAuthenticatedForAds(true)).catch(() => {});
          void useTradingStore.getState().loadFromDB();
          void useCryptoStore.getState().loadFromDB();
        }, 0);
      }
    });

    const initialRevision = authRevision;
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (disposed || authRevision !== initialRevision) return;
      if (!session && restoreSavedUser()) return;
      prevUserId = session?.user?.id ?? null;
      setSmcStorageUserId(prevUserId);
      setLearningStorageUserId(prevUserId);
      // Re-check ban on every cold start (covers users who were banned while signed in).
      if (session?.user) {
        const banned = await enforceBanIfNeeded();
        if (disposed || authRevision !== initialRevision) return;
        if (banned) {
          setSession(null);
          setUser(null);
          setLoading(false);
          return;
        }
        try {
          await ensureAuthenticatedAccount(session.user);
        } catch (error) {
          console.error('[Auth] Account setup reconciliation failed', error);
        }
      }

      if (!session?.user) enterGuestIfSignedOutBoot();
      else try { localStorage.setItem('algoinsight_seen_before', '1'); } catch {}

      import('@/lib/adService').then(m => m.setAuthenticatedForAds(!!session?.user)).catch(() => {});
      markReady(session?.user?.id ?? null);
      setSession(session);
      setUser(session?.user ?? null);
      setLoading(false);
    }).catch(() => {
      if (disposed || authRevision !== initialRevision || restoreSavedUser()) return;
      enterGuestIfSignedOutBoot();
      setLoading(false);
    });

    return () => { disposed = true; subscription.unsubscribe(); };
  }, [enforceBanIfNeeded]);

  // Push token liveness: a session restored from storage never emits
  // SIGNED_IN, so registration must also run on cold start and on app resume.
  // Without this, a token dropped by FCM rotation / server stale-cleanup is
  // never re-created and the user gets in-app notifications but no push.
  // Waits for a session: without one these calls would run as a visitor, and an
  // account restored offline needs them once its connection returns.
  const confirmedUserId = session ? user?.id : undefined;
  useEffect(() => {
    const uid = confirmedUserId;
    if (!uid) return;
    let disposed = false;
    let removeResume: (() => void) | null = null;

    const ensure = () => {
      import('@/lib/pushNotifications')
        .then(m => { if (!disposed) return m.ensurePushRegistration(uid); })
        .catch(() => {});
      // Account region decides ₹ vs $ on every screen. Re-apply it on cold
      // start and resume so a stale saved value (or opening straight into a
      // stock from a notification) can never leave India accounts on $.
      import('@/lib/accountCurrency')
        .then(m => { if (!disposed) return m.syncAccountCurrency(uid); })
        .catch(() => {});
    };
    ensure();

    (async () => {
      try {
        const { Capacitor } = await import('@capacitor/core');
        if (!Capacitor.isNativePlatform()) return;
        const { App } = await import('@capacitor/app');
        const handle = await App.addListener('appStateChange', ({ isActive }) => {
          if (isActive) ensure();
        });
        if (disposed) handle.remove();
        else removeResume = () => handle.remove();
      } catch { /* ignore */ }
    })();

    return () => { disposed = true; removeResume?.(); };
  }, [confirmedUserId]);

  useEffect(() => {
    if (!user?.id) return;



    const channel = supabase
      .channel(`ban-enforcement-${user.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'user_bans', filter: `user_id=eq.${user.id}` },
        (payload) => {
          if (payload.eventType === 'DELETE') return;
          enforceBanIfNeeded();
        }
      )
      .subscribe();

    // Fallback for mobile/background sessions if realtime delivery is delayed.
    // The realtime channel above is the primary signal, so this only needs to
    // be a slow safety net — a 1-minute poll burned a request per minute per
    // signed-in device for the whole session (battery + backend load).
    const interval = window.setInterval(() => {
      if (document.hidden) return; // never poll while backgrounded
      enforceBanIfNeeded();
    }, 5 * 60_000);

    return () => {
      window.clearInterval(interval);
      supabase.removeChannel(channel);
    };
  }, [enforceBanIfNeeded, user?.id]);

  const signOut = useCallback(async () => {
    const currentUserId = user?.id;
    // The auth client refuses to sign out while it cannot refresh the token,
    // which would bring an account restored offline back on the next start.
    if (!session) forgetSavedSession();
    await import('@/lib/pushNotifications').then(m => m.detachPushNotifications(currentUserId)).catch(() => {});
    supabase.removeAllChannels();
    resetUserScopedState();
    await supabase.auth.signOut();
    // On native, drop the user back onto the stocks dashboard in guest mode
    // instead of the login page — matches the first-open experience.
    try {
      const { Capacitor } = await import('@capacitor/core');
      if (Capacitor.isNativePlatform()) {
        setGuestMode(true);
        setIsGuest(true);
      } else {
        setGuestMode(false);
      }
    } catch { setGuestMode(false); }
  }, [user?.id, session]);

  // Guest users have no server session; everything is local-only. The
  // `isAnonymous` field is kept for API stability but will stay false in
  // the current (client-only guest) model.
  const isAnonymous = false;

  // Stable identity: without this every consumer of useAuth() re-rendered on
  // any provider state change (including silent token refreshes).
  const value = useMemo(
    () => ({ user, session, loading, isGuest, isAnonymous, enterGuestMode, signOut }),
    [user, session, loading, isGuest, isAnonymous, enterGuestMode, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
