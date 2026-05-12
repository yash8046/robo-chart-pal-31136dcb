import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

export type AppRole = 'super_admin' | 'admin' | 'moderator' | 'support' | 'analyst';

export function useAdminRole() {
  const { user, loading: authLoading } = useAuth();
  const [roles, setRoles] = useState<AppRole[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (authLoading) return;
    if (!user) { setRoles([]); setLoading(false); return; }
    let cancelled = false;
    (async () => {
      const { data } = await (supabase as any).rpc('current_user_roles');
      if (cancelled) return;
      setRoles(Array.isArray(data) ? data.map((r: any) => (typeof r === 'string' ? r : r.current_user_roles)) : []);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [user, authLoading]);

  const isAdmin = roles.length > 0;
  const isSuperAdmin = roles.includes('super_admin');
  const has = (r: AppRole) => roles.includes(r) || isSuperAdmin;

  return { roles, isAdmin, isSuperAdmin, has, loading };
}
