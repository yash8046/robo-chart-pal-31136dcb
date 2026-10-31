import { useState } from 'react';
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AppSelect } from '@/components/ui/app-select';
import { type JournalTrade } from '@/lib/tools/journal';
type Journal = { journal_key: string; setup_label: string; tags: string[] };
export default function JournalInsights({ trades, journals }: { trades: JournalTrade[]; journals: Journal[] }) {
  const [by, setBy] = useState('symbol');
  const ordered = trades.slice().sort((a,b)=>a.closed_at.localeCompare(b.closed_at));
  let total=0;
  const equity=ordered.map(t=>({date:new Date(t.closed_at).toLocaleDateString(),pnl:total+=Number(t.realized_pnl)}));
  const days=new Map<string,number>(), groups=new Map<string,{count:number;pnl:number}>();
  for(const t of ordered){
    const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata'}).format(new Date(t.closed_at));days.set(day,(days.get(day)??0)+Number(t.realized_pnl));
    const journal=journals.find(j=>j.journal_key===t.journal_key);
    const keys=by==='tag'?journal?.tags.length?journal.tags:['Untagged']:[by==='setup'?journal?.setup_label||'Unlabelled':by==='market'?t.market:t.symbol];
    for(const k of keys){const prior=groups.get(k)??{count:0,pnl:0};groups.set(k,{count:prior.count+1,pnl:prior.pnl+Number(t.realized_pnl)});}
  }
  return <section className="space-y-5 border-y border-border py-5">
    <h2 className="font-semibold">Closed-trade P&L curve</h2><div className="h-56"><ResponsiveContainer width="100%" height="100%"><AreaChart data={equity}><XAxis dataKey="date"/><YAxis/><Tooltip/><Area dataKey="pnl" type="linear" stroke="hsl(var(--primary))" fill="hsl(var(--primary) / 0.12)" isAnimationActive={false}/></AreaChart></ResponsiveContainer></div>
    <h2 className="font-semibold">Calendar P&L</h2><div className="grid grid-cols-3 gap-2 sm:grid-cols-7">{[...days.entries()].slice(-35).map(([date,pnl])=><div key={date} className={`rounded-md border border-border p-2 text-xs tabular-nums ${pnl>0?'bg-gain/10 text-gain':pnl<0?'bg-loss/10 text-loss':'bg-muted text-muted-foreground'}`}><time>{date.slice(5)}</time><p className="mt-1">{pnl.toFixed(2)}</p></div>)}</div>
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">Breakdown</h2><AppSelect compact value={by} onChange={setBy} options={['symbol','tag','setup','market'].map(value=>({value,label:value[0].toUpperCase()+value.slice(1)}))}/></div>
    <div className="divide-y divide-border">{[...groups.entries()].sort((a,b)=>b[1].count-a[1].count).slice(0,30).map(([label,values])=><div key={label} className="flex justify-between gap-3 py-2 text-sm"><span className="min-w-0 break-words">{label} · {values.count}</span><span className={`shrink-0 tabular-nums ${values.pnl>=0?'text-gain':'text-loss'}`}>{values.pnl.toFixed(2)}</span></div>)}</div>
  </section>;
}