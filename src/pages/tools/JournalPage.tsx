import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Plus, Save, Upload, Sparkles, Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import ToolLayout from '@/components/tools/ToolLayout';
import MarketSwitch from '@/components/tools/MarketSwitch';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { AppSelect } from '@/components/ui/app-select';
import { type ToolMarket } from '@/lib/tools/markets';
import { journalStats, validJournalNotes, type JournalTrade } from '@/lib/tools/journal';
import JournalInsights from '@/components/tools/JournalInsights';
import { useSubscription } from '@/hooks/useSubscription';
import { useRewardedAd } from '@/hooks/useRewardedAd';
import { useGamificationContext } from '@/contexts/GamificationContext';
import CreditConfirmPopup from '@/components/CreditConfirmPopup';
import LowCreditsPopup from '@/components/LowCreditsPopup';
import { readSupabaseErrorPayload } from '@/lib/supabaseErrorPayload';

export default function JournalPage() {
  const { user } = useAuth(); const client = useQueryClient();
  const { plan } = useSubscription(); const pro = plan === 'trader' || plan === 'pro';
  const gate = useRewardedAd('Explain Trade'); const { awardXP } = useGamificationContext();
  const [reviewing,setReviewing]=useState(false);
  const [market, setMarket] = useState<ToolMarket>('stocks'); const [inbox, setInbox] = useState(true);
  const [key, setKey] = useState<string | null>(null); const [note, setNote] = useState(''); const [reflection, setReflection] = useState('');
  const [setup, setSetup] = useState(''); const [chosenTags, setChosenTags] = useState<string[]>([]); const [tagName, setTagName] = useState('');
  const [screenshot, setScreenshot] = useState<string | null>(null); const [saving, setSaving] = useState(false);
  const image = useQuery({ queryKey: ['journal-image',user?.id,screenshot], enabled: !!user && !!screenshot, queryFn:async()=>{if(!screenshot)return null;const r=await supabase.storage.from('journal-screenshots').createSignedUrl(screenshot,300);if(r.error)throw r.error;return r.data.signedUrl;},staleTime:240000 });
  const q = useQuery({ queryKey: ['tool-journal', user?.id], enabled: !!user, queryFn: async () => {
    const [trades, journals, tags] = await Promise.all([
      supabase.from('tool_closed_trades').select('*').eq('user_id', user?.id ?? '').order('closed_at', { ascending: false }).limit(1000),
      supabase.from('trade_journals').select('*').eq('user_id', user?.id ?? ''),
      supabase.from('journal_tags').select('name').eq('user_id', user?.id ?? '').order('name'),
    ]); if (trades.error || journals.error || tags.error) throw new Error('Journal could not be loaded.');
    return { trades: trades.data as unknown as JournalTrade[], journals: journals.data, tags: tags.data };
  }});
  const trades = (q.data?.trades ?? []).filter(t => t.market === market);
  const stats = journalStats(trades);
  const display = trades.filter(t => !inbox || !q.data?.journals.some(j => j.journal_key === t.journal_key && j.reviewed_at));
  const open = (journalKey: string) => { const j = q.data?.journals.find(j => j.journal_key === journalKey); setKey(journalKey); setNote(j?.note ?? ''); setReflection(j?.reflection ?? ''); setSetup(j?.setup_label ?? ''); setChosenTags(j?.tags ?? []); setScreenshot(j?.screenshot_path ?? null); };
  const save = async () => {
    if (!user || !key || !validJournalNotes(note, reflection)) return;
    setSaving(true);
    const { error } = await supabase.from('trade_journals').upsert({ user_id: user.id, journal_key: key, journal_key_type: key.startsWith('day:') ? 'day' : 'trade', note, reflection, setup_label: setup, tags: chosenTags, screenshot_path: screenshot, reviewed_at: new Date().toISOString() });
    setSaving(false); if (error) return toast.error(error.message); toast.success('Journal saved'); await awardXP('JOURNAL_REVIEWED'); await client.invalidateQueries({ queryKey: ['tool-journal', user.id] }); setKey(null);
  };
  const addTag = async () => {
    if (!user || !tagName.trim() || (q.data?.tags.length ?? 0) >= 20) return;
    const { error } = await supabase.from('journal_tags').insert({ user_id: user.id, name: tagName.trim() });
    if (error) return toast.error(error.message); setTagName(''); await client.invalidateQueries({ queryKey: ['tool-journal', user.id] });
  };
  const upload = async (file?: File) => {
    if (!file || !user || !file.type.startsWith('image/') || file.size > 5 * 1024 * 1024) return toast.error('Choose an image up to 5 MB.');
    const path = `${user.id}/${crypto.randomUUID()}.${file.type === 'image/png' ? 'png' : 'jpg'}`;
    const { error } = await supabase.storage.from('journal-screenshots').upload(path, file, { contentType: file.type });
    if (error) return toast.error(error.message); setScreenshot(path); toast.success('Screenshot attached');
  };
  const money = (n: number | null) => n === null ? '—' : new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(n);
  const aiReview=()=>{if(!pro)return toast.info('Pro plan required');if(!key)return;void gate.gateWithAd(async()=>{setReviewing(true);try{const r=await supabase.functions.invoke('journal-review',{body:{journal_key:key}});if(r.error){const p=await readSupabaseErrorPayload(r.error);throw new Error(p?.error??r.error.message);}await client.invalidateQueries({queryKey:['tool-journal',user?.id]});await awardXP('AI_INSIGHT_USED');return 'server';}catch(e){toast.error(e instanceof Error?e.message:'Review unavailable');return false;}finally{setReviewing(false);}});};
  const savedReview=q.data?.journals.find(j=>j.journal_key===key)?.ai_review as {thought_process?:string[];behavior?:string[];limitations?:string[]}|undefined;
  return <ToolLayout title="Trade Journal"><MarketSwitch value={market} onChange={setMarket} />
    <div className="grid grid-cols-2 gap-2 md:grid-cols-5">{[['Win rate', stats.winRate === null ? '—' : `${money(stats.winRate)}%`], ['Avg R', money(stats.avgR)], ['Expectancy', money(stats.expectancy)], ['Profit factor', money(stats.profitFactor)], ['Closed trades', stats.count]].map(([label, value]) => <div key={label} className="glass-card rounded-lg p-3"><div className="text-xs text-muted-foreground">{label}</div><div className="mt-1 text-lg font-semibold tabular-nums">{value}</div></div>)}</div>
    {!!trades.length&&<JournalInsights trades={trades} journals={q.data?.journals??[]}/>}
    <div className="flex flex-wrap gap-2"><Button variant={inbox ? 'secondary' : 'ghost'} onClick={() => setInbox(true)}>Review inbox</Button><Button variant={!inbox ? 'secondary' : 'ghost'} onClick={() => setInbox(false)}>All trades</Button><Button variant="outline" onClick={() => open(`day:${new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata'}).format(new Date())}`)}><Plus className="mr-2 h-4 w-4" />Day journal</Button></div>
    {q.isLoading && <p className="text-muted-foreground">Loading trades…</p>}{q.error && <div className="text-loss"><p>{q.error.message}</p><Button variant="outline" onClick={() => q.refetch()}>Retry</Button></div>}
    {key && <section className="space-y-4 border-y border-border py-5"><h2 className="font-semibold">{key.startsWith('day:') ? key.slice(4) : trades.find(t => t.journal_key === key)?.symbol}</h2>
      <label className="block space-y-2"><span className="text-sm">Quick note ({[...note].length}/200)</span><Textarea value={note} maxLength={200} onChange={e => setNote(e.target.value)} /></label>
      <label className="block space-y-2"><span className="text-sm">Reflection ({[...reflection].length}/1000)</span><Textarea value={reflection} maxLength={1000} onChange={e => setReflection(e.target.value)} /></label>
      <label className="block space-y-2"><span className="text-sm">Setup</span><Input value={setup} maxLength={80} onChange={e => setSetup(e.target.value)} /></label>
      {key&&!key.startsWith('day:')&&(()=>{const t=trades.find(t=>t.journal_key===key);return t?<p className="text-xs text-muted-foreground">Entry {money(t.entry_price)} · Exit {money(t.exit_price)} · Quantity {t.quantity??'—'} · R {t.initial_risk&&t.initial_risk>0?(Number(t.realized_pnl)/t.initial_risk).toFixed(2):'—'} · Held {t.opened_at?`${Math.max(0,(Date.parse(t.closed_at)-Date.parse(t.opened_at))/3600000).toFixed(1)}h`:'—'}</p>:null;})()}
      <div className="flex flex-wrap gap-2">{q.data?.tags.map(t => <Button key={t.name} size="sm" variant={chosenTags.includes(t.name) ? 'secondary' : 'outline'} onClick={() => setChosenTags(prev => prev.includes(t.name) ? prev.filter(x => x !== t.name) : [...prev, t.name])}>{t.name}</Button>)}</div>
      <div className="flex gap-2"><Input aria-label="New tag" placeholder="New tag" value={tagName} maxLength={30} onChange={e => setTagName(e.target.value)} /><Button variant="outline" disabled={(q.data?.tags.length ?? 0) >= 20} onClick={addTag}><Plus className="mr-2 h-4 w-4" />Tag ({q.data?.tags.length ?? 0}/20)</Button></div>
      <div className="flex flex-wrap gap-2"><Button asChild variant="outline"><label className="cursor-pointer"><Upload className="mr-2 h-4 w-4" />{screenshot ? 'Screenshot attached' : 'Screenshot'}<input className="hidden" type="file" accept="image/*" onChange={e => upload(e.target.files?.[0])} /></label></Button><Button disabled={saving} onClick={save}><Save className="mr-2 h-4 w-4" />Save review</Button><Button variant="ghost" onClick={() => setKey(null)}>Cancel</Button></div>
      {image.data&&<img src={image.data} alt="Trade journal screenshot" className="max-h-80 max-w-full rounded-lg object-contain"/>}
      {screenshot&&<Button variant="ghost" onClick={()=>setScreenshot(null)}><Trash2 className="mr-2 h-4 w-4"/>Remove attachment</Button>}
      <Button variant="outline" disabled={reviewing||!q.data?.journals.some(j=>j.journal_key===key)} onClick={aiReview}>{reviewing?<Loader2 className="mr-2 h-4 w-4 animate-spin"/>:<Sparkles className="mr-2 h-4 w-4"/>}AI Insight · {pro?`${gate.creditCost} credits`:'Pro'}</Button><p className="text-xs text-muted-foreground">Observations only, not investment advice.</p>
      {savedReview&&[['Thought process',savedReview.thought_process],['Behavior',savedReview.behavior],['Limitations',savedReview.limitations]].map(([label,items])=><div key={String(label)} className="space-y-2 text-sm"><h3 className="font-semibold">{String(label)}</h3><ul className="list-disc space-y-1 pl-5 text-muted-foreground">{(items as string[]|undefined)?.map((item,i)=><li key={i}>{item}</li>)}</ul></div>)}
    </section>}
    <div className="divide-y divide-border">{display.map(t => <Button variant="ghost" key={t.journal_key} className="h-auto w-full justify-between rounded-none py-3 whitespace-normal text-left" onClick={() => open(t.journal_key)}><span className="flex items-center gap-3"><BookOpen className="h-4 w-4 text-primary" /><span><span className="block font-semibold">{t.symbol}</span><span className="text-xs text-muted-foreground">{new Date(t.closed_at).toLocaleString()} · {t.quantity ?? '—'} units</span></span></span><span className={Number(t.realized_pnl) >= 0 ? 'text-gain' : 'text-loss'}>{t.currency === 'INR' ? '₹' : t.currency} {money(Number(t.realized_pnl))}</span></Button>)}</div>
    {!q.isLoading && !display.length && <p className="py-4 text-center text-muted-foreground">{inbox ? 'No trades awaiting review.' : 'No closed trades in this market.'}</p>}
    {!!q.data?.journals.filter(j => j.journal_key_type === 'day').length && <AppSelect value="" placeholder="Day journals" onChange={open} options={q.data.journals.filter(j => j.journal_key_type === 'day').map(j => ({ value: j.journal_key, label: j.journal_key.slice(4) }))} />}
    <LowCreditsPopup open={gate.showLowCreditsPopup} credits={gate.credits} needed={gate.creditCost} onWatchAd={gate.handleWatchAd} onClose={gate.dismissPopup}/>
    <CreditConfirmPopup open={gate.showConfirmPopup} credits={gate.credits} cost={gate.creditCost} featureName="Journal AI Insight" onConfirm={gate.handleConfirm} onClose={gate.dismissConfirm}/>
  </ToolLayout>;
}