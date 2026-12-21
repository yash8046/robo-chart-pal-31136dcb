import { useState } from 'react';
import { Loader2, Sparkles, Wand2, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { useRewardedAd } from '@/hooks/useRewardedAd';
import LowCreditsPopup from '@/components/LowCreditsPopup';
import CreditConfirmPopup from '@/components/CreditConfirmPopup';
import { useGamificationContext } from '@/contexts/GamificationContext';
import type { LegSpec } from '../../../supabase/functions/_shared/options/strategy';
import type { GeneratedStrategy, InsightOutput } from '../../../supabase/functions/_shared/options/aiFacts';
import { readSupabaseErrorPayload } from '@/lib/supabaseErrorPayload';
import { gateAi } from '@/lib/aiGate';

const DISCLAIMER = 'AI Insight — observations only, not investment advice. Based on model prices, not exchange quotes.';
const TTL = 10 * 60_000;
const cache = new Map<string, { at: number; value: InsightOutput }>();

type Payload = { mode: 'chain'; symbol: string; expiry: string } | { mode: 'strategy'; symbol: string; expiry: string; legs: LegSpec[] };

async function invoke<T>(body: Record<string, unknown>): Promise<T> {
  if (!gateAi('AI Insight')) throw new Error('Claim account to use AI insights.');
  const { data, error } = await supabase.functions.invoke('fno-ai-insight', { body });
  if (error) {
    const payload = await readSupabaseErrorPayload(error);
    throw new Error(payload?.error === 'INSUFFICIENT_CREDITS' ? 'Not enough credits.' : payload?.error ?? error.message);
  }
  if (data?.error) throw new Error(data.error);
  if (data?.status === 'unavailable') throw new Error(data.message);
  return data as T;
}

const BIAS_CLS = { BULLISH: 'bg-gain/15 text-gain', BEARISH: 'bg-loss/15 text-loss', NEUTRAL: 'bg-muted text-muted-foreground' } as const;

function InsightCard({ value, onClose }: { value: InsightOutput; onClose: () => void }) {
  const bullPct = Math.round(value.score);
  const bearPct = 100 - bullPct;
  return (
    <div className="glass-card space-y-2 rounded-2xl p-3 text-sm" role="region" aria-label="AI Insight">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2"><span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold text-primary">AI Insight</span><span className={cn('rounded-full px-2 py-0.5 text-[10px] font-semibold', BIAS_CLS[value.bias])}>{value.bias} BIAS</span></div>
        <Button variant="ghost" size="icon" className="min-h-11 min-w-11 -mr-2 -mt-2" aria-label="Close insight" onClick={onClose}><X /></Button>
      </div>
      <div>
        <div className="flex items-baseline justify-between text-[11px] font-semibold"><span className="text-gain">{bullPct}% Bullish</span><span className="text-loss">{bearPct}% Bearish</span></div>
        <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-loss/20" role="progressbar" aria-valuenow={bullPct} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full bg-gradient-to-r from-gain to-gain/80 transition-[width] duration-500 ease-out" style={{ width: `${bullPct}%` }} />
        </div>
      </div>
      <p className="font-semibold">{value.headline}</p>
      <ul className="list-disc space-y-1 pl-4 text-muted-foreground">{value.observations.map((o, i) => <li key={i}>{o}</li>)}</ul>
      <p className="text-[11px] text-muted-foreground">{DISCLAIMER}</p>
    </div>
  );
}

/** "Explain this chain" / "Explain this strategy": bias + observations, credit-gated. */
export function FnoExplainButton({ payload, label, disabled, onExplained }: { payload: Payload; label: string; disabled?: boolean; onExplained?: () => void }) {
  const gate = useRewardedAd('F&O AI Insight');
  const { awardXP } = useGamificationContext();
  const [loading, setLoading] = useState(false);
  const [value, setValue] = useState<InsightOutput | null>(null);
  const key = JSON.stringify(payload);
  const run = () => {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL) { setValue(hit.value); return; }
    void gate.gateWithAd(async () => {
      setLoading(true);
      try {
        const r = await invoke<{ result: InsightOutput }>(payload);
        cache.set(key, { at: Date.now(), value: r.result });
        setValue(r.result);
        awardXP('AI_INSIGHT_USED').catch(() => {});
        onExplained?.();
        return 'server';
      } catch (e) { toast.error(e instanceof Error ? e.message : 'AI Insight failed'); return false; }
      finally { setLoading(false); }
    });
  };
  return (
    <div className="space-y-2">
      <Button variant="outline" className="min-h-11 rounded-full" disabled={disabled || loading} onClick={run}>{loading ? <Loader2 className="animate-spin" /> : <Sparkles />}{label}</Button>
      {value && <InsightCard value={value} onClose={() => setValue(null)} />}
      {!value && <p className="text-[10px] text-muted-foreground">AI Insight · observations only, not advice · {gate.creditCost} credits</p>}
      <LowCreditsPopup open={gate.showLowCreditsPopup} credits={gate.credits} needed={gate.creditCost} onWatchAd={gate.handleWatchAd} onClose={gate.dismissPopup} />
      <CreditConfirmPopup open={gate.showConfirmPopup} credits={gate.credits} cost={gate.creditCost} featureName="F&O AI Insight" onConfirm={gate.handleConfirm} onClose={gate.dismissConfirm} />
    </div>
  );
}

/** "Describe a view → strategy": returns starting-point legs for the user to review. */
export function FnoViewGenerator({ symbol, expiry, onLegs }: { symbol: string; expiry: string; onLegs: (g: GeneratedStrategy) => void }) {
  const gate = useRewardedAd('F&O AI Strategy');
  const [view, setView] = useState('');
  const [loading, setLoading] = useState(false);
  const run = () => void gate.gateWithAd(async () => {
    setLoading(true);
    try {
      const r = await invoke<{ result: GeneratedStrategy }>({ mode: 'generate', symbol, expiry, view: view.trim() });
      onLegs(r.result);
      toast.success('Starting-point legs loaded', { description: 'Review every leg — this is not advice.' });
      return 'server';
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Generation failed'); return false; }
    finally { setLoading(false); }
  });
  return (
    <div className="space-y-2">
      <h2 className="text-sm font-semibold">Describe a view</h2>
      <Textarea value={view} onChange={e => setView(e.target.value)} rows={2} maxLength={400} placeholder="e.g. I expect NIFTY to stay in a range until expiry with lower volatility" className="resize-none rounded-xl text-sm" />
      <Button variant="outline" className="min-h-11 w-full rounded-full" disabled={loading || view.trim().length < 8} onClick={run}>{loading ? <Loader2 className="animate-spin" /> : <Wand2 />}Generate starting point · {gate.creditCost} credits</Button>
      <p className="text-[10px] text-muted-foreground">AI Insight produces a starting point for your own review, not a recommendation.</p>
      <LowCreditsPopup open={gate.showLowCreditsPopup} credits={gate.credits} needed={gate.creditCost} onWatchAd={gate.handleWatchAd} onClose={gate.dismissPopup} />
      <CreditConfirmPopup open={gate.showConfirmPopup} credits={gate.credits} cost={gate.creditCost} featureName="F&O AI Strategy" onConfirm={gate.handleConfirm} onClose={gate.dismissConfirm} />
    </div>
  );
}
