import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AreaChart,Area,ResponsiveContainer,XAxis,YAxis,Tooltip } from 'recharts';
import ToolLayout from '@/components/tools/ToolLayout';
import MarketSwitch from '@/components/tools/MarketSwitch';
import { type ToolMarket } from '@/lib/tools/markets';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
type Snapshot={advancers:number;decliners:number;unchanged:number;expected:number;missing:number;source_at:string|null;source_to:string|null;ingested_at:string;bucket_at:string;cumulative_ad:number;session_date:string};
export default function BreadthPage(){
  const [market,setMarket]=useState<ToolMarket>('stocks');
  const q=useQuery({queryKey:['tools-breadth',market],refetchInterval:180000,refetchIntervalInBackground:false,staleTime:120000,queryFn:async()=>{const r=await supabase.functions.invoke('tools-breadth',{body:{market}});if(r.error)throw new Error('Breadth could not be loaded.');return r.data as {status:string;message?:string;snapshot:Snapshot|null;history?:Snapshot[];marketClosed?:boolean};}});
  const s=q.data?.snapshot?.expected?q.data.snapshot:null,covered=s?s.expected-s.missing:0;
  const ratio=s&&s.decliners>0?(s.advancers/s.decliners).toFixed(2):'—';
  return <ToolLayout title="Advance/Decline"><MarketSwitch value={market} onChange={setMarket}/>
    {q.isLoading&&<p className="text-muted-foreground">Loading market breadth…</p>}
    {(q.error||q.data?.status==='unavailable')&&<div className="space-y-3 text-warning"><p>{q.data?.message??q.error?.message}</p><Button variant="outline" onClick={()=>q.refetch()}>Retry</Button></div>}
    {s&&<><div className="grid grid-cols-2 gap-2 lg:grid-cols-4">{[['Advancers',s.advancers,'text-gain'],['Decliners',s.decliners,'text-loss'],['Unchanged',s.unchanged,'text-muted-foreground'],['A/D ratio',ratio,'text-primary']].map(([label,value,tone])=><div className="glass-card rounded-lg p-3" key={label}><p className="text-xs text-muted-foreground">{label}</p><p className={`mt-1 text-2xl font-semibold tabular-nums ${tone}`}>{value}</p></div>)}</div>
      <div className="flex flex-wrap justify-between gap-3 text-xs text-muted-foreground"><span>Coverage {covered}/{s.expected} · {s.missing} unavailable</span><span>{market==='crypto'?'Rolling 24h comparison':'Previous-close comparison'} · {q.data?.marketClosed?'Market closed':'Cached snapshot'}</span></div>
      <div className="grid grid-cols-2 gap-2"><p className="text-gain">Up {covered?(s.advancers/covered*100).toFixed(1):'—'}%</p><p className="text-loss">Down {covered?(s.decliners/covered*100).toFixed(1):'—'}%</p></div>
      <section className="space-y-3 border-y border-border py-3"><h2 className="font-semibold">Cumulative A/D line</h2><div className="h-52 sm:h-64"><ResponsiveContainer width="100%" height="100%"><AreaChart data={(q.data?.history??[]).filter(p=>p.session_date===s.session_date).slice().reverse()}><XAxis dataKey="bucket_at" tickFormatter={v=>new Date(v).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}/><YAxis/><Tooltip/><Area type="linear" dataKey="cumulative_ad" stroke="hsl(var(--primary))" fill="hsl(var(--primary) / 0.12)" isAnimationActive={false}/></AreaChart></ResponsiveContainer></div></section>
      <p className="text-xs text-muted-foreground">{market==='stocks'?'Tracked NSE stock master':market==='fno'?'Configured F&O underlyings':'Tracked crypto pairs'} · Source {s.source_at?new Date(s.source_at).toLocaleString():'unavailable'}{s.source_to!==s.source_at&&s.source_to?` – ${new Date(s.source_to).toLocaleString()}`:''} · {q.data?.status==='unavailable'?'Last valid snapshot':Date.now()-Date.parse(s.source_to??s.ingested_at)>20*60000?'Stale source data':'Source timestamp retained'} · Observations only, not investment advice.</p>
    </>}
    {!q.isLoading&&q.data?.status==='loading'&&<p className="text-muted-foreground">A shared refresh is in progress.</p>}
  </ToolLayout>;
}