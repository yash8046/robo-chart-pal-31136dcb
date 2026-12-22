import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Search, ChevronRight } from 'lucide-react';
import ToolLayout from '@/components/tools/ToolLayout';
import { supabase } from '@/integrations/supabase/client';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

type Hit = { underlying: string; name: string; segment: string; exchange: string; lotSize: number | null; yahoo: string | null; logoUrl: string | null; source: 'local' | 'groww'; score: number };

export default function FnoSearchPage() {
  const [query, setQuery] = useState('');
  const trimmed = query.trim();
  const q = useQuery({
    queryKey: ['tools-fno-search', trimmed.toLowerCase()],
    enabled: trimmed.length >= 1,
    staleTime: 30_000,
    queryFn: async () => {
      const r = await supabase.functions.invoke('tools-fno-search', { body: { query: trimmed, limit: 30 } });
      if (r.error) throw new Error('Search unavailable.');
      return r.data as { status: string; message?: string; hits: Hit[] };
    },
  });
  const hits = useMemo(() => q.data?.hits ?? [], [q.data]);
  const grouped = useMemo(() => {
    const g = new Map<string, Hit[]>();
    for (const h of hits) { const k = h.segment || 'Other'; (g.get(k) ?? g.set(k, []).get(k)!).push(h); }
    return [...g.entries()];
  }, [hits]);
  return <ToolLayout title="F&O Search"><div className="space-y-4">
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground/60" />
      <Input autoFocus value={query} onChange={e => setQuery(e.target.value)} placeholder="NIFTY, BANKNIFTY, RELIANCE, GOLD, CRUDE..." className="pl-9" aria-label="Search F&O instruments" />
    </div>
    {!trimmed && <p className="text-xs text-muted-foreground">Search indices, stock F&O or commodity F&O. Tap a result to open its option chain.</p>}
    {q.isLoading && <p className="text-sm text-muted-foreground">Searching…</p>}
    {q.data?.status === 'unavailable' && <div className="text-warning text-sm">{q.data.message ?? 'Search unavailable.'} <Button variant="outline" size="sm" onClick={() => q.refetch()} className="ml-2">Retry</Button></div>}
    {trimmed && q.isSuccess && !hits.length && <p className="text-sm text-muted-foreground">No instruments matched "{trimmed}".</p>}
    {grouped.map(([seg, rows]) => <section key={seg} className="space-y-1">
      <h2 className="px-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{seg}</h2>
      <div className="divide-y divide-border overflow-hidden rounded-lg border border-border">
        {rows.map(h => <Link key={`${h.underlying}-${h.exchange}-${h.segment}-${h.source}`} to={`/fno?tab=chain&underlying=${encodeURIComponent(h.underlying)}&from=tools`} className="flex items-center justify-between gap-3 bg-card px-3 py-2.5 hover:bg-accent/40">
          {h.logoUrl ? <img src={h.logoUrl} alt="" width={28} height={28} loading="lazy" className="h-7 w-7 shrink-0 rounded-md bg-muted/40 object-contain" onError={e => { (e.currentTarget as HTMLImageElement).style.visibility = 'hidden'; }} /> : <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-muted/40 text-[10px] font-semibold text-muted-foreground">{h.underlying.slice(0, 2)}</span>}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{h.underlying}</p>
            <p className="truncate text-[11px] text-muted-foreground">{h.name}{h.lotSize ? ` · Lot ${h.lotSize}` : ''} · {h.exchange}{h.source === 'groww' ? ' · Groww' : ''}</p>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
        </Link>)}
      </div>
    </section>)}
  </div></ToolLayout>;
}
