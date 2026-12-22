// Advance / Decline — mobile-first ZeroStake-parity layout.
//
// Top: segmented market switch (pill). Hero: a single "A/D ratio" number
// framed by the stacked CE/PE-style horizontal bar showing advancers vs
// decliners weight. Three compact chips underneath: Advancers, Decliners,
// Unchanged. Then a slim coverage/footer row and the cumulative A/D line
// chart. All rounded-2xl dark cards, teal/green/red accents, and
// min-h-11 touch targets, matching the ZS visual language.

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AreaChart, Area, ResponsiveContainer, XAxis, YAxis, Tooltip } from 'recharts';
import ToolLayout from '@/components/tools/ToolLayout';
import MarketSwitch from '@/components/tools/MarketSwitch';
import { type ToolMarket } from '@/lib/tools/markets';
import { supabase } from '@/integrations/supabase/client';
import { toolErrorMessage } from '@/lib/tools/errors';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

type Snapshot = {
  advancers: number;
  decliners: number;
  unchanged: number;
  expected: number;
  missing: number;
  source_at: string | null;
  source_to: string | null;
  ingested_at: string;
  bucket_at: string;
  cumulative_ad: number;
  session_date: string;
};

type Resp = { status: string; message?: string; snapshot: Snapshot | null; history?: Snapshot[]; marketClosed?: boolean };

const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false });
const fmtAbs = (n: number) => n.toLocaleString('en-IN');

export default function BreadthPage() {
  const [market, setMarket] = useState<ToolMarket>('stocks');
  const q = useQuery<Resp>({
    queryKey: ['tools-breadth', market],
    refetchInterval: 180_000,
    refetchIntervalInBackground: false,
    staleTime: 120_000,
    queryFn: async () => {
      const r = await supabase.functions.invoke('tools-breadth', { body: { market } });
      if (r.error) throw new Error(toolErrorMessage(r.error, 'Breadth could not be loaded.'));
      return r.data as Resp;
    },
  });

  const snap = q.data?.snapshot?.expected ? q.data.snapshot : null;
  const covered = snap ? snap.expected - snap.missing : 0;
  const ratio = snap && snap.decliners > 0 ? snap.advancers / snap.decliners : null;
  // Session-aligned history for the cumulative A/D chart.
  const history = useMemo(
    () => (q.data?.history ?? []).filter(p => snap && p.session_date === snap.session_date).slice().reverse(),
    [q.data?.history, snap?.session_date],
  );
  const stale = snap ? Date.now() - Date.parse(snap.source_to ?? snap.ingested_at) > 20 * 60_000 : false;

  // Advancers-weighted percent of covered strikes. Drives the stacked bar
  // width (gain left / loss right) under the hero A/D ratio.
  const upPct = covered > 0 && snap ? (snap.advancers / covered) * 100 : 50;
  const downPct = covered > 0 && snap ? (snap.decliners / covered) * 100 : 50;
  const unchangedPct = Math.max(0, 100 - upPct - downPct);

  return (
    <ToolLayout title="Advance / Decline">
      <div className="space-y-3 pb-6">
        <MarketSwitch value={market} onChange={setMarket} />

        {q.isLoading && (
          <div className="rounded-2xl border border-border bg-card px-4 py-6 text-center text-sm text-muted-foreground">
            Loading market breadth…
          </div>
        )}

        {(q.error || q.data?.status === 'unavailable') && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-warning">
            <span>{q.data?.message ?? (q.error instanceof Error ? q.error.message : 'Source unavailable.')}</span>
            <Button variant="outline" size="sm" className="min-h-11" onClick={() => q.refetch()}>Retry</Button>
          </div>
        )}

        {snap && (
          <>
            {/* Hero A/D ratio card — big number + horizontal gain/loss bar. */}
            <section className="rounded-2xl border border-border/60 bg-background/80 p-4 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.03)]">
              <div className="flex items-baseline justify-between">
                <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">A/D ratio</span>
                <span className="text-[10px] font-medium text-muted-foreground">
                  {market === 'crypto' ? 'rolling 24 h' : 'vs prev close'} · {q.data?.marketClosed ? 'closed' : 'live'}
                </span>
              </div>
              <div className="mt-1 flex items-baseline gap-3">
                <span className={cn('font-mono text-4xl font-bold tabular-nums', ratio == null ? 'text-muted-foreground' : ratio >= 1 ? 'text-gain' : 'text-loss')}>
                  {ratio == null ? '—' : ratio.toFixed(2)}
                </span>
                <span className="text-[11px] text-muted-foreground">
                  {snap.advancers} up · {snap.decliners} down
                </span>
              </div>
              {/* Stacked advance / decline bar — same visual grammar as the
                  option chain's CE/PE OI bar. */}
              <div className="mt-3 flex items-baseline justify-between text-[11px] font-semibold">
                <span className="text-gain tabular-nums">Up {upPct.toFixed(1)}%</span>
                <span className="text-loss tabular-nums">Down {downPct.toFixed(1)}%</span>
              </div>
              <div className="mt-1 flex h-2 w-full overflow-hidden rounded-full bg-muted/40">
                <div className="bg-gain" style={{ width: `${upPct}%` }} />
                <div className="bg-muted-foreground/40" style={{ width: `${unchangedPct}%` }} />
                <div className="bg-loss" style={{ width: `${downPct}%` }} />
              </div>
            </section>

            {/* Compact stat row — Advancers / Decliners / Unchanged. */}
            <section className="grid grid-cols-3 gap-2">
              <StatChip label="Advancers" value={fmtAbs(snap.advancers)} tone="gain" />
              <StatChip label="Decliners" value={fmtAbs(snap.decliners)} tone="loss" />
              <StatChip label="Unchanged" value={fmtAbs(snap.unchanged)} tone="muted" />
            </section>

            {/* Coverage + session info strip. */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/50 bg-card/40 px-3 py-2 text-[11px] text-muted-foreground">
              <span>
                Coverage <span className="tabular-nums text-foreground">{covered}</span>/<span className="tabular-nums">{snap.expected}</span>
                {snap.missing > 0 && <span className="text-warning"> · {snap.missing} missing</span>}
              </span>
              <span className="tabular-nums">Bucket {fmtTime(snap.bucket_at)}</span>
            </div>

            {/* Cumulative A/D line chart. */}
            {history.length > 0 && (
              <section className="rounded-2xl border border-border/60 bg-background/80 p-3">
                <div className="mb-1 flex items-center justify-between">
                  <h2 className="text-sm font-semibold">Cumulative A/D</h2>
                  <span className="text-[10px] text-muted-foreground">{history.length} buckets · today</span>
                </div>
                <div className="h-48">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={history} margin={{ top: 4, right: 8, left: -24, bottom: 0 }}>
                      <XAxis dataKey="bucket_at" tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} tickFormatter={v => fmtTime(v)} />
                      <YAxis tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} width={44} />
                      <Tooltip
                        contentStyle={{ backgroundColor: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 8, fontSize: 11 }}
                        labelFormatter={v => `Bucket ${fmtTime(String(v))}`}
                        formatter={(v: number) => [v.toLocaleString('en-IN'), 'Cumulative A/D']}
                      />
                      <Area
                        type="monotone"
                        dataKey="cumulative_ad"
                        stroke="hsl(var(--primary))"
                        strokeWidth={1.75}
                        fill="hsl(var(--primary) / 0.14)"
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </section>
            )}

            {/* Footer: source + staleness, same wording the live chain uses. */}
            <p className="px-1 text-[10px] leading-snug text-muted-foreground">
              {market === 'stocks' ? 'Tracked NSE stock master' : market === 'fno' ? 'Configured F&O underlyings' : 'Tracked crypto pairs'}
              {' · '}
              {snap.source_at ? `Source ${new Date(snap.source_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })}` : 'Source unavailable'}
              {stale && <span className="text-warning"> · stale</span>}
              {' · Observations only, not advice.'}
            </p>
          </>
        )}

        {!q.isLoading && q.data?.status === 'loading' && (
          <p className="rounded-2xl border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
            A shared refresh is in progress. Pull down to retry.
          </p>
        )}
      </div>
    </ToolLayout>
  );
}

function StatChip({ label, value, tone }: { label: string; value: string; tone: 'gain' | 'loss' | 'muted' }) {
  return (
    <div className="min-h-[72px] rounded-2xl border border-border/50 bg-card/60 px-3 py-2.5">
      <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className={cn('mt-1 font-mono text-xl font-bold tabular-nums', tone === 'gain' ? 'text-gain' : tone === 'loss' ? 'text-loss' : 'text-foreground')}>{value}</p>
    </div>
  );
}
