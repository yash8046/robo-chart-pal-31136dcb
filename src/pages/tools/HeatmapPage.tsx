import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import ToolLayout from '@/components/tools/ToolLayout';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';

type Tile = { indexId: string; name: string; bridgeSymbol: string; advance: number; decline: number; ltp: number; change: number; changePer: number; lastUpdated: string };
type Group = { exchange: 'NSE' | 'BSE'; tiles: Tile[] };
type Resp = { status: 'ok' | 'unavailable'; exchange: string; groups: Group[]; sourceAt?: string; message?: string };

function tone(change: number): string {
  const c = Math.max(-3, Math.min(3, change));
  if (c >= 0) return `rgba(16,185,129,${0.1 + (c / 3) * 0.55})`;
  return `rgba(239,68,68,${0.1 + (-c / 3) * 0.55})`;
}

export default function HeatmapPage() {
  const [exchange, setExchange] = useState<'NSE' | 'BSE' | 'BOTH'>('NSE');
  const q = useQuery({
    queryKey: ['tools-heatmap', exchange],
    refetchInterval: 120_000,
    staleTime: 90_000,
    queryFn: async () => {
      const r = await supabase.functions.invoke('tools-heatmap', { body: { exchange } });
      if (r.error) throw new Error('Heatmap unavailable.');
      return r.data as Resp;
    },
  });
  const groups = useMemo(() => (q.data?.groups ?? []).map(g => ({ ...g, tiles: g.tiles.slice().sort((a, b) => b.changePer - a.changePer) })), [q.data]);
  return <ToolLayout title="Sector Heatmap"><div className="space-y-4">
    <div className="flex gap-1 rounded-lg bg-muted/40 p-1 text-sm">
      {(['NSE', 'BSE', 'BOTH'] as const).map(x => <button key={x} onClick={() => setExchange(x)} className={`flex-1 rounded-md px-3 py-1.5 font-medium ${exchange === x ? 'bg-background shadow-sm' : 'text-muted-foreground'}`}>{x}</button>)}
    </div>
    {q.isLoading && <p className="text-sm text-muted-foreground">Loading heatmap…</p>}
    {(q.error || q.data?.status === 'unavailable') && <div className="text-warning text-sm">{q.data?.message ?? (q.error instanceof Error ? q.error.message : 'Source unavailable.')} <Button variant="outline" size="sm" onClick={() => q.refetch()} className="ml-2">Retry</Button></div>}
    {groups.map(g => <section key={g.exchange} className="space-y-1">
      <h2 className="flex items-center justify-between px-1 text-[12px] font-semibold"><span>{g.exchange}</span><span className="text-[10px] font-normal text-muted-foreground">{g.tiles.length} indices</span></h2>
      <div className="grid grid-cols-2 gap-1 sm:grid-cols-3 lg:grid-cols-4">
        {g.tiles.map(t => { const total = t.advance + t.decline; const upPct = total > 0 ? Math.round((t.advance / total) * 100) : 0; return <div key={`${g.exchange}-${t.indexId}`} className="rounded-md px-2.5 py-2 text-[11px] leading-tight" style={{ backgroundColor: tone(t.changePer) }} title={`${t.name} · LTP ${t.ltp.toLocaleString('en-IN')} · ${t.change > 0 ? '+' : ''}${t.change}`}>
          <p className="truncate font-semibold text-foreground">{t.name}</p>
          <div className="mt-0.5 flex items-center justify-between tabular-nums">
            <span className={`font-semibold ${t.changePer >= 0 ? 'text-gain' : 'text-loss'}`}>{t.changePer >= 0 ? '+' : ''}{t.changePer.toFixed(2)}%</span>
            <span className="text-[10px] text-muted-foreground">{t.advance}↑ / {t.decline}↓</span>
          </div>
          <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-background/40"><div className="h-full bg-gain" style={{ width: `${upPct}%` }} /></div>
        </div>; })}
      </div>
    </section>)}
    {q.data?.sourceAt && <p className="text-[11px] text-muted-foreground">Source {new Date(q.data.sourceAt).toLocaleString()} · Advance/decline counts per index · Observations only, not advice.</p>}
  </div></ToolLayout>;
}
