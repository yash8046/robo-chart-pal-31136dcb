import { useActiveCurrency } from '@/hooks/useActiveCurrency';
import { useShallow } from 'zustand/react/shallow';
import { readKeyFactors, formatKeyFactor } from '@/lib/analysis/keyFactors';
import type { AnalysisOutput } from '@/lib/analysis/types';
import { useState, useEffect, useRef, useMemo } from 'react';

import { Brain, TrendingUp, TrendingDown, Minus, RefreshCw, Target, AlertTriangle, Sparkles, Shield, Newspaper, Users, BarChart3, AlertOctagon, Clock, Activity, Info, ChevronDown, ChevronUp, Zap } from 'lucide-react';
import AiTierBadge from '@/components/AiTierBadge';
import InfoButton from '@/components/InfoButton';
import LowCreditsPopup from '@/components/LowCreditsPopup';
import CreditConfirmPopup from '@/components/CreditConfirmPopup';
import AnalysisSkeleton from '@/components/AnalysisSkeleton';
import { useTradingStore } from '@/stores/tradingStore';
import { useStockAIAnalysis } from '@/hooks/useStockAIAnalysis';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { useRewardedAd } from '@/hooks/useRewardedAd';
import { timeAgo } from '@/lib/cacheUtils';
import type { SentimentData } from '@/hooks/useAIAnalysis';
import ConfidenceGauge from '@/components/ConfidenceGauge';
import MultiTimeframeAnalysis from '@/components/MultiTimeframeAnalysis';
import { useFeatureEnabled } from '@/lib/featureFlags';
import { type TechnicalSummaryResult, type SignalType } from '@/lib/technicalSummaryEngine';
import { useTechnicalSummary } from '@/hooks/useTechnicalSummary';
import FactorBreakdown from '@/components/analysis/FactorBreakdown';
import AnalysisFreshness, { AnalysisInProgressBadge } from '@/components/analysis/AnalysisFreshness';
import { displayStockSymbol } from '@/lib/displaySymbols';
import { formatCompactINR as formatCompact, formatINR, formatMoneyINR, getUsdToInrRate, subscribeToRate, getCachedUsdToInrRate } from '@/lib/exchangeRate';
import { isIndianYahooSymbol } from '@/lib/tradePriceSafety';

const COMPLIANCE_DISCLAIMER = "This analysis is generated for informational and educational purposes only. It does not constitute financial, investment, or trading advice. No price predictions or recommendations are being made. Users should conduct their own research or consult a registered financial advisor.";

const signalConfig = {
  strong_buy: { icon: TrendingUp, color: 'text-gain', glow: 'hsl(142 71% 45%)', label: 'STRONG BULLISH INDICATORS' },
  buy: { icon: TrendingUp, color: 'text-gain', glow: 'hsl(142 71% 45%)', label: 'BULLISH INDICATORS' },
  sell: { icon: TrendingDown, color: 'text-loss', glow: 'hsl(0 72% 51%)', label: 'BEARISH INDICATORS' },
  strong_sell: { icon: TrendingDown, color: 'text-loss', glow: 'hsl(0 72% 51%)', label: 'STRONG BEARISH INDICATORS' },
  hold: { icon: Minus, color: 'text-warning', glow: 'hsl(38 92% 50%)', label: 'MIXED INDICATORS' },
  strong_bullish_indicators: { icon: TrendingUp, color: 'text-gain', glow: 'hsl(142 71% 45%)', label: 'STRONG BULLISH INDICATORS' },
  bullish_indicators: { icon: TrendingUp, color: 'text-gain', glow: 'hsl(142 71% 45%)', label: 'BULLISH INDICATORS' },
  bearish_indicators: { icon: TrendingDown, color: 'text-loss', glow: 'hsl(0 72% 51%)', label: 'BEARISH INDICATORS' },
  strong_bearish_indicators: { icon: TrendingDown, color: 'text-loss', glow: 'hsl(0 72% 51%)', label: 'STRONG BEARISH INDICATORS' },
  mixed_indicators: { icon: Minus, color: 'text-warning', glow: 'hsl(38 92% 50%)', label: 'MIXED INDICATORS' },
};

const riskColors = { low: 'text-gain', medium: 'text-warning', high: 'text-loss' };

const signalDot: Record<SignalType, string> = { Bullish: 'bg-gain', Bearish: 'bg-loss', Neutral: 'bg-warning' };
const signalText: Record<SignalType, string> = { Bullish: 'text-gain', Bearish: 'text-loss', Neutral: 'text-warning' };

const summaryConfig: Record<TechnicalSummaryResult['summary'], { color: string; icon: typeof TrendingUp; glow: string }> = {
  'Strongly Bullish': { color: 'text-gain', icon: TrendingUp, glow: 'hsl(142 71% 45%)' },
  'Bullish': { color: 'text-gain', icon: TrendingUp, glow: 'hsl(142 71% 45%)' },
  'Neutral': { color: 'text-warning', icon: Minus, glow: 'hsl(38 92% 50%)' },
  'Bearish': { color: 'text-loss', icon: TrendingDown, glow: 'hsl(0 72% 51%)' },
  'Strongly Bearish': { color: 'text-loss', icon: TrendingDown, glow: 'hsl(0 72% 51%)' },
};

/* ─── Reusable Glass Card ─── */
function GlassCard({ children, className = '', glow }: { children: React.ReactNode; className?: string; glow?: string }) {
  return (
    <div
      className={`relative rounded-2xl overflow-hidden ${className}`}
      style={{
        background: 'linear-gradient(135deg, hsl(0 0% 100% / 0.045) 0%, hsl(0 0% 100% / 0.02) 100%)',
        backdropFilter: 'blur(20px) saturate(160%)',
        WebkitBackdropFilter: 'blur(20px) saturate(160%)',
        border: '1px solid hsl(0 0% 100% / 0.07)',
        boxShadow: glow
          ? `0 8px 32px -12px ${glow}33, inset 0 1px 0 0 hsl(0 0% 100% / 0.06)`
          : '0 4px 20px -8px hsl(222 47% 2% / 0.6), inset 0 1px 0 0 hsl(0 0% 100% / 0.05)',
      }}
    >
      {children}
    </div>
  );
}

function sentimentLabel(score: number): string {
  if (score >= 0.4) return 'Positive';
  if (score >= 0.1) return 'Slightly Positive';
  if (score >= -0.1) return 'Neutral';
  if (score >= -0.4) return 'Slightly Negative';
  return 'Negative';
}

function convertDollarTextToInr(text: string, rate: number) {
  if (!text || rate <= 1) return text;
  return text.replace(/\$(\d[\d,]*(?:\.\d+)?)/g, (_, rawAmount: string) => {
    const amount = Number(rawAmount.replace(/,/g, ''));
    if (!Number.isFinite(amount)) return `$${rawAmount}`;
    return formatMoneyINR((amount * rate), { decimals: 2 });
  });
}

function SentimentBar({ score, label }: { score: number; label: string }) {
  const color = score >= 0.1 ? 'text-gain' : score <= -0.1 ? 'text-loss' : 'text-warning';
  const grad = score >= 0.1
    ? 'linear-gradient(90deg, hsl(142 71% 35%), hsl(142 71% 55%))'
    : score <= -0.1
    ? 'linear-gradient(90deg, hsl(0 72% 41%), hsl(0 72% 60%))'
    : 'linear-gradient(90deg, hsl(38 92% 40%), hsl(38 92% 60%))';
  const glow = score >= 0.1 ? 'hsl(142 71% 45%)' : score <= -0.1 ? 'hsl(0 72% 51%)' : 'hsl(38 92% 50%)';
  const width = Math.round(((score + 1) / 2) * 100);
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-[10px]">
        <span className="text-muted-foreground/80">{label}</span>
        <span className={`font-semibold ${color}`}>{sentimentLabel(score)}</span>
      </div>
      <div className="h-1.5 bg-foreground/[0.04] rounded-full overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-700 ease-out"
          style={{ width: `${width}%`, background: grad, boxShadow: `0 0 8px ${glow}88` }}
        />
      </div>
    </div>
  );
}

function SentimentPanel({ sentiment }: { sentiment: Partial<SentimentData> }) {
  const news = sentiment?.news || { score: 0, label: 'Neutral', topHeadlines: [] };
  const social = sentiment?.social || { score: 0, label: 'Neutral', buzz: 'low' };
  const technical = sentiment?.technical || { score: 0, label: 'Neutral' };
  const finalScore = typeof sentiment?.finalScore === 'number' ? sentiment.finalScore : 0;
  return (
    <GlassCard className="p-4 space-y-3">
      <div className="flex items-center gap-2">
        <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center">
          <Newspaper className="w-3.5 h-3.5 text-primary" />
        </div>
        <span className="text-[12px] font-bold text-foreground tracking-tight">Sentiment Analysis</span>
      </div>

      <div className="space-y-2.5">
        <div className="flex items-center gap-2">
          <Newspaper className="w-3 h-3 text-muted-foreground/60" />
          <div className="flex-1"><SentimentBar score={news.score} label={`News — ${news.label}`} /></div>
        </div>
        <div className="flex items-center gap-2">
          <Users className="w-3 h-3 text-muted-foreground/60" />
          <div className="flex-1"><SentimentBar score={social.score} label={`Social — ${social.label} (${social.buzz} buzz)`} /></div>
        </div>
        <div className="flex items-center gap-2">
          <BarChart3 className="w-3 h-3 text-muted-foreground/60" />
          <div className="flex-1"><SentimentBar score={technical.score} label={`Technical — ${technical.label}`} /></div>
        </div>
      </div>

      <div className="pt-2.5 border-t border-foreground/[0.06]">
        <div className="flex justify-between items-center">
          <span className="text-[10px] text-muted-foreground/70 font-medium uppercase tracking-wider">Overall</span>
          <span className={`text-[12px] font-bold ${finalScore >= 0.1 ? 'text-gain' : finalScore <= -0.1 ? 'text-loss' : 'text-warning'}`}>
            {sentimentLabel(finalScore)}
          </span>
        </div>
      </div>

      {sentiment.manipulation_warning && (
        <div className="flex items-start gap-2 p-2 rounded-xl bg-loss/10 border border-loss/20">
          <AlertOctagon className="w-3 h-3 text-loss flex-shrink-0 mt-0.5" />
          <span className="text-[9px] text-loss">{sentiment.manipulation_warning}</span>
        </div>
      )}

      {news.topHeadlines?.length > 0 && (
        <div className="space-y-1.5 pt-1">
          <span className="text-[9px] text-muted-foreground/70 font-semibold uppercase tracking-wider">Recent Headlines</span>
          {news.topHeadlines.slice(0, 3).map((h, i) => (
            <div key={i} className="text-[10px] text-foreground/75 pl-2.5 border-l-2 border-primary/40 leading-relaxed">
              {h}
            </div>
          ))}
        </div>
      )}
    </GlassCard>
  );
}

function SupportResistancePanel({ result, conversionRate = 1 }: { result: any; conversionRate?: number }) {
  const support = (result.stopLoss || result.riskMetrics?.suggestedStopLoss || 0) * conversionRate;
  const resistance = (result.targetPrice || result.riskMetrics?.suggestedTakeProfit || 0) * conversionRate;

  if (!support && !resistance) return null;

  return (
    <GlassCard className="p-4 space-y-3">
      <div className="flex items-center gap-2">
        <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center">
          <Target className="w-3.5 h-3.5 text-primary" />
        </div>
        <span className="text-[12px] font-bold text-foreground tracking-tight">Key Levels</span>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {support > 0 && (
          <div
            className="p-3 rounded-xl border space-y-1"
            style={{
              background: 'linear-gradient(135deg, hsl(0 72% 51% / 0.08) 0%, hsl(0 72% 51% / 0.02) 100%)',
              borderColor: 'hsl(0 72% 51% / 0.18)',
            }}
          >
            <div className="flex items-center gap-1">
              <TrendingDown className="w-3 h-3 text-loss" />
              <span className="text-[9px] text-muted-foreground font-semibold uppercase tracking-wider">Support</span>
            </div>
            <div className="font-mono text-[14px] font-bold text-loss">
              {formatMoneyINR(support, { decimals: 2 })}
            </div>
          </div>
        )}
        {resistance > 0 && (
          <div
            className="p-3 rounded-xl border space-y-1"
            style={{
              background: 'linear-gradient(135deg, hsl(142 71% 45% / 0.08) 0%, hsl(142 71% 45% / 0.02) 100%)',
              borderColor: 'hsl(142 71% 45% / 0.18)',
            }}
          >
            <div className="flex items-center gap-1">
              <TrendingUp className="w-3 h-3 text-gain" />
              <span className="text-[9px] text-muted-foreground font-semibold uppercase tracking-wider">Resistance</span>
            </div>
            <div className="font-mono text-[14px] font-bold text-gain">
              {formatMoneyINR(resistance, { decimals: 2 })}
            </div>
          </div>
        )}
      </div>

      <p className="text-[9px] text-muted-foreground/60 leading-relaxed">
        Levels derived from EMA convergence, recent swing highs/lows, and Bollinger boundaries — observational reference only.
      </p>

      {result.priceRange && (
        <div className="pt-2 border-t border-foreground/[0.06] flex justify-between items-center">
          <span className="text-[10px] text-muted-foreground/70">Volatility Range</span>
          <span className="font-mono text-[10px] text-foreground/80">
            {formatMoneyINR(result.priceRange.low * conversionRate, { decimals: 2 })} – {formatMoneyINR(result.priceRange.high * conversionRate, { decimals: 2 })}
          </span>
        </div>
      )}
    </GlassCard>
  );
}


function FactorsList({ positive, negative, deterministic }: { positive: string[]; negative: string[]; deterministic?: AnalysisOutput | null }) {
  // Exactly two Key Factors: one market/macro, one technical. Older stored
  // analyses have no keyFactors block — readKeyFactors derives a safe pair.
  const pair = readKeyFactors(deterministic as any);
  const market = formatKeyFactor(pair.market);
  const technical = formatKeyFactor(pair.technical);
  const rows = [
    market ? { text: market, bucket: pair.market?.bucket ?? 'neutral' } : null,
    technical ? { text: technical, bucket: pair.technical?.bucket ?? 'neutral' } : null,
  ].filter(Boolean) as Array<{ text: string; bucket: string }>;

  if (!rows.length && !positive?.length && !negative?.length) return null;

  const tone = (b: string) => b === 'bullish' ? 'text-gain' : b === 'bearish' ? 'text-loss' : 'text-muted-foreground';
  const mark = (b: string) => b === 'bullish' ? '+' : b === 'bearish' ? '\u2212' : '\u00b7';

  return (
    <GlassCard className="p-4 space-y-3">
      <div className="flex items-center gap-2">
        <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center">
          <Activity className="w-3.5 h-3.5 text-primary" />
        </div>
        <span className="text-[12px] font-bold text-foreground tracking-tight">Key Factors</span>
      </div>
      {rows.length > 0 ? (
        <div className="space-y-2">
          {rows.map((r, i) => (
            <div key={i} className="flex items-start gap-2 text-[10px] text-foreground/80 pl-1">
              <span className={`${tone(r.bucket)} mt-0.5 font-bold`}>{mark(r.bucket)}</span>
              <span className="leading-relaxed">{r.text}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-2.5">
          {positive?.slice(0, 1).map((f, i) => (
            <div key={`p-${i}`} className="flex items-start gap-2 text-[10px] text-foreground/80 pl-1">
              <span className="text-gain mt-0.5 font-bold">+</span><span className="leading-relaxed">{f}</span>
            </div>
          ))}
          {negative?.slice(0, 1).map((f, i) => (
            <div key={`n-${i}`} className="flex items-start gap-2 text-[10px] text-foreground/80 pl-1">
              <span className="text-loss mt-0.5 font-bold">\u2212</span><span className="leading-relaxed">{f}</span>
            </div>
          ))}
        </div>
      )}
    </GlassCard>
  );
}

function TechnicalSummarySection({ symbol, timeframe, marketRegion }: { symbol: string; timeframe: string; marketRegion: 'IN' | 'US' }) {
  const { result, loading, analyze } = useTechnicalSummary(symbol, timeframe, marketRegion);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => { analyze(); }, [symbol, timeframe, marketRegion]);

  if (loading && !result) return (
    <GlassCard className="p-3 flex items-center gap-2">
      <RefreshCw className="w-3.5 h-3.5 text-primary animate-spin" />
      <span className="text-[10px] text-muted-foreground">Computing indicators…</span>
    </GlassCard>
  );
  if (!result) return null;

  const cfg = summaryConfig[result.summary];
  const Icon = cfg.icon;
  const total = result.counts.bullish + result.counts.bearish + result.counts.neutral;

  return (
    <GlassCard className="p-4 space-y-3" glow={cfg.glow}>
      <div className="flex items-center gap-2">
        <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center">
          <BarChart3 className="w-3.5 h-3.5 text-primary" />
        </div>
        <span className="text-[12px] font-bold text-foreground tracking-tight">Technical Summary</span>
      </div>

      {/* Summary badge */}
      <div
        className="p-3 rounded-xl flex items-center justify-between"
        style={{
          background: `linear-gradient(135deg, ${cfg.glow}1f 0%, ${cfg.glow}08 100%)`,
          border: `1px solid ${cfg.glow}33`,
        }}
      >
        <div className="flex items-center gap-2">
          <Icon className={`w-4 h-4 ${cfg.color}`} />
          <span className={`text-xs font-bold ${cfg.color}`}>{result.summary}</span>
        </div>
        <div className="flex items-center gap-2 text-[9px] font-mono">
          <span className="text-gain font-semibold">{result.counts.bullish}B</span>
          <span className="text-loss font-semibold">{result.counts.bearish}S</span>
          <span className="text-warning font-semibold">{result.counts.neutral}N</span>
        </div>
      </div>

      {/* Distribution bar with gradients */}
      <div className="flex h-2 rounded-full overflow-hidden bg-foreground/[0.04] gap-[1px]">
        {result.counts.bullish > 0 && (
          <div
            className="transition-all duration-700"
            style={{
              width: `${(result.counts.bullish / total) * 100}%`,
              background: 'linear-gradient(90deg, hsl(142 71% 35%), hsl(142 71% 55%))',
              boxShadow: '0 0 8px hsl(142 71% 45% / 0.6)',
            }}
          />
        )}
        {result.counts.neutral > 0 && (
          <div
            className="transition-all duration-700"
            style={{
              width: `${(result.counts.neutral / total) * 100}%`,
              background: 'linear-gradient(90deg, hsl(38 92% 40%), hsl(38 92% 60%))',
            }}
          />
        )}
        {result.counts.bearish > 0 && (
          <div
            className="transition-all duration-700"
            style={{
              width: `${(result.counts.bearish / total) * 100}%`,
              background: 'linear-gradient(90deg, hsl(0 72% 41%), hsl(0 72% 60%))',
              boxShadow: '0 0 8px hsl(0 72% 51% / 0.6)',
            }}
          />
        )}
      </div>

      {/* Expand */}
      <button
        onClick={() => setExpanded(!expanded)}
        className="flex items-center justify-between w-full px-3 py-2 rounded-xl bg-foreground/[0.03] hover:bg-foreground/[0.06] transition-all text-[10px] text-muted-foreground active:scale-[0.98]"
      >
        <span className="font-semibold">Indicator Breakdown · {total}</span>
        {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
      </button>

      {expanded && (
        <div className="space-y-1 animate-in fade-in slide-in-from-top-2 duration-300">
          {result.indicators.map((ind, i) => (
            <div key={i} className="flex items-start gap-2 px-2.5 py-2 rounded-xl bg-foreground/[0.025]">
              <div className={`w-1.5 h-1.5 rounded-full mt-1 flex-shrink-0 ${signalDot[ind.signal]}`} style={{ boxShadow: `0 0 6px currentColor` }} />
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    <span className="text-[10px] font-bold text-foreground">{ind.name}</span>
                    <InfoButton term={ind.name} size={10} showLearningHint={false} />
                  </div>
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    {ind.value !== undefined && <span className="text-[10px] font-mono text-muted-foreground/80">{ind.value}</span>}
                    <span className={`text-[10px] font-bold ${signalText[ind.signal]}`}>{ind.signal}</span>
                  </div>
                </div>
                <p className="text-[9px] text-muted-foreground/70 leading-relaxed mt-0.5">{ind.reason}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </GlassCard>
  );
}

function UpdatedAgo({ timestamp }: { timestamp: number }) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setTick(t => t + 1), 30_000);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="space-y-1.5 pt-3">
      <div className="flex items-center gap-1.5">
        <Zap className="w-3 h-3 text-muted-foreground/40" />
        <span className="text-[9px] text-muted-foreground/60 font-mono">
          Updated {timeAgo(timestamp)} · Informational only
        </span>
      </div>
      <p className="text-[8px] text-muted-foreground/40 leading-relaxed">
        {COMPLIANCE_DISCLAIMER}
      </p>
    </div>
  );
}

export default function AISignals({ symbol: symbolProp, yahooSymbol, timeframe, guidedTour = false }: { symbol?: string; yahooSymbol?: string; timeframe?: string; guidedTour?: boolean } = {}) {
  const { selectedSymbol, selectedTimeframe, marketRegion } = useTradingStore(useShallow((s) => ({ selectedSymbol: s.selectedSymbol, selectedTimeframe: s.selectedTimeframe, marketRegion: s.marketRegion })));
  useActiveCurrency(); // re-render when display currency toggles
  const analysisSymbol = symbolProp || selectedSymbol;
  const analysisTimeframe = timeframe || selectedTimeframe;
  const effectiveRegion: 'IN' | 'US' = yahooSymbol ? (isIndianYahooSymbol(yahooSymbol) ? 'IN' : 'US') : marketRegion;
  const displaySymbol = displayStockSymbol(analysisSymbol);
  const { result, loading, error, refresh, isStale, meta, jobStatus } = useStockAIAnalysis(analysisSymbol, analysisTimeframe, effectiveRegion, yahooSymbol);
  const showModelConfidence = useFeatureEnabled('model_confidence_gauge');
  const showMultiTimeframe = useFeatureEnabled('multi_timeframe_analysis');


  // For US stocks, AI returns levels in USD but app displays in INR
  // L2 FIX: seed from cached FX (not a stale 85.5) so first-paint USD→INR
  // conversion on AI levels matches the rest of the app.
  const [usdToInr, setUsdToInr] = useState(() => effectiveRegion === 'US' ? getCachedUsdToInrRate() : 1);
  useEffect(() => {
    if (effectiveRegion === 'US') {
      getUsdToInrRate().then(rate => setUsdToInr(rate)).catch(() => setUsdToInr(getCachedUsdToInrRate()));
      const unsub = subscribeToRate((rate) => setUsdToInr(rate));
      return unsub;
    } else {
      setUsdToInr(1);
    }
  }, [effectiveRegion]);
  const { gateWithAd, credits, showLowCreditsPopup, showConfirmPopup, handleConfirm, dismissConfirm, handleWatchAd, dismissPopup, creditCost } = useRewardedAd('AI Insight');
  const { awardXP, unlockAchievement } = useGamificationContext();
  const lastTrackedTsRef = useRef<number | null>(null);

  useEffect(() => {
    if (guidedTour || !result || loading) return;
    // Dedupe by result timestamp so cached re-renders / remounts don't double-count
    const ts = (result as any)?.timestamp ?? null;
    if (ts !== null && lastTrackedTsRef.current === ts) return;
    lastTrackedTsRef.current = ts;

    awardXP('AI_INSIGHT_USED');
  }, [guidedTour, result, loading, awardXP, unlockAchievement]);

  const tourResult = guidedTour ? null : result;
  const tourLoading = guidedTour ? false : loading;
  const tourError = guidedTour ? null : error;
  const detailedKey = tourResult?.detailedSignal || tourResult?.signal || 'hold';
  const cfg = signalConfig[detailedKey as keyof typeof signalConfig] || signalConfig[tourResult?.signal as keyof typeof signalConfig] || signalConfig.hold;
  const Icon = cfg.icon;
  const displayReasoning = tourResult ? convertDollarTextToInr(tourResult.reasoning, usdToInr) : '';
  const displayPositiveFactors = tourResult?.positiveFactors?.map(f => convertDollarTextToInr(f, usdToInr)) || [];
  const displayNegativeFactors = tourResult?.negativeFactors?.map(f => convertDollarTextToInr(f, usdToInr)) || [];

  return (
    <div className="flex flex-col gap-3">
      {/* Section header */}
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-2">
          <div
            className="w-8 h-8 rounded-xl flex items-center justify-center relative overflow-hidden"
            style={{
              background: 'linear-gradient(135deg, hsl(var(--primary) / 0.25) 0%, hsl(199 89% 60% / 0.18) 100%)',
              border: '1px solid hsl(var(--primary) / 0.3)',
              boxShadow: '0 0 16px -4px hsl(var(--primary) / 0.4)',
            }}
          >
            <Brain className="w-4 h-4 text-primary relative z-10" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <div className="text-[13px] font-bold text-foreground tracking-tight">AI Market Insight</div>
              <AiTierBadge tier={(tourResult as any)?.aiTier ?? 'free'} showFreeHint={!!tourResult} />
            </div>
            <div className="text-[9px] text-muted-foreground/60 font-mono uppercase tracking-wider">{displaySymbol} · Observational · Non-Advisory</div>
          </div>
        </div>
        {tourResult && (
          <button
            onClick={() => gateWithAd(refresh)}
            disabled={tourLoading}
            className="w-9 h-9 rounded-xl flex items-center justify-center transition-all active:scale-95 disabled:opacity-40"
            style={{
              background: 'hsl(0 0% 100% / 0.04)',
              border: '1px solid hsl(0 0% 100% / 0.06)',
              backdropFilter: 'blur(10px)',
            }}
            title="Refresh analysis"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-muted-foreground ${tourLoading ? 'animate-spin text-primary' : ''}`} />
          </button>
        )}
      </div>

      {tourLoading && !tourResult && <AnalysisSkeleton variant="insight" />}
      {tourLoading && !tourResult && <AnalysisInProgressBadge symbol={displayStockSymbol(analysisSymbol)} />}

      {tourError && (
        <GlassCard className="p-3 flex items-center gap-2" glow="hsl(38 92% 50%)">
          <AlertTriangle className="w-3.5 h-3.5 text-warning flex-shrink-0" />
          <span className="text-[10px] text-warning">
            {jobStatus === 'failed'
              ? "AI Analysis couldn't be completed. Please try again."
              : tourError}
          </span>
        </GlassCard>
      )}

      {tourResult && meta && !tourLoading && (
        <AnalysisFreshness
          generatedAt={meta.generatedAt}
          expiresAt={meta.expiresAt}
          expirationReason={meta.expirationReason}
          onRegenerate={() => gateWithAd(refresh)}
          regenerating={tourLoading}
        />
      )}

      {tourResult && !meta && isStale && !tourLoading && (
        <button
          onClick={() => gateWithAd(refresh)}
          className="flex items-center gap-2 px-3 py-2 rounded-xl text-left active:scale-[0.98] transition-transform"
          style={{
            background: 'linear-gradient(135deg, hsl(38 92% 50% / 0.12), hsl(38 92% 50% / 0.04))',
            border: '1px solid hsl(38 92% 50% / 0.28)',
          }}
        >
          <Clock className="w-3.5 h-3.5 text-warning flex-shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="text-[11px] font-semibold text-warning leading-tight">Insight expired</div>
            <div className="text-[9px] text-muted-foreground/70 leading-tight">Generated {timeAgo(tourResult.timestamp)} · tap to regenerate for the latest reading</div>
          </div>
          <RefreshCw className="w-3.5 h-3.5 text-warning flex-shrink-0" />
        </button>
      )}

      {tourResult && (
        <div className="space-y-3 animate-in fade-in duration-500">
          {/* HERO: Confidence Gauge */}
          <GlassCard className="p-5 flex flex-col items-center" glow={cfg.glow}>
            <ConfidenceGauge
              value={tourResult.confidence}
              label="Overall Insight Strength"
              size={130}
              bias={cfg.color === 'text-gain' ? 'bullish' : cfg.color === 'text-loss' ? 'bearish' : 'neutral'}
              directionLabel={(tourResult as any)?.deterministic?.directionLabel}
              confidenceLevel={(tourResult as any)?.deterministic?.confidenceLevel}
              tradingStance={(tourResult as any)?.deterministic?.tradingStance}
            />


            <div className="flex items-center gap-1.5 mt-2 text-[9px] text-muted-foreground/70">
              <Info className="w-2.5 h-2.5" />
              <span>Not financial advice · Educational only</span>
            </div>
          </GlassCard>

          {/* Signal banner */}
          <GlassCard className="p-4" glow={cfg.glow}>
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <div
                  className="w-9 h-9 rounded-xl flex items-center justify-center"
                  style={{
                    background: `linear-gradient(135deg, ${cfg.glow}30, ${cfg.glow}10)`,
                    border: `1px solid ${cfg.glow}40`,
                  }}
                >
                  <Icon className={`w-4.5 h-4.5 ${cfg.color}`} />
                </div>
                <div>
                  <div className={`text-[12px] font-extrabold tracking-tight ${cfg.color}`}>{cfg.label}</div>
                  <div className="text-[9px] text-muted-foreground/70 font-mono">{displaySymbol}</div>
                </div>
              </div>
              <span
                className={`text-[9px] ${riskColors[tourResult.riskLevel]} font-bold uppercase tracking-wider px-2 py-1 rounded-full`}
                style={{ background: 'hsl(0 0% 100% / 0.04)', border: '1px solid hsl(0 0% 100% / 0.08)' }}
              >
                {tourResult.riskLevel} Vol
              </span>
            </div>
            <p className="text-[11px] text-foreground/75 leading-relaxed">{displayReasoning}</p>
          </GlassCard>

          {/* Technical Summary */}
          <TechnicalSummarySection symbol={yahooSymbol || analysisSymbol} timeframe={analysisTimeframe} marketRegion={effectiveRegion} />

          {/* Multi-Timeframe Analysis */}
          {showMultiTimeframe && (
            <MultiTimeframeAnalysis
              symbol={yahooSymbol || analysisSymbol}
              marketRegion={effectiveRegion}
              currentTimeframe={analysisTimeframe}
            />
          )}

          {/* Deterministic Factor Breakdown */}
          {(tourResult as any)?.deterministic && (
            <FactorBreakdown data={(tourResult as any).deterministic} />
          )}



          {/* Sentiment */}
          {tourResult.sentiment && <SentimentPanel sentiment={tourResult.sentiment} />}

          {/* Support / Resistance */}
          <SupportResistancePanel result={tourResult} conversionRate={1} />

          {/* Factors */}
          <FactorsList positive={displayPositiveFactors} negative={displayNegativeFactors} deterministic={result.deterministic} />

          {/* Time Horizon */}
          {tourResult.timeHorizon && (
            <GlassCard className="p-3 space-y-1.5">
              <div className="flex items-center gap-2">
                <Clock className="w-3.5 h-3.5 text-primary" />
                <span className="text-[10px] font-bold text-foreground uppercase tracking-wider">Observation Window</span>
              </div>
              <div className="flex justify-between text-[10px]">
                <span className="text-muted-foreground/70">Window</span>
                <span className="font-mono text-foreground/90 font-semibold">{tourResult.timeHorizon.label}</span>
              </div>
              {tourResult.timeHorizon.catalyst && (
                <div className="flex justify-between text-[10px]">
                  <span className="text-muted-foreground/70">Catalyst</span>
                  <span className="font-mono text-warning font-semibold">{tourResult.timeHorizon.catalyst}</span>
                </div>
              )}
            </GlassCard>
          )}

          {/* Market Regime */}
          {tourResult.regime && (
            <GlassCard className="p-3 space-y-1.5">
              <div className="flex justify-between text-[10px]">
                <span className="text-muted-foreground/70 uppercase tracking-wider font-semibold">Regime</span>
                <span className="font-mono text-foreground/90 capitalize font-semibold">{tourResult.regime.regime.replace('_', ' ')}</span>
              </div>
              <div className="flex justify-between text-[10px]">
                <span className="text-muted-foreground/70 uppercase tracking-wider font-semibold">ADX</span>
                <span className={`font-mono font-bold ${tourResult.regime.adx > 25 ? 'text-gain' : 'text-muted-foreground'}`}>
                  {tourResult.regime.adx.toFixed(1)}
                </span>
              </div>
            </GlassCard>
          )}

          {/* Momentum */}
          <GlassCard className="p-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Activity className="w-3 h-3 text-primary" />
                <span className="text-[10px] text-muted-foreground/80 uppercase tracking-wider font-semibold">Momentum</span>
              </div>
              <span className={`text-[11px] font-mono font-bold ${
                tourResult.prediction.direction === 'up' ? 'text-gain' : tourResult.prediction.direction === 'down' ? 'text-loss' : 'text-muted-foreground'
              }`}>
                {tourResult.prediction.direction === 'up' ? '↑ Upward' : tourResult.prediction.direction === 'down' ? '↓ Downward' : '→ Consolidating'}
              </span>
            </div>
          </GlassCard>

          {/* Raw indicators tiles */}
          <div className="grid grid-cols-2 gap-2">
            {[
              { label: 'RSI', value: tourResult.indicators.rsi?.toFixed(1), warn: tourResult.indicators.rsi > 70 || tourResult.indicators.rsi < 30 },
              { label: 'MACD', value: tourResult.indicators.macd?.toFixed(4), warn: false },
              { label: 'ATR', value: tourResult.indicators.atr?.toFixed(2), warn: false },
              { label: 'ADX', value: tourResult.indicators.adx?.toFixed(1), warn: false },
            ].map(ind => (
              <GlassCard key={ind.label} className="px-3 py-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1">
                    <span className="text-[10px] text-muted-foreground/70 font-semibold uppercase tracking-wider">{ind.label}</span>
                    <InfoButton term={ind.label} size={10} showLearningHint={false} />
                  </div>
                  <span className={`text-[11px] font-mono font-bold ${ind.warn ? 'text-warning' : 'text-foreground'}`}>{ind.value}</span>
                </div>
              </GlassCard>
            ))}
          </div>

          <UpdatedAgo timestamp={tourResult.timestamp} />
        </div>
      )}

      {!tourResult && !tourLoading && (
        <GlassCard className={`${guidedTour ? 'p-4' : 'p-8'} flex flex-col items-center justify-center gap-4`}>
          {/* Decorative orb */}
          <div className={`relative ${guidedTour ? 'hidden' : ''}`}>
            <div
              className="absolute inset-0 rounded-full blur-2xl opacity-60 animate-pulse"
              style={{ background: 'radial-gradient(circle, hsl(var(--primary) / 0.5) 0%, transparent 70%)' }}
            />
            <div
              className="relative w-16 h-16 rounded-2xl flex items-center justify-center"
              style={{
                background: 'linear-gradient(135deg, hsl(var(--primary) / 0.2) 0%, hsl(199 89% 60% / 0.15) 50%, hsl(263 70% 60% / 0.15) 100%)',
                border: '1px solid hsl(var(--primary) / 0.3)',
                boxShadow: '0 8px 32px -8px hsl(var(--primary) / 0.5), inset 0 1px 0 0 hsl(0 0% 100% / 0.1)',
              }}
            >
              <Brain className="w-7 h-7 text-primary" />
            </div>
          </div>

          <div className={`text-center space-y-1 ${guidedTour ? 'hidden' : ''}`}>
            <div className="text-[14px] font-bold text-foreground tracking-tight">Ready to analyze</div>
          </div>

          {/* PREMIUM Generate Insight button */}
          <button
            data-tour="ai-insight"
            onClick={() => gateWithAd(refresh)}
            disabled={tourLoading}
            className="group relative flex items-center gap-2 px-6 h-12 rounded-full overflow-hidden transition-all duration-300 active:scale-[0.97] hover:scale-[1.02] disabled:opacity-50"
            style={{
              background:
                'linear-gradient(135deg, hsl(var(--primary)) 0%, hsl(199 89% 55%) 50%, hsl(263 70% 60%) 100%)',
              border: '1px solid hsl(0 0% 100% / 0.18)',
              boxShadow:
                '0 12px 32px -6px hsl(var(--primary) / 0.6), 0 0 0 1px hsl(var(--primary) / 0.3), inset 0 1px 0 0 hsl(0 0% 100% / 0.25), inset 0 -1px 0 0 hsl(0 0% 0% / 0.15)',
            }}
          >
            {/* Shimmer */}
            <span
              className="pointer-events-none absolute inset-0 -translate-x-full group-hover:translate-x-full transition-transform duration-1000 ease-out"
              style={{
                background:
                  'linear-gradient(110deg, transparent 30%, hsl(0 0% 100% / 0.35) 50%, transparent 70%)',
              }}
            />
            <Sparkles className="relative w-4 h-4 text-white drop-shadow-[0_0_8px_hsl(0_0%_100%/0.6)]" />
            <span className="relative text-[13px] font-bold text-white tracking-tight">Generate Insight</span>
          </button>

          <span className="text-[9px] text-muted-foreground/50 text-center max-w-[240px] leading-relaxed">
            Observational analysis of indicators, sentiment, and market context
          </span>
        </GlassCard>
      )}

      <CreditConfirmPopup
        open={showConfirmPopup}
        onClose={dismissConfirm}
        onConfirm={handleConfirm}
        credits={credits}
        cost={creditCost}
        featureName="AI Analysis"
      />
      <LowCreditsPopup
        open={showLowCreditsPopup}
        onClose={dismissPopup}
        onWatchAd={handleWatchAd}
        credits={credits}
        needed={creditCost}
      />
    </div>
  );
}
