import { useState } from 'react';
import { Sparkles, X, RefreshCw, AlertCircle } from 'lucide-react';
import { createPortal } from 'react-dom';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { useRewardedAd } from '@/hooks/useRewardedAd';
import LowCreditsPopup from '@/components/LowCreditsPopup';
import CreditConfirmPopup from '@/components/CreditConfirmPopup';
import AiTierBadge from '@/components/AiTierBadge';
import type { StrategyDefinition, StrategyTrade } from '@/lib/strategyEngine';

interface Props {
  symbol: string;
  mode: 'stocks' | 'crypto';
  timeframe?: string;
  strategy: StrategyDefinition;
  trade: StrategyTrade;
}

// Session-level cache so the user can re-open the same trade explanation
// without spending another credit. Keyed by symbol + entry/exit time.
const explanationCache = new Map<string, { explanation: string; aiTier?: string | null }>();
const cacheKey = (symbol: string, t: StrategyTrade) =>
  `${symbol}:${t.entryTime}:${t.exitTime}:${t.exitPrice.toFixed(4)}`;

/** Lightweight markdown renderer matching ExplainChartButton's RichText style. */
function RichText({ text }: { text: string }) {
  const stripped = text.replace(/^[-*]\s+/, '').replace(/`([^`]+)`/g, '$1').trim();
  const boldParts = stripped.split(/(\*\*[^*]+\*\*)/g);
  const colorize = (s: string, key: string) => {
    const parts = s.split(/(bullish|bearish|support|resistance|uptrend|downtrend|breakout|breakdown|recovery|decline|strong|weak|long|short|winner|loser|stronger|weaker)/gi);
    return parts.map((part, i) => {
      const isBullish = /^(bullish|support|uptrend|breakout|recovery|strong|long|winner|stronger)$/i.test(part);
      const isBearish = /^(bearish|resistance|downtrend|breakdown|decline|weak|short|loser|weaker)$/i.test(part);
      if (isBullish || isBearish) return <span key={`${key}-${i}`} className={`font-semibold ${isBullish ? 'text-gain' : 'text-loss'}`}>{part}</span>;
      return <span key={`${key}-${i}`}>{part}</span>;
    });
  };
  return (
    <>
      {boldParts.map((seg, i) => {
        const m = seg.match(/^\*\*([^*]+)\*\*$/);
        if (m) return <span key={i} className="font-bold text-foreground">{colorize(m[1], `b${i}`)}</span>;
        return <span key={i}>{colorize(seg, `t${i}`)}</span>;
      })}
    </>
  );
}

function parseSections(text: string) {
  const blocks = text
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}|(?=^#{1,3}\s)|(?=^\*\*[^*]+\*\*\s*:?$)/gm)
    .map(b => b.trim())
    .filter(Boolean);
  return blocks.map((block, idx) => {
    const lines = block.split('\n').map(l => l.trim()).filter(Boolean);
    const first = lines[0] || '';
    const isHeading = /^(#{1,3}\s+|\*\*[^*]+\*\*:?$)/.test(first);
    const heading = isHeading ? first.replace(/^#{1,3}\s+/, '').replace(/^\*\*(.*?)\*\*:?$/, '$1').trim() : null;
    const bullets = (isHeading ? lines.slice(1) : lines).filter(l => l.startsWith('-') || l.startsWith('*'));
    const fallback = !isHeading && bullets.length === 0 ? lines.join(' ') : null;
    return { idx, heading, bullets, fallback };
  });
}

export default function ExplainTradeButton({ symbol, mode, timeframe, strategy, trade }: Props) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [explanation, setExplanation] = useState<string | null>(null);
  const [aiTier, setAiTier] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const { gateWithAd, credits, showLowCreditsPopup, showConfirmPopup, handleConfirm, dismissConfirm, handleWatchAd, dismissPopup, creditCost } =
    useRewardedAd('Explain Trade', 1);

  const fetchExplanation = async () => {
    setOpen(true);
    setErrorMessage(null);
    const key = cacheKey(symbol, trade);
    const cached = explanationCache.get(key);
    if (cached) {
      setExplanation(cached.explanation);
      setAiTier(cached.aiTier ?? null);
      return;
    }
    setLoading(true);
    setExplanation(null);
    try {
      const { data, error } = await supabase.functions.invoke('explain-trade', {
        body: {
          symbol, mode, timeframe,
          strategy: {
            name: strategy.name,
            description: strategy.description,
            indicators: strategy.indicators,
            entryConditions: strategy.entryConditions,
            exitConditions: strategy.exitConditions,
            stopLoss: strategy.stopLoss,
            takeProfit: strategy.takeProfit,
          },
          trade: {
            side: trade.side,
            entryPrice: trade.entryPrice,
            exitPrice: trade.exitPrice,
            entryTime: trade.entryTime,
            exitTime: trade.exitTime,
            pnl: trade.pnl,
            pnlPct: trade.pnlPct,
            duration: trade.duration,
            quantity: trade.quantity,
            exitReason: trade.exitReason,
          },
        },
      });
      if (error) throw error;
      if (data?.error) {
        const msg = data.message || data.error || 'Unable to explain this trade.';
        setErrorMessage(msg);
        toast.error(msg);
        return;
      }
      setExplanation(data.explanation);
      setAiTier(data.aiTier ?? null);
      explanationCache.set(key, { explanation: data.explanation, aiTier: data.aiTier });
    } catch (err: any) {
      const msg = err?.message?.includes('402')
        ? 'AI credits exhausted. Please add funds to continue.'
        : 'Failed to explain this trade. Please try again.';
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const sections = explanation ? parseSections(explanation) : [];
  const pnlPositive = trade.pnl >= 0;

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          // If we already have a cached explanation, skip the credit gate
          if (explanationCache.has(cacheKey(symbol, trade))) {
            fetchExplanation();
          } else {
            gateWithAd(fetchExplanation);
          }
        }}
        title="AI Insight — why did this trade fire?"
        className="inline-flex items-center justify-center w-7 h-7 rounded-md transition-all active:scale-90 hover:scale-105"
        style={{
          background: 'linear-gradient(135deg, hsl(var(--primary) / 0.18) 0%, hsl(var(--primary) / 0.06) 100%)',
          border: '1px solid hsl(var(--primary) / 0.32)',
          boxShadow: '0 2px 8px -2px hsl(var(--primary) / 0.32)',
        }}
      >
        <Sparkles className="w-3.5 h-3.5 text-primary drop-shadow-[0_0_6px_hsl(var(--primary)/0.7)]" />
      </button>

      {open && createPortal(
        <>
          <div
            className="fixed inset-0 z-[210] bg-background/70 backdrop-blur-md animate-in fade-in"
            onClick={() => setOpen(false)}
          />
          <div
            className="fixed left-1/2 -translate-x-1/2 z-[211] w-[min(92vw,420px)] glass-card rounded-2xl border border-primary/25 shadow-2xl animate-in slide-in-from-bottom-4 fade-in"
            style={{
              bottom: 'max(env(safe-area-inset-bottom), 16px)',
              maxHeight: 'min(82dvh, 640px)',
              display: 'flex',
              flexDirection: 'column',
            }}
            role="dialog"
            data-native-ad-blocker
            aria-label="AI Insight — trade explanation"
          >
            {/* Header */}
            <div className="flex items-center gap-2 px-4 pt-4 pb-3 border-b border-border/20 flex-shrink-0">
              <div className="w-8 h-8 rounded-lg bg-primary/15 flex items-center justify-center glow-primary">
                <Sparkles className="w-4 h-4 text-primary" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="text-xs font-bold text-foreground truncate">AI Insight</h3>
                  {aiTier && <AiTierBadge tier={aiTier as any} />}
                </div>
                <p className="text-[10px] text-muted-foreground/70 truncate">
                  {symbol} · {trade.side?.toUpperCase()} · {pnlPositive ? '+' : ''}{trade.pnlPct.toFixed(2)}%
                </p>
              </div>
              <button
                onClick={() => setOpen(false)}
                className="w-8 h-8 rounded-lg hover:bg-muted/40 flex items-center justify-center transition-colors"
                aria-label="Close"
              >
                <X className="w-4 h-4 text-muted-foreground" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-4 py-3 scrollbar-thin">
              {loading && (
                <div className="flex items-center gap-2.5 py-6">
                  <RefreshCw className="w-4 h-4 text-primary animate-spin" />
                  <span className="text-xs text-muted-foreground">Analyzing trade…</span>
                </div>
              )}

              {errorMessage && !loading && (
                <div className="flex items-start gap-2 p-3 rounded-xl bg-loss/10 border border-loss/20">
                  <AlertCircle className="w-4 h-4 text-loss flex-shrink-0 mt-0.5" />
                  <p className="text-xs text-loss">{errorMessage}</p>
                </div>
              )}

              {!loading && !errorMessage && sections.length > 0 && (
                <div className="space-y-3">
                  {sections.map((s) => (
                    <div key={s.idx}>
                      {s.heading && (
                        <h4 className="text-[11px] font-bold text-primary uppercase tracking-wide mb-1.5">
                          {s.heading}
                        </h4>
                      )}
                      {s.fallback && (
                        <p className="text-[12px] leading-relaxed text-foreground/90">
                          <RichText text={s.fallback} />
                        </p>
                      )}
                      {s.bullets.length > 0 && (
                        <ul className="space-y-1.5">
                          {s.bullets.map((b, bi) => (
                            <li key={bi} className="text-[12px] leading-relaxed text-foreground/90 pl-3 relative">
                              <span className="absolute left-0 top-1.5 w-1 h-1 rounded-full bg-primary/60" />
                              <RichText text={b} />
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Footer disclaimer (compliance) */}
            <div className="px-4 py-2.5 border-t border-border/20 flex-shrink-0">
              <p className="text-[9px] text-muted-foreground/60 leading-snug">
                Educational explanation of a historical backtest trade. Not investment advice.
              </p>
            </div>
          </div>
        </>,
        document.body,
      )}

      {/* Credit popups — rendered unconditionally so the confirm gate can appear
          BEFORE the explanation modal opens. */}
      <LowCreditsPopup open={showLowCreditsPopup} onClose={dismissPopup} onWatchAd={handleWatchAd} credits={credits} needed={creditCost} />
      <CreditConfirmPopup open={showConfirmPopup} onClose={dismissConfirm} onConfirm={handleConfirm} credits={credits} cost={creditCost} featureName="Explain Trade" />
    </>
  );
}
