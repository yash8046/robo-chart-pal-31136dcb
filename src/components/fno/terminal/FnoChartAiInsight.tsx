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
import { Loader2, Sparkles, TrendingUp, TrendingDown, Minus, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { readSupabaseErrorPayload } from '@/lib/supabaseErrorPayload';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useRewardedAd } from '@/hooks/useRewardedAd';
import LowCreditsPopup from '@/components/LowCreditsPopup';
import CreditConfirmPopup from '@/components/CreditConfirmPopup';
import { useGamificationContext } from '@/contexts/GamificationContext';
import type { InsightOutput } from '../../../../supabase/functions/_shared/options/aiFacts';
import { gateAi } from '@/lib/aiGate';

const DISCLAIMER = 'AI Insight — observations only, not investment advice. Based on model prices, not exchange quotes.';
const TTL = 10 * 60_000;
const cache = new Map<string, { at: number; value: InsightOutput }>();

const BIAS_META = {
  BULLISH: { chip: 'bg-gain/15 text-gain border-gain/30', Icon: TrendingUp, ring: 'ring-gain/30' },
  BEARISH: { chip: 'bg-loss/15 text-loss border-loss/30', Icon: TrendingDown, ring: 'ring-loss/30' },
  NEUTRAL: { chip: 'bg-muted text-muted-foreground border-border/50', Icon: Minus, ring: 'ring-border/50' },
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
        if (!gateAi('AI Insight')) { setLoading(false); return; }
        const { data, error } = await supabase.functions.invoke('fno-ai-insight', {
          body: { mode: 'chain', symbol, expiry },
        });
        if (error) {
          const payload = await readSupabaseErrorPayload(error);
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

      {value && (() => {
        const meta = BIAS_META[value.bias];
        const bullPct = Math.round(value.score);
        const bearPct = 100 - bullPct;
        const { Icon } = meta;
        return (
          <div className="pointer-events-auto absolute inset-x-2 top-10 z-20 max-h-[75%] overflow-y-auto">
            <div
              className={cn('glass-card rounded-2xl p-3.5 text-sm shadow-xl ring-1', meta.ring)}
              role="region"
              aria-label="AI Insight"
            >
              {/* Header */}
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold text-primary">
                    <Sparkles className="h-3 w-3" /> AI Insight
                  </span>
                  <span className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold', meta.chip)}>
                    <Icon className="h-3 w-3" /> {value.bias}
                  </span>
                </div>
                <Button variant="ghost" size="icon" className="-mr-1 -mt-1 min-h-8 min-w-8" aria-label="Close insight" onClick={() => setValue(null)}>
                  <X className="h-4 w-4" />
                </Button>
              </div>

              {/* Bull vs Bear split bar with percentages */}
              <div className="mt-2.5">
                <div className="flex items-baseline justify-between text-[11px] font-semibold">
                  <span className="text-gain">{bullPct}% Bullish</span>
                  <span className="text-loss">{bearPct}% Bearish</span>
                </div>
                <div
                  className="mt-1 h-2 w-full overflow-hidden rounded-full bg-loss/20"
                  role="progressbar"
                  aria-label="Bullish percentage"
                  aria-valuenow={bullPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-gain to-gain/80 transition-[width] duration-500 ease-out"
                    style={{ width: `${bullPct}%` }}
                  />
                </div>
              </div>

              {/* Headline */}
              <p className="mt-3 text-[13px] font-semibold leading-snug text-foreground">{value.headline}</p>

              {/* Observations as pill rows */}
              <ul className="mt-2 space-y-1.5">
                {value.observations.map((o, i) => (
                  <li
                    key={i}
                    className="flex gap-2 rounded-lg border border-border/40 bg-muted/20 px-2.5 py-1.5 text-[11.5px] leading-relaxed text-foreground/90"
                  >
                    <span className="mt-[2px] h-1.5 w-1.5 shrink-0 rounded-full bg-primary/70" />
                    <span className="min-w-0">{o}</span>
                  </li>
                ))}
              </ul>

              <p className="mt-2.5 border-t border-border/40 pt-2 text-[10px] leading-relaxed text-muted-foreground/80">{DISCLAIMER}</p>
            </div>
          </div>
        );
      })()}
      <LowCreditsPopup open={gate.showLowCreditsPopup} credits={gate.credits} needed={gate.creditCost} onWatchAd={gate.handleWatchAd} onClose={gate.dismissPopup} />
      <CreditConfirmPopup open={gate.showConfirmPopup} credits={gate.credits} cost={gate.creditCost} featureName="F&O AI Insight" onConfirm={gate.handleConfirm} onClose={gate.dismissConfirm} />
    </>
  );
}
