import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Search, Loader2, ChevronLeft, ChevronRight, Globe2, MapPin, Bell, Languages, RefreshCw, Download } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

interface Row {
  id: string;
  email: string;
  full_name: string | null;
  country: string | null;
  contact_number: string | null;
  gender: string | null;
  preferred_language: string | null;
  theme_preference: string | null;
  user_region: 'INDIA' | 'GLOBAL' | string;
  display_currency: 'INR' | 'USD' | string;
  region_chosen_at: string | null;
  notification_markets: string[];
  notification_timezone: string;
  onboarding_completed: boolean;
  onboarding_completed_at: string | null;
  created_at: string;
  last_sign_in_at: string | null;
}

interface Stats {
  total_users: number;
  by_region: Record<string, number>;
  by_currency: Record<string, number>;
  by_market: Record<string, number>;
  onboarded: number;
  region_chosen: number;
}

const PAGE_SIZE = 25;

const REGION_FILTERS: { key: 'all' | 'INDIA' | 'GLOBAL'; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'INDIA', label: 'India' },
  { key: 'GLOBAL', label: 'Global' },
];

const MARKET_LABEL: Record<string, string> = {
  IN_STOCKS: 'Indian Stocks',
  US_STOCKS: 'US Stocks',
  CRYPTO: 'Crypto',
};

export default function AdminUserRegionsPage() {
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [region, setRegion] = useState<typeof REGION_FILTERS[number]['key']>('all');
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [stats, setStats] = useState<Stats | null>(null);
  const [selected, setSelected] = useState<Row | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => { setPage(0); }, [debounced, region]);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await (supabase as any).rpc('admin_list_user_regions', {
      _search: debounced || null,
      _region: region === 'all' ? null : region,
      _limit: PAGE_SIZE,
      _offset: page * PAGE_SIZE,
    });
    if (error) toast({ title: 'Failed to load users', description: error.message, variant: 'destructive' });
    else {
      setRows(data?.rows ?? []);
      setTotal(data?.total ?? 0);
    }
    setLoading(false);
  }, [debounced, page, region]);

  const loadStats = useCallback(async () => {
    const { data, error } = await (supabase as any).rpc('admin_user_region_stats');
    if (!error && data) setStats(data as Stats);
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadStats(); }, [loadStats]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const exportCsv = async () => {
    const { data, error } = await (supabase as any).rpc('admin_list_user_regions', {
      _search: debounced || null,
      _region: region === 'all' ? null : region,
      _limit: 5000,
      _offset: 0,
    });
    if (error) { toast({ title: 'Export failed', description: error.message, variant: 'destructive' }); return; }
    const all: Row[] = data?.rows ?? [];
    const header = ['Email','Full Name','Region','Currency','Markets','Timezone','Country','Language','Onboarded','Region Chosen At','Joined'];
    const lines = [header.join(',')].concat(all.map((r) => [
      r.email, r.full_name ?? '', r.user_region, r.display_currency,
      (r.notification_markets || []).join('|'), r.notification_timezone ?? '',
      r.country ?? '', r.preferred_language ?? '',
      r.onboarding_completed ? 'yes' : 'no',
      r.region_chosen_at ?? '', r.created_at,
    ].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')));
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `user-regions-${Date.now()}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold tracking-tight">User Data & Market Interest</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            View profile data, selected region, currency, and notification market preferences for each user.
          </p>
        </div>
        <div className="flex gap-2 shrink-0">
          <Button size="sm" variant="outline" onClick={() => { load(); loadStats(); }}>
            <RefreshCw className={cn('h-3.5 w-3.5 mr-1.5', loading && 'animate-spin')} /> Refresh
          </Button>
          <Button size="sm" variant="outline" onClick={exportCsv}>
            <Download className="h-3.5 w-3.5 mr-1.5" /> Export CSV
          </Button>
        </div>
      </div>

      {/* Stats summary */}
      {stats && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard icon={<Globe2 className="h-4 w-4" />} label="Total Users" value={stats.total_users.toLocaleString()} />
          <StatCard
            icon={<MapPin className="h-4 w-4" />}
            label="By Region"
            value={`IN ${stats.by_region?.INDIA || 0} · GL ${stats.by_region?.GLOBAL || 0}`}
            sub={`Region chosen: ${stats.region_chosen}`}
          />
          <StatCard
            icon={<Languages className="h-4 w-4" />}
            label="By Currency"
            value={`₹ ${stats.by_currency?.INR || 0} · $ ${stats.by_currency?.USD || 0}`}
          />
          <StatCard
            icon={<Bell className="h-4 w-4" />}
            label="Market Interest"
            value={`IN ${stats.by_market?.IN_STOCKS || 0} · US ${stats.by_market?.US_STOCKS || 0} · ₿ ${stats.by_market?.CRYPTO || 0}`}
            sub={`Onboarded: ${stats.onboarded}`}
          />
        </div>
      )}

      <Card className="border-white/5 bg-white/[0.02] p-3 space-y-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search by email or name…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="border-white/5 bg-transparent pl-9"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {REGION_FILTERS.map((f) => {
            const active = region === f.key;
            const count = f.key === 'all'
              ? stats?.total_users ?? 0
              : stats?.by_region?.[f.key] ?? 0;
            return (
              <Button
                key={f.key}
                size="sm"
                variant={active ? 'secondary' : 'outline'}
                className="h-auto min-h-8 px-2 py-1 text-xs"
                onClick={() => setRegion(f.key)}
              >
                {f.label}
                <span className={cn(
                  'ml-1.5 rounded-full px-1.5 py-0 text-[10px] tabular-nums',
                  active ? 'bg-primary/20 text-primary' : 'bg-white/5 text-muted-foreground',
                )}>{count}</span>
              </Button>
            );
          })}
        </div>
      </Card>

      <Card className="overflow-hidden border-white/5 bg-white/[0.02]">
        {/* Mobile */}
        <div className="block md:hidden p-3 space-y-3">
          {loading && rows.length === 0 ? (
            <div className="py-12 text-center text-muted-foreground"><Loader2 className="mx-auto h-5 w-5 animate-spin" /></div>
          ) : rows.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">No users found.</div>
          ) : rows.map((u) => (
            <button
              key={u.id}
              onClick={() => setSelected(u)}
              className="w-full text-left rounded-2xl border border-white/5 bg-[hsl(var(--card))]/60 p-3.5 active:scale-[0.99] transition-transform"
            >
              <div className="flex items-center gap-3">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary/15 text-sm font-semibold text-primary">
                  {(u.full_name || u.email || '?').charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px] font-semibold leading-tight">{u.full_name || u.email}</div>
                  <div className="truncate text-[12px] text-muted-foreground/80">{u.email}</div>
                </div>
                <RegionBadge region={u.user_region} />
              </div>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                <Badge variant="outline" className="border-white/10 text-[10px]">{u.display_currency}</Badge>
                {(u.notification_markets || []).map((m) => (
                  <Badge key={m} variant="outline" className="border-primary/30 text-primary text-[10px]">
                    {MARKET_LABEL[m] || m}
                  </Badge>
                ))}
                {(!u.notification_markets || u.notification_markets.length === 0) && (
                  <Badge variant="outline" className="border-white/10 text-muted-foreground text-[10px]">No markets</Badge>
                )}
              </div>
            </button>
          ))}
        </div>

        {/* Desktop */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-white/5 bg-white/[0.02] text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-3 text-left font-medium">User</th>
                <th className="px-4 py-3 text-left font-medium">Region</th>
                <th className="px-4 py-3 text-left font-medium">Currency</th>
                <th className="px-4 py-3 text-left font-medium">Market Interest</th>
                <th className="px-4 py-3 text-left font-medium">Timezone</th>
                <th className="px-4 py-3 text-left font-medium">Onboarded</th>
                <th className="px-4 py-3 text-left font-medium">Joined</th>
              </tr>
            </thead>
            <tbody>
              {loading && rows.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-12 text-center text-muted-foreground"><Loader2 className="mx-auto h-5 w-5 animate-spin" /></td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-12 text-center text-muted-foreground">No users found.</td></tr>
              ) : rows.map((u) => (
                <tr key={u.id} onClick={() => setSelected(u)} className="cursor-pointer border-b border-white/5 transition-colors hover:bg-white/[0.03] last:border-0">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary/15 text-xs font-semibold text-primary">
                        {(u.full_name || u.email || '?').charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="truncate font-medium">{u.full_name || u.email}</div>
                        <div className="truncate text-xs text-muted-foreground">{u.email}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3"><RegionBadge region={u.user_region} /></td>
                  <td className="px-4 py-3"><Badge variant="outline">{u.display_currency}</Badge></td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {(u.notification_markets || []).length === 0 ? (
                        <span className="text-xs text-muted-foreground">—</span>
                      ) : (u.notification_markets || []).map((m) => (
                        <Badge key={m} variant="outline" className="border-primary/30 text-primary text-[10px]">
                          {MARKET_LABEL[m] || m}
                        </Badge>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">{u.notification_timezone}</td>
                  <td className="px-4 py-3">
                    {u.onboarding_completed
                      ? <Badge variant="outline" className="border-emerald-500/30 text-emerald-400">Yes</Badge>
                      : <Badge variant="outline" className="border-amber-500/30 text-amber-400">Pending</Badge>}
                  </td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">{new Date(u.created_at).toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/5 px-4 py-3 text-xs text-muted-foreground">
          <span>Page {page + 1} of {totalPages} · {total.toLocaleString()} users</span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page === 0 || loading} onClick={() => setPage((p) => Math.max(0, p - 1))}>
              <ChevronLeft className="h-3.5 w-3.5" /> Prev
            </Button>
            <Button variant="outline" size="sm" disabled={page + 1 >= totalPages || loading} onClick={() => setPage((p) => p + 1)}>
              Next <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </Card>

      {selected && <DetailDrawer user={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}

function StatCard({ icon, label, value, sub }: { icon: React.ReactNode; label: string; value: string; sub?: string }) {
  return (
    <Card className="border-white/5 bg-white/[0.02] p-4">
      <div className="flex items-center gap-2 text-xs uppercase tracking-wide text-muted-foreground">{icon}{label}</div>
      <div className="mt-1.5 text-lg font-semibold">{value}</div>
      {sub && <div className="mt-0.5 text-[11px] text-muted-foreground">{sub}</div>}
    </Card>
  );
}

function RegionBadge({ region }: { region: string }) {
  const isGlobal = region === 'GLOBAL';
  return (
    <Badge variant="outline" className={cn(isGlobal ? 'border-sky-500/40 text-sky-400' : 'border-orange-500/40 text-orange-400')}>
      {isGlobal ? '🌐 Global' : '🇮🇳 India'}
    </Badge>
  );
}

function DetailDrawer({ user, onClose }: { user: Row; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[200] flex" onClick={onClose}>
      <div className="absolute inset-0 bg-black/60" />
      <div
        className="relative ml-auto h-full w-full max-w-md overflow-y-auto border-l border-white/5 bg-background p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-white/5">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold truncate">{user.full_name || user.email}</h2>
            <p className="text-xs text-muted-foreground truncate">{user.email}</p>
          </div>
          <Button size="sm" variant="ghost" onClick={onClose}>Close</Button>
        </div>

        <Section title="Region & Currency">
          <Field label="Region"><RegionBadge region={user.user_region} /></Field>
          <Field label="Display Currency"><Badge variant="outline">{user.display_currency}</Badge></Field>
          <Field label="Timezone">{user.notification_timezone}</Field>
          <Field label="Region Chosen At">{user.region_chosen_at ? new Date(user.region_chosen_at).toLocaleString() : '—'}</Field>
        </Section>

        <Section title="Market Interest (Notifications)">
          <div className="flex flex-wrap gap-1.5">
            {(user.notification_markets || []).length === 0 ? (
              <span className="text-sm text-muted-foreground">No markets selected.</span>
            ) : (user.notification_markets || []).map((m) => (
              <Badge key={m} variant="outline" className="border-primary/30 text-primary">{MARKET_LABEL[m] || m}</Badge>
            ))}
          </div>
        </Section>

        <Section title="Profile">
          <Field label="Country">{user.country || '—'}</Field>
          <Field label="Contact">{user.contact_number || '—'}</Field>
          <Field label="Gender">{user.gender || '—'}</Field>
          <Field label="Language">{user.preferred_language || '—'}</Field>
          <Field label="Theme">{user.theme_preference || '—'}</Field>
        </Section>

        <Section title="Activity">
          <Field label="Joined">{new Date(user.created_at).toLocaleString()}</Field>
          <Field label="Last Sign-in">{user.last_sign_in_at ? new Date(user.last_sign_in_at).toLocaleString() : '—'}</Field>
          <Field label="Onboarded">{user.onboarding_completed ? 'Yes' : 'No'}</Field>
          <Field label="Onboarded At">{user.onboarding_completed_at ? new Date(user.onboarding_completed_at).toLocaleString() : '—'}</Field>
        </Section>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="py-4 border-b border-white/5 last:border-0 space-y-2">
      <h3 className="text-xs uppercase tracking-wide text-muted-foreground">{title}</h3>
      <div className="space-y-1.5">{children}</div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right text-foreground">{children}</span>
    </div>
  );
}
