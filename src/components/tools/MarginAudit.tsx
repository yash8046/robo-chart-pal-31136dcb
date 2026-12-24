import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { AdminError, RefreshButton } from '@/components/admin/AdminPage';
import { supabase } from '@/integrations/supabase/client';
import { errorMessage } from '@/lib/adminRequests';

const text = (value: unknown) => (value == null ? 'not set' : typeof value === 'object' ? JSON.stringify(value) : String(value));
/** Only the settings that differ, as "name: old to new". */
function changes(before: unknown, after: unknown): string[] {
  const a = (before ?? {}) as Record<string, unknown>;
  const b = (after ?? {}) as Record<string, unknown>;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => text(a[k]) !== text(b[k])).map((k) => `${k.replace(/_/g, ' ')}: ${text(a[k])} to ${text(b[k])}`);
}

export default function MarginAudit() {
  const q = useQuery({
    queryKey: ['admin-margin-audit'],
    queryFn: async () => {
      const { data, error } = await supabase.from('custom_margin_audit').select('*').order('created_at', { ascending: false }).limit(100);
      if (error) throw error;
      return data;
    },
  });
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-3"><h2 className="text-sm font-semibold">Custom margin changes</h2><RefreshButton onClick={() => { void q.refetch(); }} loading={q.isFetching} /></div>
      <AdminError message={q.error && errorMessage(q.error)} onRetry={() => { void q.refetch(); }} />
      {!q.data?.length ? <p className="py-6 text-center text-sm text-muted-foreground">{q.isLoading ? 'Loading…' : q.error ? 'Could not load the changes.' : 'No user changed their margin yet.'}</p> : (
        <ul className="divide-y divide-border/50">
          {q.data.map((r) => (
            <li key={r.id} className="space-y-1 py-3 text-xs">
              <div className="flex flex-wrap justify-between gap-2"><Link to={`/admin/users?user=${r.user_id}`} className="text-primary hover:underline">Open user</Link><span className="text-muted-foreground">{new Date(r.created_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</span></div>
              {changes(r.old_settings, r.new_settings).map((line) => <p key={line} className="break-words">{line}</p>)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
