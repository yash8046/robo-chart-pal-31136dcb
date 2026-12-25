import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { useSubscription } from '@/hooks/useSubscription';
import { useFeatureEnabled } from '@/lib/featureFlags';
import { MARGIN_DEFAULTS, marginSettings, type MarginSettings } from '@/lib/tools/customMargin';
import { supabase } from '@/integrations/supabase/client';

const cacheKey = (userId: string) => `custom-margin:v1:${userId}`;
function readCache(userId: string): MarginSettings | undefined {
  try {
    const raw = localStorage.getItem(cacheKey(userId));
    return raw ? marginSettings(JSON.parse(raw)) : undefined;
  } catch { return undefined; }
}
function writeCache(userId: string, settings: MarginSettings) {
  try { localStorage.setItem(cacheKey(userId), JSON.stringify(settings)); } catch { /* no storage: the server copy is used */ }
}

/** The user's margin settings. The copy on the device shows at once, the server's replaces it. */
export function useCustomMargin() {
  const { user } = useAuth();
  const { plan } = useSubscription();
  const client = useQueryClient();
  const userId = user?.id ?? '';
  const enabled = useFeatureEnabled('custom_margin_enabled', false);
  const allowed = plan === 'trader' || plan === 'pro';
  const query = useQuery({
    queryKey: ['custom-margin', userId],
    enabled: !!userId && allowed,
    staleTime: 60_000,
    initialData: () => (userId ? readCache(userId) : undefined),
    initialDataUpdatedAt: 0,
    queryFn: async () => {
      const { data, error } = await supabase.from('custom_margin_settings').select('*').eq('user_id', userId).maybeSingle();
      if (error) throw error;
      const settings = marginSettings(data);
      writeCache(userId, settings);
      return settings;
    },
  });

  /** Saves only the values given; the others stay as they are. */
  const save = async (changes: Partial<MarginSettings>): Promise<MarginSettings> => {
    const { data, error } = await supabase.rpc('save_custom_margin', { _settings: changes });
    if (error) throw error;
    await client.cancelQueries({ queryKey: ['custom-margin', userId] }); // an older answer must not come after this one
    const settings = marginSettings(data);
    writeCache(userId, settings);
    client.setQueryData(['custom-margin', userId], settings);
    return settings;
  };

  const active = enabled && allowed;
  return { settings: query.data, applied: active && query.data ? query.data : MARGIN_DEFAULTS, enabled, allowed, active, loading: query.isLoading, error: query.error, refetch: query.refetch, save };
}
