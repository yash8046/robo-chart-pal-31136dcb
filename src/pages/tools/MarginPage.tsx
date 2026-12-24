import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Lock, Save, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import ToolLayout from '@/components/tools/ToolLayout';
import MarketSwitch from '@/components/tools/MarketSwitch';
import { type ToolMarket } from '@/lib/tools/markets';
import { useAuth } from '@/contexts/AuthContext';
import { useSubscription } from '@/hooks/useSubscription';
import { useFeatureEnabled } from '@/lib/featureFlags';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { clampFee, clampMargin, DEFAULT_REPLAY_OVERRIDES, readReplayOverrides, writeReplayOverrides } from '@/lib/replay/settings';
const defaults={stock_leverage:1,stock_interest_pct:0,pledge_charge:0,unpledge_charge:0,fno_margin_pct:0.12,crypto_leverage:1};
export default function MarginPage(){
  const {user}=useAuth();const {subscription}=useSubscription();const enabled=useFeatureEnabled('custom_margin_enabled',false);
  const [market,setMarket]=useState<ToolMarket>('stocks');const [values,setValues]=useState(defaults);const [saving,setSaving]=useState(false);
  const paid=subscription?.plan==='trader'||subscription?.plan==='pro';
  const q=useQuery({queryKey:['custom-margin',user?.id],enabled:!!user,queryFn:async()=>{const r=await supabase.from('custom_margin_settings').select('*').eq('user_id',user?.id??'').maybeSingle();if(r.error)throw r.error;if(r.data)setValues({...defaults,...r.data,fno_margin_pct:Number(r.data.fno_margin_pct??0.12)});return r.data;}});
  const save=async(reset=false)=>{if(!Object.values(values).every(Number.isFinite))return toast.error('Enter valid numbers.');setSaving(true);const r=await supabase.rpc('save_custom_margin',{_settings:reset?null:values});setSaving(false);if(r.error)return toast.error(r.error.message);if(reset)setValues(defaults);toast.success(reset?'Margin defaults restored':'Margin settings saved');await q.refetch();};
  const fields=market==='stocks'?[['stock_leverage','Maximum leverage',1,10],['stock_interest_pct','Annual funding interest (%)',0,36],['pledge_charge','Pledge charge (₹)',0,1000],['unpledge_charge','Unpledge charge (₹)',0,1000]]:market==='crypto'?[['crypto_leverage','Maximum leverage',1,10]]:[['fno_margin_pct','Margin (%)',5,100]];
  return <ToolLayout title="Custom Margin"><MarketSwitch value={market} onChange={setMarket}/>
    {!paid?<div className="space-y-3 py-4"><Lock className="h-8 w-8 text-primary"/><h2 className="text-xl font-semibold">Pro plan required</h2><Button asChild><Link to="/credits">View plans</Link></Button></div>:<>
      {!enabled&&<p className="text-warning">Custom margin is not enabled. Existing account settings remain unchanged.</p>}
      {q.error&&<p className="text-loss">Settings could not be loaded.</p>}
      <div className="max-w-xl space-y-3">{fields.map(([key,label,min,max])=><label key={String(key)} className="block space-y-2"><span className="text-sm text-muted-foreground">{label}</span><Input aria-label={String(label)} type="number" min={Number(min)} max={Number(max)} step={key==='fno_margin_pct'?1:0.1} value={key==='fno_margin_pct'?values.fno_margin_pct*100:values[key as keyof typeof defaults]} disabled={!enabled||saving} onChange={e=>setValues(prev=>({...prev,[String(key)]:Number(e.target.value)/(key==='fno_margin_pct'?100:1)}))}/></label>)}</div>
      <div className="flex gap-2"><Button disabled={!enabled||saving} onClick={()=>save()}><Save className="mr-2 h-4 w-4"/>Save</Button><Button variant="outline" disabled={!enabled||saving} onClick={()=>save(true)}><RotateCcw className="mr-2 h-4 w-4"/>Reset</Button></div>
    </>}
    <ReplayOverridesSection/>
  </ToolLayout>;
}

// Device-only Replay overrides: brokerage per order + margin per lot + a
// full-notional toggle. Persisted to localStorage via the shared helpers so
// the replay panel picks them up on focus or via the replay-overrides-changed
// event. Available to every plan — these are UI preferences, not entitlements.
function ReplayOverridesSection() {
  const initial = readReplayOverrides();
  const [fee, setFee] = useState(String(initial.feePerOrder));
  const [margin, setMargin] = useState(String(Math.round(initial.marginPct * 1000) / 10));
  const [preferMargin, setPreferMargin] = useState(initial.preferMarginCollateral);

  const save = () => {
    writeReplayOverrides({
      feePerOrder: clampFee(Number(fee) || 0),
      marginPct: clampMargin((Number(margin) || 0) / 100),
      preferMarginCollateral: preferMargin,
    });
    toast.success('Replay settings saved · they apply on your next fill');
  };
  const reset = () => {
    setFee(String(DEFAULT_REPLAY_OVERRIDES.feePerOrder));
    setMargin(String(Math.round(DEFAULT_REPLAY_OVERRIDES.marginPct * 1000) / 10));
    setPreferMargin(DEFAULT_REPLAY_OVERRIDES.preferMarginCollateral);
    writeReplayOverrides(DEFAULT_REPLAY_OVERRIDES);
    toast.success('Replay defaults restored');
  };

  return (
    <section className="mt-8 border-t border-border/40 pt-6">
      <div className="mb-3">
        <h2 className="text-lg font-semibold">Replay · Brokerage &amp; Margin</h2>
        <p className="text-xs text-muted-foreground">
          Applies to historical replay sessions only. Server-side live paper trading uses its own
          charges table. Settings sync to this device, so you can match your real broker's fee
          (Zerodha ₹20, free-brokerage apps ₹0) and leverage.
        </p>
      </div>
      <div className="grid max-w-xl grid-cols-2 gap-3">
        <label className="block space-y-2">
          <span className="text-sm text-muted-foreground">Brokerage per order (₹)</span>
          <Input inputMode="decimal" value={fee} onChange={e => setFee(e.target.value)} className="font-mono" />
        </label>
        <label className="block space-y-2">
          <span className="text-sm text-muted-foreground">Margin per lot (%)</span>
          <Input inputMode="decimal" value={margin} onChange={e => setMargin(e.target.value)} className="font-mono" disabled={!preferMargin} />
        </label>
      </div>
      <div className="mt-3 flex max-w-xl items-start justify-between gap-3 rounded-xl bg-card/40 p-3">
        <div>
          <p className="text-sm font-semibold">Use margin collateral</p>
          <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
            On: locks only Margin% × notional per lot (matches live F&amp;O).
            Off: locks the full contract value (₹17 L per NIFTY lot).
          </p>
        </div>
        <Switch aria-label="Use margin collateral" checked={preferMargin} onCheckedChange={setPreferMargin} />
      </div>
      <div className="mt-3 flex gap-2">
        <Button onClick={save}><Save className="mr-2 h-4 w-4" />Save</Button>
        <Button variant="outline" onClick={reset}><RotateCcw className="mr-2 h-4 w-4" />Reset</Button>
      </div>
    </section>
  );
}