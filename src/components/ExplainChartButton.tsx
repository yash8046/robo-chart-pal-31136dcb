import { useState } from 'react';
import { MessageCircle, RefreshCw, X, BookOpen, Info, Sparkles } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useRewardedAd } from '@/hooks/useRewardedAd';
import LowCreditsPopup from '@/components/LowCreditsPopup';
import CreditConfirmPopup from '@/components/CreditConfirmPopup';
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerDescription,
} from '@/components/ui/drawer';
import { toast } from 'sonner';

interface Props {
  symbol: string;
  mode: 'stocks' | 'crypto';
  indicators?: { rsi?: number; macd?: number };
}

export default function ExplainChartButton({ symbol, mode, indicators }: Props) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [explanation, setExplanation] = useState<string | null>(null);
  const { gateWithAd, credits, showLowCreditsPopup, showConfirmPopup, handleConfirm, dismissConfirm, handleWatchAd, dismissPopup, creditCost } = useRewardedAd('Explain Chart', 1);

  const handleExplain = async () => {
    setLoading(true);
    setExplanation(null);
    setOpen(true);

    try {
      const { data, error } = await supabase.functions.invoke('explain-chart', {
        body: { symbol, mode, indicators },
      });

      if (error) throw error;
      if (data?.error) throw new Error(data.error);

      setExplanation(data.explanation);
    } catch (err: any) {
      console.error('Explain chart error:', err);
      toast.error('Failed to explain chart. Please try again.');
      setExplanation(null);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <button
        onClick={() => gateWithAd(handleExplain)}
        className="group relative flex items-center gap-1.5 px-3 h-9 rounded-xl overflow-hidden transition-all duration-300 active:scale-95 hover:scale-[1.03]"
        style={{
          background:
            'linear-gradient(135deg, hsl(var(--primary) / 0.18) 0%, hsl(var(--primary) / 0.08) 50%, hsl(199 89% 60% / 0.14) 100%)',
          border: '1px solid hsl(var(--primary) / 0.35)',
          backdropFilter: 'blur(14px) saturate(160%)',
          WebkitBackdropFilter: 'blur(14px) saturate(160%)',
          boxShadow:
            '0 4px 16px -2px hsl(var(--primary) / 0.35), inset 0 1px 0 0 hsl(0 0% 100% / 0.12), inset 0 -1px 0 0 hsl(var(--primary) / 0.18)',
          fontFamily: '"Inter", -apple-system, system-ui, sans-serif',
        }}
        title="AI explains this chart in plain English"
      >
        {/* Animated shimmer sweep */}
        <span
          className="pointer-events-none absolute inset-0 -translate-x-full group-hover:translate-x-full transition-transform duration-[1100ms] ease-out"
          style={{
            background:
              'linear-gradient(110deg, transparent 30%, hsl(0 0% 100% / 0.18) 50%, transparent 70%)',
          }}
        />
        {/* Soft glow blob */}
        <span
          className="pointer-events-none absolute -top-3 -left-3 w-10 h-10 rounded-full blur-xl opacity-60"
          style={{ background: 'hsl(var(--primary) / 0.5)' }}
        />
        <Sparkles className="relative w-3.5 h-3.5 text-primary drop-shadow-[0_0_6px_hsl(var(--primary)/0.8)]" />
        <span className="relative text-[11px] font-bold tracking-tight bg-gradient-to-r from-primary via-foreground to-primary bg-clip-text text-transparent">
          Explain
        </span>
      </button>

      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerContent className="max-h-[85dvh]">
          <DrawerHeader className="text-left pb-2">
            <DrawerTitle className="text-sm flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-primary" />
              Chart Explanation — {symbol}
            </DrawerTitle>
            <DrawerDescription className="text-[10px]">
              AI-powered plain-English analysis
            </DrawerDescription>
          </DrawerHeader>

          <div className="px-4 pb-6 overflow-y-auto">
            {loading && (
              <div className="flex flex-col items-center justify-center py-10 gap-3">
                <RefreshCw className="w-6 h-6 text-primary animate-spin" />
                <span className="text-xs text-muted-foreground">Analyzing chart patterns...</span>
                <span className="text-[10px] text-muted-foreground/60">This may take a few seconds</span>
              </div>
            )}

            {explanation && !loading && (
              <div className="space-y-3">
                {explanation.split('\n\n').map((paragraph, i) => {
                  // Check if it's a heading-like line
                  if (paragraph.startsWith('**') || paragraph.startsWith('##')) {
                    const clean = paragraph.replace(/[*#]/g, '').trim();
                    return (
                      <div key={i} className="pt-1">
                        <h3 className="text-[11px] font-bold text-foreground">{clean}</h3>
                      </div>
                    );
                  }
                  return (
                    <p key={i} className="text-[11px] text-foreground/80 leading-relaxed">
                      {paragraph}
                    </p>
                  );
                })}

                <div className="flex items-start gap-1.5 pt-3 border-t border-border">
                  <Info className="w-3 h-3 text-muted-foreground/40 mt-0.5 flex-shrink-0" />
                  <p className="text-[8px] text-muted-foreground/50 leading-relaxed">
                    This is an AI-generated explanation for educational purposes only. It does not constitute investment advice.
                  </p>
                </div>
              </div>
            )}

            {!explanation && !loading && (
              <div className="flex flex-col items-center justify-center py-10 gap-2">
                <span className="text-xs text-muted-foreground">Something went wrong</span>
                <button
                  onClick={handleExplain}
                  className="text-[10px] text-primary underline"
                >
                  Try again
                </button>
              </div>
            )}
          </div>
        </DrawerContent>
      </Drawer>
      <CreditConfirmPopup
        open={showConfirmPopup}
        onClose={dismissConfirm}
        onConfirm={handleConfirm}
        credits={credits}
        cost={creditCost}
        featureName="Chart Explanation"
      />
      <LowCreditsPopup
        open={showLowCreditsPopup}
        onClose={dismissPopup}
        onWatchAd={handleWatchAd}
        credits={credits}
        needed={creditCost}
      />
    </>
  );
}
