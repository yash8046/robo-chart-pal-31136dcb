// FII / DII flows — mobile-first ZS-parity.
//
// Structure (both segments):
//   1. Segment pill (Cash / F&O) at the top, min-h-11 rounded-full.
//   2. Hero card showing latest session FII vs DII net with a horizontal
//      balance bar — same grammar as the chain CE/PE OI stacked bar.
//   3. Two-column stat chips with Buy/Sell breakdown.
//   4. Comparison bar chart over the last 15 sessions (FII/DII net).
//   5. Scrollable session table with sticky header.
// All values in ₹ crore, tabular-nums, rounded-2xl dark cards.

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart, Bar, XAxis, YAxis, ResponsiveContainer, Tooltip, ReferenceLine } from 'recharts';
import ToolLayout from '@/components/tools/ToolLayout';
import { supabase } from '@/integrations/supabase/client';
import { toolErrorMessage } from '@/lib/tools/errors';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

type CashFlow = { date: string; fiiNet: number; diiNet: number; fiiBuy: number; fiiSell: number; diiBuy: number; diiSell: number; niftyClose?: number; niftyChangePct?: number };
type FnoFlow = { date: string; fiiFutures: number; fiiOptions: number; netIdxFutures: number; netIdxOptions: number; netStockFutures: number; netStockOptions: number; niftyClose?: number; niftyChangePct?: number };
type Resp<T> = { status: 'ok' | 'unavailable'; segment: 'cash' | 'fno'; rows: T[]; sourceAt?: string; message?: string };

const fmtCr = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(1)}`;
const fmtAbs = (n: number) => Math.abs(n).toFixed(1);
const toneClass = (n: number) => n >= 0 ? 'text-gain' : 'text-loss';
const fmtPct = (n: number | undefined) => n === undefined ? '—' : `${n > 0 ? '+' : ''}${n.toFixed(2)}%`;
const fmtDateShort = (iso: string) => {
  const d = new Date(iso + 'T00:00:00');
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
};

export default function DiiFiiPage() {
  const [segment, setSegment] = useState<'cash' | 'fno'>('cash');
  const q = useQuery<Resp<CashFlow | FnoFlow>>({
    queryKey: ['tools-dii-fii', segment],
    refetchInterval: 10 * 60 * 1000,
    staleTime: 8 * 60 * 1000,
    queryFn: async () => {
      const r = await supabase.functions.invoke('tools-dii-fii', { body: { segment } });
      if (r.error) throw new Error(toolErrorMessage(r.error, 'FII/DII unavailable.'));
      return r.data as Resp<CashFlow | FnoFlow>;
    },
  });

  return (
    <ToolLayout title="FII / DII Flows">
      <div className="space-y-3 pb-6">
        {/* Segment pill — Cash vs F&O. */}
        <div className="flex gap-0.5 rounded-full border border-border bg-card/40 p-0.5 text-[12px] font-medium">
          {(['cash', 'fno'] as const).map(s => (
            <button
              key={s}
              type="button"
              onClick={() => setSegment(s)}
              className={cn(
                'min-h-10 flex-1 rounded-full px-3 transition-colors',
                segment === s ? 'bg-primary/15 text-primary' : 'text-muted-foreground',
              )}
              aria-pressed={segment === s}
            >
              {s === 'fno' ? 'F&O' : 'Cash'}
            </button>
          ))}
        </div>

        {q.isLoading && (
          <div className="rounded-2xl border border-border bg-card px-4 py-6 text-center text-sm text-muted-foreground">Loading flows…</div>
        )}

        {(q.error || q.data?.status === 'unavailable') && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-warning">
            <span>{q.data?.message ?? (q.error instanceof Error ? q.error.message : 'Source unavailable.')}</span>
            <Button variant="outline" size="sm" className="min-h-11" onClick={() => q.refetch()}>Retry</Button>
          </div>
        )}

        {q.data?.status === 'ok' && (segment === 'cash'
          ? <CashView rows={q.data.rows as CashFlow[]} sourceAt={q.data.sourceAt} />
          : <FnoView rows={q.data.rows as FnoFlow[]} sourceAt={q.data.sourceAt} />)}
      </div>
    </ToolLayout>
  );
}

function CashView({ rows, sourceAt }: { rows: CashFlow[]; sourceAt?: string }) {
  const latest = rows[0];
  const chart = useMemo(
    () => rows.slice(0, 15).reverse().map(r => ({ date: fmtDateShort(r.date), FII: Math.round(r.fiiNet), DII: Math.round(r.diiNet) })),
    [rows],
  );
  if (!latest) return <p className="rounded-2xl border border-border bg-card px-4 py-6 text-center text-sm text-muted-foreground">No data.</p>;

  // Opposing-sign balance bar: FII net (left, color by sign) vs DII net
  // (right, color by sign). Width weighted by absolute magnitude so the
  // visually dominant side at a glance is the bigger absolute flow.
  const absTotal = Math.max(1, Math.abs(latest.fiiNet) + Math.abs(latest.diiNet));
  const fiiPct = (Math.abs(latest.fiiNet) / absTotal) * 100;
  const diiPct = (Math.abs(latest.diiNet) / absTotal) * 100;

  return (
    <>
      <section className="rounded-2xl border border-border/60 bg-background/80 p-4">
        <div className="flex items-baseline justify-between">
          <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Cash net · {fmtDateShort(latest.date)}
          </span>
          {latest.niftyChangePct !== undefined && (
            <span className={cn('rounded-full border px-2 py-0.5 text-[10px] font-semibold tabular-nums', latest.niftyChangePct >= 0 ? 'border-gain/50 bg-gain/10 text-gain' : 'border-loss/50 bg-loss/10 text-loss')}>
              NIFTY {fmtPct(latest.niftyChangePct)}
            </span>
          )}
        </div>
        <div className="mt-2 grid grid-cols-2 gap-6">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">FII</p>
            <p className={cn('mt-0.5 font-mono text-2xl font-bold tabular-nums', toneClass(latest.fiiNet))}>{fmtCr(latest.fiiNet)}</p>
            <p className="mt-0.5 text-[10px] font-mono text-muted-foreground tabular-nums">Cr</p>
          </div>
          <div className="text-right">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">DII</p>
            <p className={cn('mt-0.5 font-mono text-2xl font-bold tabular-nums', toneClass(latest.diiNet))}>{fmtCr(latest.diiNet)}</p>
            <p className="mt-0.5 text-[10px] font-mono text-muted-foreground tabular-nums">Cr</p>
          </div>
        </div>
        {/* Balance bar: FII left (blue-primary), DII right (secondary). */}
        <div className="mt-3 flex h-2 w-full overflow-hidden rounded-full bg-muted/40">
          <div className={cn('h-full', latest.fiiNet >= 0 ? 'bg-gain' : 'bg-loss')} style={{ width: `${fiiPct}%`, opacity: 0.85 }} />
          <div className={cn('h-full', latest.diiNet >= 0 ? 'bg-gain' : 'bg-loss')} style={{ width: `${diiPct}%`, opacity: 0.55 }} />
        </div>
        <p className="mt-1.5 text-[10px] text-muted-foreground">
          Buy ₹{latest.fiiBuy.toFixed(0)}Cr / Sell ₹{latest.fiiSell.toFixed(0)}Cr FII
          {' · '}
          Buy ₹{latest.diiBuy.toFixed(0)}Cr / Sell ₹{latest.diiSell.toFixed(0)}Cr DII
        </p>
      </section>

      <Chart data={chart} series={[['FII', 'hsl(var(--primary))'], ['DII', 'hsl(var(--gain))']]} title={`FII vs DII — last ${chart.length} sessions`} />

      <SessionsTable
        head={['Date', 'FII', 'DII', 'NIFTY']}
        rows={rows.slice(0, 20).map(r => [
          fmtDateShort(r.date),
          <span className={cn('font-mono font-semibold tabular-nums', toneClass(r.fiiNet))}>{fmtCr(r.fiiNet)}</span>,
          <span className={cn('font-mono font-semibold tabular-nums', toneClass(r.diiNet))}>{fmtCr(r.diiNet)}</span>,
          r.niftyChangePct !== undefined
            ? <span className={cn('font-mono tabular-nums', toneClass(r.niftyChangePct))}>{fmtPct(r.niftyChangePct)}</span>
            : <span className="text-muted-foreground">—</span>,
        ])}
      />

      <Footer sourceAt={sourceAt} />
    </>
  );
}

function FnoView({ rows, sourceAt }: { rows: FnoFlow[]; sourceAt?: string }) {
  const latest = rows[0];
  const chart = useMemo(
    () => rows.slice(0, 15).reverse().map(r => ({ date: fmtDateShort(r.date), Futures: Math.round(r.fiiFutures), Options: Math.round(r.fiiOptions) })),
    [rows],
  );
  if (!latest) return <p className="rounded-2xl border border-border bg-card px-4 py-6 text-center text-sm text-muted-foreground">No data.</p>;

  return (
    <>
      <section className="rounded-2xl border border-border/60 bg-background/80 p-4">
        <div className="flex items-baseline justify-between">
          <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            FII derivatives · {fmtDateShort(latest.date)}
          </span>
          {latest.niftyChangePct !== undefined && (
            <span className={cn('rounded-full border px-2 py-0.5 text-[10px] font-semibold tabular-nums', latest.niftyChangePct >= 0 ? 'border-gain/50 bg-gain/10 text-gain' : 'border-loss/50 bg-loss/10 text-loss')}>
              NIFTY {fmtPct(latest.niftyChangePct)}
            </span>
          )}
        </div>
        <div className="mt-2 grid grid-cols-2 gap-6">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Futures</p>
            <p className={cn('mt-0.5 font-mono text-2xl font-bold tabular-nums', toneClass(latest.fiiFutures))}>{fmtCr(latest.fiiFutures)}</p>
            <p className="mt-0.5 text-[10px] text-muted-foreground tabular-nums">
              Idx {fmtCr(latest.netIdxFutures)} · Stk {fmtCr(latest.netStockFutures)}
            </p>
          </div>
          <div className="text-right">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Options</p>
            <p className={cn('mt-0.5 font-mono text-2xl font-bold tabular-nums', toneClass(latest.fiiOptions))}>{fmtCr(latest.fiiOptions)}</p>
            <p className="mt-0.5 text-[10px] text-muted-foreground tabular-nums">
              Idx {fmtCr(latest.netIdxOptions)} · Stk {fmtCr(latest.netStockOptions)}
            </p>
          </div>
        </div>
      </section>

      <Chart data={chart} series={[['Futures', 'hsl(var(--primary))'], ['Options', 'hsl(var(--gain))']]} title={`FII Fut vs Opt — last ${chart.length} sessions`} />

      <SessionsTable
        head={['Date', 'Fut', 'Opt', 'IdxFut', 'IdxOpt', 'StkFut', 'StkOpt']}
        rows={rows.slice(0, 20).map(r => [
          fmtDateShort(r.date),
          <span className={cn('font-mono tabular-nums', toneClass(r.fiiFutures))}>{fmtCr(r.fiiFutures)}</span>,
          <span className={cn('font-mono tabular-nums', toneClass(r.fiiOptions))}>{fmtCr(r.fiiOptions)}</span>,
          <span className={cn('font-mono tabular-nums', toneClass(r.netIdxFutures))}>{fmtCr(r.netIdxFutures)}</span>,
          <span className={cn('font-mono tabular-nums', toneClass(r.netIdxOptions))}>{fmtCr(r.netIdxOptions)}</span>,
          <span className={cn('font-mono tabular-nums', toneClass(r.netStockFutures))}>{fmtCr(r.netStockFutures)}</span>,
          <span className={cn('font-mono tabular-nums', toneClass(r.netStockOptions))}>{fmtCr(r.netStockOptions)}</span>,
        ])}
      />

      <Footer sourceAt={sourceAt} />
    </>
  );
}

function Chart({ data, series, title }: { data: Array<Record<string, number | string>>; series: Array<[string, string]>; title: string }) {
  return (
    <section className="rounded-2xl border border-border/60 bg-background/80 p-3">
      <h2 className="mb-1 text-sm font-semibold">{title}</h2>
      <div className="h-52">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
            <XAxis dataKey="date" tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} width={44} />
            <Tooltip
              cursor={{ fill: 'hsl(var(--muted) / 0.2)' }}
              contentStyle={{ backgroundColor: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 8, fontSize: 11 }}
              formatter={(v: number, k: string) => [`${fmtAbs(v)} Cr${v < 0 ? ' sold' : v > 0 ? ' bought' : ''}`, k]}
            />
            <ReferenceLine y={0} stroke="hsl(var(--border))" strokeDasharray="3 3" />
            {series.map(([key, color]) => (
              <Bar key={key} dataKey={key} fill={color} radius={[3, 3, 0, 0]} isAnimationActive={false} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-3 text-[10px] text-muted-foreground">
        {series.map(([key, color]) => (
          <span key={key} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-sm" style={{ backgroundColor: color }} />
            {key}
          </span>
        ))}
        <span className="ml-auto">₹ crore</span>
      </div>
    </section>
  );
}

function SessionsTable({ head, rows }: { head: string[]; rows: (string | number | JSX.Element)[][] }) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-border/60 bg-background/60 text-[11px]">
      <table className="w-full tabular-nums">
        <thead className="sticky top-0 z-10 bg-card/70 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground backdrop-blur">
          <tr>
            {head.map((h, i) => (
              <th key={h} className={cn('px-2.5 py-2', i === 0 ? 'text-left' : 'text-right')}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-border/40">
              {r.map((c, j) => (
                <td key={j} className={cn('px-2.5 py-2', j === 0 ? 'text-left text-muted-foreground' : 'text-right')}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Footer({ sourceAt }: { sourceAt?: string }) {
  return (
    <p className="px-1 text-[10px] leading-snug text-muted-foreground">
      Values in ₹ crore · Source {sourceAt ? new Date(sourceAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }) : '—'} · Observations only, not advice.
    </p>
  );
}
