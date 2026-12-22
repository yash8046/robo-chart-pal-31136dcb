import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart, Bar, XAxis, YAxis, ResponsiveContainer, Tooltip, ReferenceLine } from 'recharts';
import ToolLayout from '@/components/tools/ToolLayout';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';

// Response shapes differ by segment — Cash has buy/sell/net pairs,
// F&O splits index vs stock, futures vs options. Both are ₹ crore.
type CashFlow = { date: string; fiiNet: number; diiNet: number; fiiBuy: number; fiiSell: number; diiBuy: number; diiSell: number; niftyClose?: number; niftyChangePct?: number };
type FnoFlow = { date: string; fiiFutures: number; fiiOptions: number; netIdxFutures: number; netIdxOptions: number; netStockFutures: number; netStockOptions: number; niftyClose?: number; niftyChangePct?: number };
type Resp<T> = { status: 'ok' | 'unavailable'; segment: 'cash' | 'fno'; rows: T[]; sourceAt?: string; message?: string };

const fmtCr = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(1)}`;
const tone = (n: number) => n >= 0 ? 'text-gain' : 'text-loss';

export default function DiiFiiPage() {
  const [segment, setSegment] = useState<'cash' | 'fno'>('cash');
  const q = useQuery({
    queryKey: ['tools-dii-fii', segment],
    refetchInterval: 10 * 60 * 1000,
    staleTime: 8 * 60 * 1000,
    queryFn: async () => {
      const r = await supabase.functions.invoke('tools-dii-fii', { body: { segment } });
      if (r.error) throw new Error('FII/DII unavailable.');
      return r.data as Resp<CashFlow | FnoFlow>;
    },
  });
  return <ToolLayout title="FII / DII Flows"><div className="space-y-4">
    <div className="flex gap-1 rounded-lg bg-muted/40 p-1 text-sm">
      {(['cash', 'fno'] as const).map(s => <button key={s} onClick={() => setSegment(s)} className={`flex-1 rounded-md px-3 py-1.5 font-medium capitalize ${segment === s ? 'bg-background shadow-sm' : 'text-muted-foreground'}`}>{s === 'fno' ? 'F&O' : 'Cash'}</button>)}
    </div>
    {q.isLoading && <p className="text-sm text-muted-foreground">Loading flows…</p>}
    {(q.error || q.data?.status === 'unavailable') && <div className="text-warning text-sm">{q.data?.message ?? (q.error instanceof Error ? q.error.message : 'Source unavailable.')} <Button variant="outline" size="sm" onClick={() => q.refetch()} className="ml-2">Retry</Button></div>}
    {q.data?.status === 'ok' && (segment === 'cash' ? <CashView rows={q.data.rows as CashFlow[]} sourceAt={q.data.sourceAt} /> : <FnoView rows={q.data.rows as FnoFlow[]} sourceAt={q.data.sourceAt} />)}
  </div></ToolLayout>;
}

function CashView({ rows, sourceAt }: { rows: CashFlow[]; sourceAt?: string }) {
  const latest = rows[0];
  const chart = rows.slice(0, 15).reverse().map(r => ({ date: r.date.slice(5), FII: Math.round(r.fiiNet), DII: Math.round(r.diiNet) }));
  if (!latest) return <p className="text-sm text-muted-foreground">No data.</p>;
  return <>
    <div className="grid grid-cols-2 gap-2">
      <Tile label={`FII net (${latest.date})`} value={fmtCr(latest.fiiNet)} tone={tone(latest.fiiNet)} sub={`Buy ${latest.fiiBuy.toFixed(0)} · Sell ${latest.fiiSell.toFixed(0)}`} />
      <Tile label={`DII net (${latest.date})`} value={fmtCr(latest.diiNet)} tone={tone(latest.diiNet)} sub={`Buy ${latest.diiBuy.toFixed(0)} · Sell ${latest.diiSell.toFixed(0)}`} />
    </div>
    <ChartSection chart={chart} />
    <Table head={['Date', 'FII net', 'DII net', 'Nifty %']} rows={rows.slice(0, 15).map(r => [r.date, <span className={tone(r.fiiNet)}>{fmtCr(r.fiiNet)}</span>, <span className={tone(r.diiNet)}>{fmtCr(r.diiNet)}</span>, r.niftyChangePct !== undefined ? <span className={tone(r.niftyChangePct)}>{r.niftyChangePct > 0 ? '+' : ''}{r.niftyChangePct.toFixed(2)}%</span> : '—'])} />
    <Footer sourceAt={sourceAt} />
  </>;
}

function FnoView({ rows, sourceAt }: { rows: FnoFlow[]; sourceAt?: string }) {
  const latest = rows[0];
  const chart = rows.slice(0, 15).reverse().map(r => ({ date: r.date.slice(5), Futures: Math.round(r.fiiFutures), Options: Math.round(r.fiiOptions) }));
  if (!latest) return <p className="text-sm text-muted-foreground">No data.</p>;
  return <>
    <div className="grid grid-cols-2 gap-2">
      <Tile label={`FII futures (${latest.date})`} value={fmtCr(latest.fiiFutures)} tone={tone(latest.fiiFutures)} sub={`Idx ${fmtCr(latest.netIdxFutures)} · Stock ${fmtCr(latest.netStockFutures)}`} />
      <Tile label={`FII options (${latest.date})`} value={fmtCr(latest.fiiOptions)} tone={tone(latest.fiiOptions)} sub={`Idx ${fmtCr(latest.netIdxOptions)} · Stock ${fmtCr(latest.netStockOptions)}`} />
    </div>
    <section className="space-y-2 border-y border-border py-3">
      <h2 className="text-sm font-semibold">FII futures vs options (last {chart.length} sessions)</h2>
      <div className="h-56"><ResponsiveContainer width="100%" height="100%"><BarChart data={chart}><XAxis dataKey="date" fontSize={10} /><YAxis fontSize={10} /><Tooltip formatter={(v: number) => `${v.toFixed(0)} Cr`} /><ReferenceLine y={0} stroke="hsl(var(--border))" /><Bar dataKey="Futures" fill="hsl(var(--primary))" /><Bar dataKey="Options" fill="hsl(var(--gain))" /></BarChart></ResponsiveContainer></div>
    </section>
    <Table head={['Date', 'FII Fut', 'FII Opt', 'Idx Fut', 'Idx Opt', 'Stk Fut', 'Stk Opt']} rows={rows.slice(0, 15).map(r => [r.date, <span className={tone(r.fiiFutures)}>{fmtCr(r.fiiFutures)}</span>, <span className={tone(r.fiiOptions)}>{fmtCr(r.fiiOptions)}</span>, <span className={tone(r.netIdxFutures)}>{fmtCr(r.netIdxFutures)}</span>, <span className={tone(r.netIdxOptions)}>{fmtCr(r.netIdxOptions)}</span>, <span className={tone(r.netStockFutures)}>{fmtCr(r.netStockFutures)}</span>, <span className={tone(r.netStockOptions)}>{fmtCr(r.netStockOptions)}</span>])} />
    <Footer sourceAt={sourceAt} />
  </>;
}

function Tile({ label, value, tone, sub }: { label: string; value: string; tone: string; sub?: string }) {
  return <div className="glass-card rounded-lg p-3">
    <p className="text-xs text-muted-foreground">{label}</p>
    <p className={`mt-1 text-2xl font-semibold tabular-nums ${tone}`}>{value}</p>
    {sub && <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">{sub}</p>}
  </div>;
}

function ChartSection({ chart }: { chart: { date: string; FII: number; DII: number }[] }) {
  return <section className="space-y-2 border-y border-border py-3">
    <h2 className="text-sm font-semibold">Last {chart.length} sessions</h2>
    <div className="h-56"><ResponsiveContainer width="100%" height="100%"><BarChart data={chart}><XAxis dataKey="date" fontSize={10} /><YAxis fontSize={10} /><Tooltip formatter={(v: number) => `${v.toFixed(0)} Cr`} /><ReferenceLine y={0} stroke="hsl(var(--border))" /><Bar dataKey="FII" fill="hsl(var(--primary))" /><Bar dataKey="DII" fill="hsl(var(--gain))" /></BarChart></ResponsiveContainer></div>
  </section>;
}

function Table({ head, rows }: { head: string[]; rows: (string | number | JSX.Element)[][] }) {
  return <div className="overflow-x-auto rounded-lg border border-border text-xs">
    <table className="w-full tabular-nums"><thead className="bg-muted/40 text-muted-foreground"><tr>{head.map((h, i) => <th key={h} className={`px-2 py-1.5 ${i === 0 ? 'text-left' : 'text-right'}`}>{h}</th>)}</tr></thead>
    <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-border">{r.map((c, j) => <td key={j} className={`px-2 py-1.5 ${j === 0 ? 'text-left' : 'text-right'}`}>{c}</td>)}</tr>)}</tbody></table>
  </div>;
}

function Footer({ sourceAt }: { sourceAt?: string }) {
  return <p className="text-[11px] text-muted-foreground">Values in ₹ crore · Source {sourceAt ? new Date(sourceAt).toLocaleString() : '—'} · Observations only, not advice.</p>;
}
