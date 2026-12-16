/** Compact AI Insight entry point for the F&O terminal (View Chart page).
 *  Small Sparkles pill in the toolbar. On click, calls the existing
 *  `fno-ai-insight` edge function (mode=chain) via the shared credit
 *  gate + rewarded-ad flow, and shows the resulting BULLISH/BEARISH/
 *  NEUTRAL bias + observations as a glass card.
 *
 *  Same voice + guardrails as the insight on the option-chain sheet:
 *  observations only, never buy/sell/target/stop directives. Caches
 *  per (symbol, expiry) for 10 min so re-opens are free. */
import { useState } from 'react';
import { Loader2, Sparkles, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useRewardedAd } from '@/hooks/useRewardedAd';
import LowCreditsPopup from '@/components/LowCreditsPopup';
import CreditConfirmPopup from '@/components/CreditConfirmPopup';
import { useGamificationContext } from '@/contexts/GamificationContext';
import type { InsightOutput } from '../../../../supabase/functions/_shared/options/aiFacts';

const DISCLAIMER = 'AI Insight — observations only, not investment advice. Based on model prices, not exchange quotes.';
const TTL = 10 * 60_000;
const cache = new Map<string, { at: number; value: InsightOutput }>();
const BIAS_CLS = {
  BULLISH: 'bg-gain/15 text-gain',
  BEARISH: 'bg-loss/15 text-loss',
  NEUTRAL: 'bg-muted text-muted-foreground',
} as const;

interface Props {
  symbol: string;
  expiry: string | null | undefined;
}

export default function FnoChartAiInsight({ symbol, expiry }: Props) {
  const gate = useRewardedAd('F&O AI Insight');
  const { awardXP } = useGamificationContext();
  const [loading, setLoading] = useState(false);
  const [value, setValue] = useState<InsightOutput | null>(null);

  const canRun = !!expiry && !loading;
  const key = `${symbol}:${expiry ?? ''}`;

  const run = () => {
    if (!expiry) return;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL) { setValue(hit.value); return; }
    void gate.gateWithAd(async () => {
      setLoading(true);
      try {
        const { data, error } = await supabase.functions.invoke('fno-ai-insight', {
          body: { mode: 'chain', symbol, expiry },
        });
        if (error) {
          const payload = await (error as { context?: Response }).context?.json().catch(() => null);
          throw new Error(payload?.error === 'INSUFFICIENT_CREDITS' ? 'Not enough credits.' : payload?.error ?? error.message);
        }
        if (data?.error) throw new Error(data.error);
        if (data?.status === 'unavailable') throw new Error(data.message);
        const result = data.result as InsightOutput;
        cache.set(key, { at: Date.now(), value: result });
        setValue(result);
        awardXP('AI_INSIGHT_USED').catch(() => {});
        return 'server';
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'AI Insight failed');
        return false;
      } finally {
        setLoading(false);
      }
    });
  };

  return (
    <>
      <button
        type="button"
        onClick={run}
        disabled={!canRun}
        aria-label="AI Insight"
        className={cn(
          'relative flex min-h-9 shrink-0 items-center gap-1 rounded-md px-2 text-[11px] font-semibold text-primary transition-colors hover:bg-primary/10 disabled:opacity-50',
        )}
      >
        {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
        <span className="hidden sm:inline">AI</span>
      </button>

      {value && (
        <div className="pointer-events-auto absolute inset-x-2 top-10 z-20 max-h-[65%] overflow-y-auto">
          <div className="glass-card space-y-2 rounded-2xl p-3 text-sm shadow-lg" role="region" aria-label="AI Insight">
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold text-primary">AI Insight</span>
                <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-semibold', BIAS_CLS[value.bias])}>{value.bias} BIAS</span>
              </div>
              <Button variant="ghost" size="icon" className="min-h-8 min-w-8 -mr-1 -mt-1" aria-label="Close insight" onClick={() => setValue(null)}>
                <X className="h-4 w-4" />
              </Button>
            </div>
            <p className="font-semibold">{value.headline}</p>
            <ul className="list-disc space-y-1 pl-4 text-xs text-muted-foreground">
              {value.observations.map((o, i) => <li key={i}>{o}</li>)}
            </ul>
            <p className="text-[10px] text-muted-foreground">{DISCLAIMER}</p>
          </div>
        </div>
      )}
      <LowCreditsPopup open={gate.showLowCreditsPopup} credits={gate.credits} needed={gate.creditCost} onWatchAd={gate.handleWatchAd} onClose={gate.dismissPopup} />
      <CreditConfirmPopup open={gate.showConfirmPopup} credits={gate.credits} cost={gate.creditCost} featureName="F&O AI Insight" onConfirm={gate.handleConfirm} onClose={gate.dismissConfirm} />
    </>
  );
}
