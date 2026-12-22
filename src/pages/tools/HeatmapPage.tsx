// Sector Heatmap — mobile-first ZS-parity.
//
// Top: NSE / BSE / Both segmented pill + a small refresh timestamp. Then
// a summary strip for the selected exchange(s): total greens vs reds, net
// movers, and a stacked gain/loss bar — the same visual grammar as the
// chain CE/PE stacked bar and the A/D ratio hero. Below, each exchange
// group renders as a scroll-snap grid of 2-column heatmap tiles with
// tinted background by % change, LTP, change points, and an advance/
// decline mini-bar. Every tile is tappable (hooks up to a future detail
// sheet) and sized with min-h-[84px] touch targets.

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import ToolLayout from '@/components/tools/ToolLayout';
import { supabase } from '@/integrations/supabase/client';
import { toolErrorMessage } from '@/lib/tools/errors';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

type Tile = { indexId: string; name: string; bridgeSymbol: string; advance: number; decline: number; ltp: number; change: number; changePer: number; lastUpdated: string };
type Group = { exchange: 'NSE' | 'BSE'; tiles: Tile[] };
type Resp = { status: 'ok' | 'unavailable'; exchange: string; groups: Group[]; sourceAt?: string; message?: string };

// Clamp a percent change into a tinted background (−3 % → full red,
// +3 % → full green). Matches ZS's heatmap tile intensity.
function tone(change: number): string {
  const c = Math.max(-3, Math.min(3, change));
  if (c >= 0) return `rgba(16,185,129,${0.08 + (c / 3) * 0.5})`;
  return `rgba(239,68,68,${0.08 + (-c / 3) * 0.5})`;
}

const fmtPct = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;
const fmtLtp = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 2 });

export default function HeatmapPage() {
  const [exchange, setExchange] = useState<'NSE' | 'BSE' | 'BOTH'>('NSE');
  const q = useQuery<Resp>({
    queryKey: ['tools-heatmap', exchange],
    refetchInterval: 120_000,
    staleTime: 90_000,
    queryFn: async () => {
      const r = await supabase.functions.invoke('tools-heatmap', { body: { exchange } });
      if (r.error) throw new Error(toolErrorMessage(r.error, 'Heatmap unavailable.'));
      return r.data as Resp;
    },
  });

  // Sort tiles by %-change descending within each group so top gainers
  // read top-left and top losers bottom-right.
  const groups = useMemo(
    () => (q.data?.groups ?? []).map(g => ({ ...g, tiles: g.tiles.slice().sort((a, b) => b.changePer - a.changePer) })),
    [q.data],
  );

  // Totals across all shown groups for the summary strip.
  const summary = useMemo(() => {
    let greens = 0, reds = 0, flat = 0, totalChange = 0;
    for (const g of groups) {
      for (const t of g.tiles) {
        if (t.changePer > 0.05) greens++;
        else if (t.changePer < -0.05) reds++;
        else flat++;
        totalChange += t.changePer;
      }
    }
    const total = greens + reds + flat || 1;
    return {
      greens,
      reds,
      flat,
      netMovers: greens - reds,
      avgChange: totalChange / total,
      upPct: (greens / total) * 100,
      downPct: (reds / total) * 100,
      flatPct: (flat / total) * 100,
    };
  }, [groups]);

  return (
    <ToolLayout title="Sector Heatmap">
      <div className="space-y-3 pb-6">
        {/* Exchange segmented pill — compact min-h-11, matches chain/replay style. */}
        <div className="flex gap-0.5 rounded-full border border-border bg-card/40 p-0.5 text-[12px] font-medium">
          {(['NSE', 'BSE', 'BOTH'] as const).map(x => (
            <button
              key={x}
              type="button"
              onClick={() => setExchange(x)}
              className={cn(
                'min-h-10 flex-1 rounded-full px-3 transition-colors',
                exchange === x ? 'bg-primary/15 text-primary' : 'text-muted-foreground',
              )}
              aria-pressed={exchange === x}
            >
              {x}
            </button>
          ))}
        </div>

        {q.isLoading && (
          <div className="rounded-2xl border border-border bg-card px-4 py-6 text-center text-sm text-muted-foreground">Loading heatmap…</div>
        )}

        {(q.error || q.data?.status === 'unavailable') && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-warning">
            <span>{q.data?.message ?? (q.error instanceof Error ? q.error.message : 'Source unavailable.')}</span>
            <Button variant="outline" size="sm" className="min-h-11" onClick={() => q.refetch()}>Retry</Button>
          </div>
        )}

        {groups.length > 0 && (
          <>
            {/* Summary strip — stacked bar + average change + counters. */}
            <section className="rounded-2xl border border-border/60 bg-background/80 p-4">
              <div className="flex items-baseline justify-between">
                <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Breadth</span>
                <span className={cn('font-mono text-xs font-semibold tabular-nums', summary.avgChange >= 0 ? 'text-gain' : 'text-loss')}>
                  Avg {fmtPct(summary.avgChange)}
                </span>
              </div>
              <div className="mt-1 flex items-baseline gap-3">
                <span className={cn('font-mono text-3xl font-bold tabular-nums', summary.netMovers >= 0 ? 'text-gain' : 'text-loss')}>
                  {summary.netMovers >= 0 ? '+' : ''}{summary.netMovers}
                </span>
                <span className="text-[11px] text-muted-foreground">net movers · {summary.greens + summary.reds + summary.flat} indices</span>
              </div>
              <div className="mt-3 flex items-baseline justify-between text-[11px] font-semibold">
                <span className="text-gain tabular-nums">{summary.greens} up</span>
                <span className="text-muted-foreground tabular-nums">{summary.flat} flat</span>
                <span className="text-loss tabular-nums">{summary.reds} down</span>
              </div>
              <div className="mt-1 flex h-2 w-full overflow-hidden rounded-full bg-muted/40">
                <div className="bg-gain" style={{ width: `${summary.upPct}%` }} />
                <div className="bg-muted-foreground/40" style={{ width: `${summary.flatPct}%` }} />
                <div className="bg-loss" style={{ width: `${summary.downPct}%` }} />
              </div>
            </section>

            {groups.map(g => (
              <section key={g.exchange} className="space-y-1.5">
                <h2 className="flex items-center justify-between px-1 text-[12px] font-semibold text-foreground">
                  <span className="flex items-center gap-2">
                    <span>{g.exchange}</span>
                    <span className="rounded-full border border-border/50 bg-card/40 px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                      {g.tiles.length} indices
                    </span>
                  </span>
                  <span className="text-[10px] font-normal text-muted-foreground">
                    top mover {g.tiles[0] ? fmtPct(g.tiles[0].changePer) : '—'}
                  </span>
                </h2>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-4">
                  {g.tiles.map(t => {
                    const total = t.advance + t.decline;
                    const upPct = total > 0 ? Math.round((t.advance / total) * 100) : 0;
                    const down = 100 - upPct;
                    return (
                      <button
                        key={`${g.exchange}-${t.indexId}`}
                        type="button"
                        className="group min-h-[84px] rounded-xl border border-border/40 px-2.5 py-2 text-left text-[11px] leading-tight transition-transform active:scale-[0.98]"
                        style={{ backgroundColor: tone(t.changePer) }}
                        title={`${t.name} · LTP ${fmtLtp(t.ltp)} · ${t.change > 0 ? '+' : ''}${t.change}`}
                      >
                        <p className="truncate text-[12px] font-semibold text-foreground">{t.name}</p>
                        <p className="mt-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
                          {fmtLtp(t.ltp)}
                        </p>
                        <div className="mt-1 flex items-center justify-between font-mono tabular-nums">
                          <span className={cn('font-bold', t.changePer >= 0 ? 'text-gain' : 'text-loss')}>
                            {fmtPct(t.changePer)}
                          </span>
                          <span className="text-[10px] text-muted-foreground">
                            <span className="text-gain">{t.advance}</span>
                            <span className="opacity-60">/</span>
                            <span className="text-loss">{t.decline}</span>
                          </span>
                        </div>
                        {/* Advance / decline mini-bar — green left, red right,
                            matches the chain's CE/PE stacked bar grammar. */}
                        {total > 0 && (
                          <div className="mt-1 flex h-1 w-full overflow-hidden rounded-full bg-background/40">
                            <div className="bg-gain" style={{ width: `${upPct}%` }} />
                            <div className="bg-loss" style={{ width: `${down}%` }} />
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </>
        )}

        {q.data?.sourceAt && groups.length > 0 && (
          <p className="px-1 text-[10px] leading-snug text-muted-foreground">
            Source {new Date(q.data.sourceAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })}
            {' · Advance / decline counts per index · Observations only, not advice.'}
          </p>
        )}
      </div>
    </ToolLayout>
  );
}
