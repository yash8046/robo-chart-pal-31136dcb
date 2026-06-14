import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

export type AppRole = 'super_admin' | 'admin' | 'moderator' | 'support' | 'analyst';

// Module-level cache so nested AdminGuards don't refetch on every navigation.
// Keyed by user id; cleared on user change.
const rolesCache = new Map<string, AppRole[]>();
const inflight = new Map<string, Promise<AppRole[]>>();

async function fetchRoles(userId: string): Promise<AppRole[]> {
  if (rolesCache.has(userId)) return rolesCache.get(userId)!;
  if (inflight.has(userId)) return inflight.get(userId)!;
  const p = (async () => {
    try {
      const { data, error } = await (supabase as any).rpc('current_user_roles');
      if (error) throw error;
      const roles: AppRole[] = Array.isArray(data)
        ? data.map((r: any) => (typeof r === 'string' ? r : r.current_user_roles))
        : [];
      // Only cache on a successful response — never cache a network-failure empty result,
      // otherwise an Android cold-start blip would lock admin out until app restart.
      rolesCache.set(userId, roles);
      return roles;
    } catch (e) {
      console.warn('[useAdminRole] fetch failed, will retry next mount:', e);
      return [];
    } finally {
      inflight.delete(userId);
    }
  })();
  inflight.set(userId, p);
  return p;
}

export function useAdminRole() {
  const { user, loading: authLoading } = useAuth();
  const cached = user?.id ? rolesCache.get(user.id) : undefined;
  const [roles, setRoles] = useState<AppRole[]>(cached ?? []);
  const [loading, setLoading] = useState(!cached);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      rolesCache.clear();
      setRoles([]);
      setLoading(false);
      return;
    }
    const cachedNow = rolesCache.get(user.id);
    if (cachedNow) {
      setRoles(cachedNow);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    fetchRoles(user.id).then((r) => {
      if (cancelled) return;
      setRoles(r);
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [user, authLoading]);

  const isAdmin = roles.length > 0;
  const isSuperAdmin = roles.includes('super_admin');
  const has = (r: AppRole | AppRole[]) => {
    if (isSuperAdmin) return true;
    if (Array.isArray(r)) return r.some((x) => roles.includes(x));
    return roles.includes(r);
  };

  return { roles, isAdmin, isSuperAdmin, has, loading };
}
