import { createContext, useCallback, useContext, useEffect, useState, ReactNode } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { useTradingStore } from '@/stores/tradingStore';
import { useCryptoStore } from '@/stores/cryptoStore';

const AUTH_BOOT_TIMEOUT_MS = 3500;

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  session: null,
  loading: true,
  signOut: async () => {},
});

export const useAuth = () => useContext(AuthContext);

/**
 * Clears all per-user persisted state from zustand stores + localStorage.
 * Called on SIGNED_OUT and when a different user signs in.
 */
function resetUserScopedState() {
  try {
    // Clear persisted zustand stores
    localStorage.removeItem('trading-store');
    localStorage.removeItem('crypto-store');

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
  } catch {}

  // Reset in-memory zustand state to defaults
  useTradingStore.setState({
    balance: 1000000,
    initialBalance: 1000000,
    positions: [],
    trades: [],
    watchlist: [],
    watchlistLoaded: false,
    currentChartPrice: 0,
    selectedSymbol: 'NIFTY 50',
  });
  useCryptoStore.setState({
    balance: 1000000,
    initialBalance: 1000000,
    positions: [],
    trades: [],
  } as any);
}

/**
 * On first sign-in (or for legacy accounts still on 'default'), pick a random
 * preset avatar so each account starts with a unique look. The user can change
 * it any time from the avatar picker.
 */
async function assignRandomAvatarIfMissing(user: User | null) {
  if (!user) return;
  try {
    const current = (user.user_metadata as { avatar_preset?: string } | null)?.avatar_preset;
    if (current && current !== 'default') return;
    const { pickRandomAvatarPresetId } = await import('@/lib/gamificationEngine');
    const next = pickRandomAvatarPresetId(user.id);
    await supabase.auth.updateUser({ data: { avatar_preset: next } });
    await supabase.from('profiles').update({ avatar_preset: next }).eq('id', user.id);
  } catch {}
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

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
    let mounted = true;

    const applySession = (nextSession: Session | null) => {
      if (!mounted) return;
      prevUserId = nextSession?.user?.id ?? null;
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      setLoading(false);
    };

    const bootTimeout = window.setTimeout(() => {
      // Never leave Android/WebView trapped behind the preload skeleton if
      // storage/session restoration or the first backend call is slow.
      if (mounted) setLoading(false);
    }, AUTH_BOOT_TIMEOUT_MS);

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      const newUserId = session?.user?.id ?? null;

      // Reset state on signout, or when switching to a different user
      if (event === 'SIGNED_OUT' || (newUserId && prevUserId && newUserId !== prevUserId)) {
        const oldUserId = prevUserId;
        supabase.removeAllChannels();
        import('@/lib/pushNotifications').then(m => m.detachPushNotifications(oldUserId)).catch(() => {});
        resetUserScopedState();
      }

      // Init push notifications on sign-in (deferred to avoid auth deadlocks)
      if (event === 'SIGNED_IN' && newUserId) {
        applySession(session);
        // Defer ban check so it doesn't deadlock the auth callback or block UI.
        setTimeout(async () => {
          const banned = await enforceBanIfNeeded();
          if (banned) return;
          import('@/lib/adService').then(m => {
            m.setAuthenticatedForAds(true);
            m.suppressAdsFor(3_000);
            m.skipStartupAdsFor(45_000);
          }).catch(() => {});
          import('@/lib/pushNotifications').then(m => m.initPushNotifications(newUserId)).catch(() => {});
          import('@/lib/analytics').then(m => m.setAnalyticsUserId(newUserId)).catch(() => {});
          assignRandomAvatarIfMissing(session?.user ?? null);
        }, 0);
        return;
      }
      if (event === 'SIGNED_OUT') {
        import('@/lib/adService').then(m => m.setAuthenticatedForAds(false)).catch(() => {});
        import('@/lib/analytics').then(m => m.setAnalyticsUserId(null)).catch(() => {});
      }

      applySession(session);
    });

    supabase.auth.getSession().then(async ({ data: { session } }) => {
      applySession(session);
      window.clearTimeout(bootTimeout);
      // Re-check ban on every cold start, but never block first render.
      if (session?.user) setTimeout(() => enforceBanIfNeeded(), 0);
      import('@/lib/adService').then(m => m.setAuthenticatedForAds(!!session?.user)).catch(() => {});
    }).catch(() => {
      applySession(null);
      window.clearTimeout(bootTimeout);
    });

    return () => {
      mounted = false;
      window.clearTimeout(bootTimeout);
      subscription.unsubscribe();
    };
  }, [enforceBanIfNeeded]);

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
    const interval = window.setInterval(() => {
      enforceBanIfNeeded();
    }, 60_000);

    return () => {
      window.clearInterval(interval);
      supabase.removeChannel(channel);
    };
  }, [enforceBanIfNeeded, user?.id]);

  const signOut = async () => {
    const currentUserId = user?.id;
    await import('@/lib/pushNotifications').then(m => m.detachPushNotifications(currentUserId)).catch(() => {});
    supabase.removeAllChannels();
    resetUserScopedState();
    await supabase.auth.signOut();
  };

  return (
    <AuthContext.Provider value={{ user, session, loading, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}
