import { useState, useRef, useCallback } from 'react';
import { Sparkles, RefreshCw, X, Info, ChevronDown, ChevronUp, Brain } from 'lucide-react';
import AiTierBadge from '@/components/AiTierBadge';
import { supabase } from '@/integrations/supabase/client';
import { useRewardedAd } from '@/hooks/useRewardedAd';
import LowCreditsPopup from '@/components/LowCreditsPopup';
import CreditConfirmPopup from '@/components/CreditConfirmPopup';
import { createPortal } from 'react-dom';
import AnalysisSkeleton from '@/components/AnalysisSkeleton';
import { toast } from 'sonner';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { useFeatureEnabled } from '@/lib/featureFlags';

interface Props {
  symbol: string;
  mode: 'stocks' | 'crypto';
  indicators?: { rsi?: number; macd?: number };
  /** Active chart timeframe, e.g. "5m", "1H", "1D" — sent to AI for time-scoped context */
  timeframe?: string;
  /** When true (drawing tool active), panel auto-minimizes */
  isDrawing?: boolean;
  compact?: boolean;
}

/** Parse markdown-style bold and color-code sentiment words. Preserves **bold**. */
function RichText({ text }: { text: string }) {
  const stripped = text.replace(/^[-*]\s+/, '').replace(/`([^`]+)`/g, '$1').trim();
  // Split into bold vs non-bold spans
  const boldParts = stripped.split(/(\*\*[^*]+\*\*)/g);
  const colorize = (s: string, key: string) => {
    const parts = s.split(/(bullish|bearish|support|resistance|uptrend|downtrend|breakout|breakdown|recovery|decline|strong|weak|long|short|stronger|weaker)/gi);
    return parts.map((part, i) => {
      const isBullish = /^(bullish|support|uptrend|breakout|recovery|strong|long|stronger)$/i.test(part);
      const isBearish = /^(bearish|resistance|downtrend|breakdown|decline|weak|short|weaker)$/i.test(part);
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

export default function ExplainChartButton({ symbol, mode, indicators, timeframe, isDrawing = false, compact = false }: Props) {
  const [open, setOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [loading, setLoading] = useState(false);
  const [explanation, setExplanation] = useState<string | null>(null);
  const [aiTier, setAiTier] = useState<'free' | 'standard' | 'advanced' | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const { gateWithAd, credits, showLowCreditsPopup, showConfirmPopup, handleConfirm, dismissConfirm, handleWatchAd, dismissPopup, creditCost } = useRewardedAd('Explain Chart', 1);
  const { trackFeatureUse } = useGamificationContext();
  const enabled = useFeatureEnabled('explain_chart_enabled') && !useFeatureEnabled('ai_global_kill');

  // Auto-minimize when drawing
  const effectiveMinimized = minimized || (isDrawing && open && !!explanation);

  const cardRef = useRef<HTMLDivElement>(null);
  const dragStartY = useRef<number | null>(null);
  const dragDelta = useRef(0);

  const handleExplain = async () => {
    if (!enabled) {
      toast.error('Explain Chart is temporarily disabled.');
      return false;
    }
    setLoading(true);
    setExplanation(null);
    setErrorMessage(null);
    setOpen(true);
    setMinimized(false);

    try {
      const istDate = new Date(Date.now() + 5.5 * 3600 * 1000)
        .toISOString().slice(0, 10);
      const { data, error } = await supabase.functions.invoke('explain-chart', {
        body: { symbol, mode, indicators, timeframe, dateContext: istDate },
      });
      if (error) throw error;
      if (data?.error) {
        const message = data.message || data.error || 'Unable to explain chart right now.';
        setErrorMessage(message);
        toast.error(message);
        return;
      }
      setExplanation(data.explanation);
      setAiTier(data.aiTier ?? null);
      trackFeatureUse('explain_chart_uses').catch(() => {});
    } catch (err: any) {
      console.error('Explain chart error:', err);
      const message = err?.message?.includes('402')
        ? 'AI credits are exhausted. Please add funds to continue using AI chart explanations.'
        : 'Failed to explain chart. Please try again.';
      setErrorMessage(message);
      toast.error(message);
      setExplanation(null);
    } finally {
      setLoading(false);
    }
  };

  const onTouchStart = useCallback((e: React.TouchEvent) => {
    dragStartY.current = e.touches[0].clientY;
    dragDelta.current = 0;
  }, []);

  const onTouchMove = useCallback((e: React.TouchEvent) => {
    if (dragStartY.current === null) return;
    const dy = e.touches[0].clientY - dragStartY.current;
    if (dy < 0) return;
    dragDelta.current = dy;
    if (cardRef.current) {
      cardRef.current.style.transform = `translateX(-50%) translateY(${dy}px)`;
      cardRef.current.style.opacity = String(Math.max(0.3, 1 - dy / 200));
    }
  }, []);

  const onTouchEnd = useCallback(() => {
    if (dragDelta.current > 80) {
      setOpen(false);
    } else if (cardRef.current) {
      cardRef.current.style.transform = 'translateX(-50%)';
      cardRef.current.style.opacity = '';
    }
    dragStartY.current = null;
    dragDelta.current = 0;
  }, []);

  // Parse sections from explanation
  const parseSections = (text: string) => {
    const blocks = text
      .replace(/\r\n/g, '\n')
      .split(/\n{2,}|(?=^#{1,3}\s)|(?=^\*\*[^*]+\*\*\s*:?)|(?=^[-*]\s+)/gm)
      .map(block => block.trim())
      .filter(Boolean);
    return blocks.map((block, i) => {
      const singleLine = block.replace(/\n+/g, ' ').trim();
      const isHeading = /^(#{1,3}\s+|\*\*[^*]+\*\*:?$)/.test(singleLine);
      const clean = singleLine.replace(/^#{1,3}\s+/, '').replace(/^\*\*(.*?)\*\*:?$/, '$1').trim();
      return { id: i, isHeading, text: isHeading ? clean : block };
    });
  };

  return (
    <>
      {/* Trigger Button */}
      <button
        onClick={() => enabled ? gateWithAd(handleExplain) : toast.error('Explain Chart is temporarily disabled.')}
        disabled={!enabled}
        className={`group relative flex items-center justify-center gap-1.5 h-9 rounded-xl overflow-hidden transition-all duration-300 active:scale-95 hover:scale-[1.03] ${compact ? 'px-2.5 min-w-[76px]' : 'px-3'}`}
        style={{
          background: 'linear-gradient(135deg, hsl(var(--primary) / 0.18) 0%, hsl(var(--primary) / 0.08) 100%)',
          border: '1px solid hsl(var(--primary) / 0.35)',
          backdropFilter: 'blur(14px) saturate(160%)',
          WebkitBackdropFilter: 'blur(14px) saturate(160%)',
          boxShadow: '0 4px 16px -2px hsl(var(--primary) / 0.35), inset 0 1px 0 0 hsl(var(--background) / 0.18)',
        }}
        title="AI explains this chart"
      >
        <span className="pointer-events-none absolute inset-0 -translate-x-full group-hover:translate-x-full transition-transform duration-[1100ms] ease-out"
          style={{ background: 'linear-gradient(110deg, transparent 30%, hsl(var(--background) / 0.18) 50%, transparent 70%)' }}
        />
        <Sparkles className="relative w-3.5 h-3.5 text-primary drop-shadow-[0_0_6px_hsl(var(--primary)/0.8)]" />
        <span className="relative text-[11px] font-bold tracking-tight text-foreground">
          Explain
        </span>
      </button>

      {/* Floating Explanation Panel */}
      {open && createPortal(
        <>
          {/* Soft backdrop — only when not minimized */}
          {!effectiveMinimized && (
            <div
              className="fixed inset-0"
              style={{
                zIndex: 2147483646,
                background: 'hsl(var(--background) / 0.18)',
                backdropFilter: 'blur(2px)',
                animation: 'explain-fade-in 200ms ease-out',
              }}
              onClick={() => setOpen(false)}
            />
          )}

          {/* Minimized pill */}
          {effectiveMinimized && (
            <button
              className="fixed flex items-center gap-1.5 px-3 py-2 rounded-full active:scale-95 transition-all"
              style={{
                zIndex: 2147483647,
                bottom: 80,
                left: '50%',
                transform: 'translateX(-50%)',
                background: 'hsl(var(--popover) / 0.9)',
                backdropFilter: 'blur(16px)',
                border: '1px solid hsl(var(--border) / 0.7)',
                boxShadow: '0 4px 20px -4px hsl(var(--primary) / 0.25)',
                animation: 'explain-fade-in 200ms ease-out',
              }}
              onClick={() => setMinimized(false)}
            >
              <Brain className="w-3.5 h-3.5 text-primary" />
              <span className="text-[11px] font-semibold text-foreground/80">View Analysis</span>
              <ChevronUp className="w-3 h-3 text-foreground/40" />
            </button>
          )}

          {/* Main card */}
          {!effectiveMinimized && (
            <div
              ref={cardRef}
              className="fixed w-[92vw] flex flex-col"
              style={{
                zIndex: 2147483647,
                maxWidth: 380,
                bottom: 80,
                left: '50%',
                transform: 'translateX(-50%)',
                maxHeight: '55dvh',
                background: 'hsl(var(--popover) / 0.92)',
                backdropFilter: 'blur(22px) saturate(140%)',
                WebkitBackdropFilter: 'blur(22px) saturate(140%)',
                border: '1px solid hsl(var(--border) / 0.7)',
                borderRadius: 18,
                boxShadow: '0 8px 40px -8px hsl(var(--primary) / 0.22), 0 0 0 1px hsl(var(--background) / 0.12) inset',
                animation: 'explain-slide-up 250ms cubic-bezier(0.16, 1, 0.3, 1)',
              }}
              onClick={e => e.stopPropagation()}
              onTouchStart={onTouchStart}
              onTouchMove={onTouchMove}
              onTouchEnd={onTouchEnd}
            >
              {/* Top glow */}
              <div className="pointer-events-none absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-primary/30 to-transparent rounded-t-[18px]" />

              {/* Drag handle */}
              <div className="flex justify-center pt-2 pb-0.5 flex-shrink-0">
                <div className="w-8 h-1 rounded-full bg-muted-foreground/20" />
              </div>

              {/* Header */}
              <div className="flex items-center gap-2.5 px-4 pb-2 flex-shrink-0">
                <div
                  className="w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0"
                  style={{
                    background: 'linear-gradient(135deg, hsl(var(--primary) / 0.25), hsl(var(--primary) / 0.05))',
                    border: '1px solid hsl(var(--primary) / 0.25)',
                    boxShadow: '0 0 16px -4px hsl(var(--primary) / 0.4)',
                  }}
                >
                  <Brain className="w-4 h-4 text-primary" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-[13px] font-semibold text-foreground tracking-tight truncate">
                      {symbol} Analysis
                    </h3>
                    <AiTierBadge tier={aiTier ?? 'free'} showFreeHint={!!explanation} />
                  </div>
                  <p className="text-[10px] text-foreground/40">AI-powered insights</p>
                </div>
                <button
                  onClick={() => setMinimized(true)}
                  className="w-7 h-7 rounded-lg flex items-center justify-center text-foreground/30 hover:text-foreground hover:bg-accent/60 active:scale-90 transition-all"
                  aria-label="Minimize"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => setOpen(false)}
                  className="w-7 h-7 rounded-lg flex items-center justify-center text-foreground/30 hover:text-foreground hover:bg-accent/60 active:scale-90 transition-all"
                  aria-label="Close"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Content */}
              <div className="flex-1 overflow-y-auto overscroll-contain px-4 pb-4 min-h-0 scrollbar-thin"
                style={{ WebkitOverflowScrolling: 'touch' as any }}
              >
                {loading && <AnalysisSkeleton />}

                {explanation && !loading && (
                  <div className="space-y-2">
                    {parseSections(explanation).map(section => {
                      if (section.isHeading) {
                        return (
                          <div key={section.id} className="pt-2 first:pt-0">
                            <h4 className="text-[11px] font-bold text-foreground/90 uppercase tracking-wider">
                              {section.text}
                            </h4>
                            <div className="mt-1 h-px w-8" style={{ background: 'linear-gradient(90deg, hsl(var(--primary) / 0.5), transparent)' }} />
                          </div>
                        );
                      }
                      const isBullet = /^[-*]\s+/.test(section.text.trimStart());
                      if (isBullet) {
                        return (
                          <div key={section.id} className="flex items-start gap-2 pl-0.5">
                            <span className="mt-[7px] w-1 h-1 rounded-full bg-primary/70 flex-shrink-0" />
                            <p className="text-[11.5px] text-foreground/80 leading-[1.55] flex-1" style={{ maxWidth: '42ch' }}>
                              <RichText text={section.text} />
                            </p>
                          </div>
                        );
                      }
                      return (
                        <p key={section.id} className="text-[11px] text-foreground/65 leading-[1.7]" style={{ maxWidth: '42ch' }}>
                          <RichText text={section.text} />
                        </p>
                      );
                    })}

                    {/* Disclaimer */}
                    <div className="flex items-start gap-1.5 pt-2.5 mt-1 border-t border-border/60">
                      <Info className="w-3 h-3 text-foreground/20 mt-0.5 flex-shrink-0" />
                      <p className="text-[8px] text-foreground/25 leading-relaxed">
                        AI-generated for educational purposes only. Not investment advice.
                      </p>
                    </div>
                  </div>
                )}

                {!explanation && !loading && (
                  <div className="flex flex-col items-center justify-center py-8 gap-2">
                    <span className="text-[11px] text-foreground/40 text-center max-w-[260px]">{errorMessage || 'Something went wrong'}</span>
                    <button onClick={handleExplain} className="text-[10px] text-primary hover:underline">
                      Try again
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          <style>{`
            @keyframes explain-fade-in { from { opacity: 0; } to { opacity: 1; } }
            @keyframes explain-slide-up {
              from { opacity: 0; transform: translateX(-50%) translateY(24px); }
              to { opacity: 1; transform: translateX(-50%) translateY(0); }
            }
            @keyframes loading-bar {
              0% { transform: translateX(-100%); }
              100% { transform: translateX(350%); }
            }
          `}</style>
        </>,
        document.body
      )}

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
