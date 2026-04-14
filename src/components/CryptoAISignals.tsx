import { Brain, TrendingUp, TrendingDown, Minus, RefreshCw, Shield, Target, AlertTriangle, Zap, Newspaper, Users, BarChart3, AlertOctagon, Clock, Activity, Info, ChevronDown, ChevronUp } from 'lucide-react';
import InfoButton from '@/components/InfoButton';
import LowCreditsPopup from '@/components/LowCreditsPopup';
import CreditConfirmPopup from '@/components/CreditConfirmPopup';
import AnalysisSkeleton from '@/components/AnalysisSkeleton';
import { useAIAnalysis, type AIAnalysisResult, type SentimentData } from '@/hooks/useAIAnalysis';
import { useCryptoData } from '@/hooks/useCryptoData';
import { useCryptoStore } from '@/stores/cryptoStore';
import { useRewardedAd } from '@/hooks/useRewardedAd';
import { useState, useEffect, useMemo } from 'react';
import { getUsdToInrRate } from '@/lib/exchangeRate';
import ConfidenceGauge from '@/components/ConfidenceGauge';
import { generateTechnicalSummary, type TechnicalSummaryResult, type SignalType } from '@/lib/technicalSummaryEngine';
import type { OHLCV } from '@/lib/technicalIndicators';

const COMPLIANCE_DISCLAIMER = "This analysis is generated for informational and educational purposes only. It does not constitute financial, investment, or trading advice. No price predictions or recommendations are being made. Users should conduct their own research or consult a registered financial advisor.";

const signalConfig = {
  strong_buy: { icon: TrendingUp, color: 'text-gain', bg: 'bg-gain/15', border: 'border-gain/30', label: 'STRONG BULLISH INDICATORS' },
  buy: { icon: TrendingUp, color: 'text-gain', bg: 'bg-gain/10', border: 'border-gain/20', label: 'BULLISH INDICATORS' },
  sell: { icon: TrendingDown, color: 'text-loss', bg: 'bg-loss/10', border: 'border-loss/20', label: 'BEARISH INDICATORS' },
  strong_sell: { icon: TrendingDown, color: 'text-loss', bg: 'bg-loss/15', border: 'border-loss/30', label: 'STRONG BEARISH INDICATORS' },
  hold: { icon: Minus, color: 'text-warning', bg: 'bg-warning/10', border: 'border-warning/20', label: 'MIXED INDICATORS' },
  strong_bullish_indicators: { icon: TrendingUp, color: 'text-gain', bg: 'bg-gain/15', border: 'border-gain/30', label: 'STRONG BULLISH INDICATORS' },
  bullish_indicators: { icon: TrendingUp, color: 'text-gain', bg: 'bg-gain/10', border: 'border-gain/20', label: 'BULLISH INDICATORS' },
  bearish_indicators: { icon: TrendingDown, color: 'text-loss', bg: 'bg-loss/10', border: 'border-loss/20', label: 'BEARISH INDICATORS' },
  strong_bearish_indicators: { icon: TrendingDown, color: 'text-loss', bg: 'bg-loss/15', border: 'border-loss/30', label: 'STRONG BEARISH INDICATORS' },
  mixed_indicators: { icon: Minus, color: 'text-warning', bg: 'bg-warning/10', border: 'border-warning/20', label: 'MIXED INDICATORS' },
};

const riskConfig = {
  low: { color: 'text-gain', label: 'Low Volatility' },
  medium: { color: 'text-warning', label: 'Med Volatility' },
  high: { color: 'text-loss', label: 'High Volatility' },
};

const signalDot: Record<SignalType, string> = { Bullish: 'bg-gain', Bearish: 'bg-loss', Neutral: 'bg-warning' };
const signalTextColor: Record<SignalType, string> = { Bullish: 'text-gain', Bearish: 'text-loss', Neutral: 'text-warning' };

const summaryConfig: Record<TechnicalSummaryResult['summary'], { color: string; bg: string; border: string; icon: typeof TrendingUp }> = {
  'Strongly Bullish': { color: 'text-gain', bg: 'bg-gain/10', border: 'border-gain/30', icon: TrendingUp },
  'Bullish': { color: 'text-gain', bg: 'bg-gain/5', border: 'border-gain/20', icon: TrendingUp },
  'Neutral': { color: 'text-warning', bg: 'bg-warning/5', border: 'border-warning/20', icon: Minus },
  'Bearish': { color: 'text-loss', bg: 'bg-loss/5', border: 'border-loss/20', icon: TrendingDown },
  'Strongly Bearish': { color: 'text-loss', bg: 'bg-loss/10', border: 'border-loss/30', icon: TrendingDown },
};

function sentimentLabel(score: number): string {
  if (score >= 0.4) return 'Positive';
  if (score >= 0.1) return 'Slightly Positive';
  if (score >= -0.1) return 'Neutral';
  if (score >= -0.4) return 'Slightly Negative';
  return 'Negative';
}

function SentimentBar({ score, label }: { score: number; label: string }) {
  const color = score >= 0.1 ? 'text-gain' : score <= -0.1 ? 'text-loss' : 'text-warning';
  const bg = score >= 0.1 ? 'bg-gain' : score <= -0.1 ? 'bg-loss' : 'bg-warning';
  const width = Math.round(((score + 1) / 2) * 100);
  return (
    <div className="flex-1 space-y-0.5">
      <div className="flex justify-between text-[10px]">
        <span className="text-muted-foreground">{label}</span>
        <span className={`font-semibold ${color}`}>{sentimentLabel(score)}</span>
      </div>
      <div className="h-1 bg-secondary rounded-full overflow-hidden">
        <div className={`h-full ${bg} rounded-full transition-all duration-500`} style={{ width: `${width}%` }} />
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
    <div className="p-2.5 rounded-md bg-secondary/30 border border-border space-y-2">
      <div className="flex items-center gap-1.5 mb-1">
        <Newspaper className="w-3 h-3 text-primary" />
        <span className="text-[10px] font-semibold text-foreground">News & Sentiment Analysis</span>
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5">
          <Newspaper className="w-3 h-3 text-muted-foreground flex-shrink-0" />
          <SentimentBar score={news.score} label={`News — ${news.label}`} />
        </div>
        <div className="flex items-center gap-1.5">
          <Users className="w-3 h-3 text-muted-foreground flex-shrink-0" />
          <SentimentBar score={social.score} label={`Social — ${social.label} (${social.buzz} buzz)`} />
        </div>
        <div className="flex items-center gap-1.5">
          <BarChart3 className="w-3 h-3 text-muted-foreground flex-shrink-0" />
          <SentimentBar score={technical.score} label={`Technical — ${technical.label}`} />
        </div>
      </div>
      <div className="pt-1.5 border-t border-border/50">
        <div className="flex justify-between text-[10px]">
          <span className="text-muted-foreground font-medium">Overall Sentiment</span>
          <span className={`font-bold ${finalScore >= 0.1 ? 'text-gain' : finalScore <= -0.1 ? 'text-loss' : 'text-warning'}`}>
            {sentimentLabel(finalScore)}
          </span>
        </div>
      </div>
      {sentiment?.manipulation_warning && (
        <div className="flex items-start gap-1.5 p-1.5 rounded bg-loss/10 border border-loss/20">
          <AlertOctagon className="w-3 h-3 text-loss flex-shrink-0 mt-0.5" />
          <span className="text-[9px] text-loss">{sentiment.manipulation_warning}</span>
        </div>
      )}
      {news.topHeadlines?.length > 0 && (
        <div className="space-y-0.5">
          <span className="text-[9px] text-muted-foreground font-semibold">Recent Headlines</span>
          {news.topHeadlines.slice(0, 3).map((h, i) => (
            <div key={i} className="text-[9px] text-foreground/70 pl-2 border-l-2 border-primary/30">{h}</div>
          ))}
        </div>
      )}
    </div>
  );
}

function TechnicalSummaryEmbed({ candles }: { candles: OHLCV[] }) {
  const [expanded, setExpanded] = useState(false);
  const result = useMemo(() => generateTechnicalSummary(candles), [candles]);

  if (!result) return null;

  const cfg = summaryConfig[result.summary];
  const Icon = cfg.icon;
  const total = result.counts.bullish + result.counts.bearish + result.counts.neutral;

  return (
    <div className="p-2.5 rounded-md border border-border bg-secondary/20 space-y-2">
      <div className="flex items-center gap-1.5">
        <BarChart3 className="w-3 h-3 text-primary" />
        <span className="text-[10px] font-semibold text-foreground">Technical Indicator Summary</span>
      </div>
      <div className={`p-2 rounded-lg border ${cfg.border} ${cfg.bg} flex items-center justify-between`}>
        <div className="flex items-center gap-1.5">
          <Icon className={`w-4 h-4 ${cfg.color}`} />
          <span className={`text-xs font-bold ${cfg.color}`}>{result.summary}</span>
        </div>
        <div className="flex items-center gap-2 text-[10px] font-mono">
          <span className="text-gain">{result.counts.bullish} Bullish</span>
          <span className="text-loss">{result.counts.bearish} Bearish</span>
          <span className="text-warning">{result.counts.neutral} Neutral</span>
        </div>
      </div>
      <div className="flex h-1.5 rounded-full overflow-hidden bg-secondary">
        {result.counts.bullish > 0 && <div className="bg-gain" style={{ width: `${(result.counts.bullish / total) * 100}%` }} />}
        {result.counts.neutral > 0 && <div className="bg-warning" style={{ width: `${(result.counts.neutral / total) * 100}%` }} />}
        {result.counts.bearish > 0 && <div className="bg-loss" style={{ width: `${(result.counts.bearish / total) * 100}%` }} />}
      </div>
      <button
        onClick={() => setExpanded(!expanded)}
        className="flex items-center justify-between w-full px-2 py-1.5 rounded-md bg-secondary/40 hover:bg-secondary/60 transition-colors text-[10px] text-muted-foreground"
      >
        <span className="font-medium">Indicator Breakdown ({total} indicators)</span>
        {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
      </button>
      {expanded && (
        <div className="space-y-1">
          {result.indicators.map((ind, i) => (
            <div key={i} className="flex items-start gap-2 px-2 py-1.5 rounded-md bg-secondary/20">
              <div className={`w-1.5 h-1.5 rounded-full mt-1 flex-shrink-0 ${signalDot[ind.signal]}`} />
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between">
                    <span className="text-[10px] font-semibold text-foreground">{ind.name}</span>
                    <InfoButton term={ind.name} size={10} />
                  <div className="flex items-center gap-1.5">
                    {ind.value !== undefined && <span className="text-[10px] font-mono text-muted-foreground">{ind.value}</span>}
                    <span className={`text-[10px] font-semibold ${signalTextColor[ind.signal]}`}>{ind.signal}</span>
                  </div>
                </div>
                <p className="text-[9px] text-muted-foreground leading-relaxed">{ind.reason}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function SignalCard({ result, candles }: { result: AIAnalysisResult; candles: OHLCV[] }) {
  const ensemble = result.ensembleSignal;
  const ai = result.aiSignal;
  const rule = result.ruleBasedSignal;
  const prediction = result.prediction;
  const [inrRate, setInrRate] = useState(85.5);

  useEffect(() => {
    getUsdToInrRate().then(setInrRate);
  }, []);

  const toINR = (usd: number) => (usd * inrRate).toFixed(2);

  const detailedKey = ensemble.detailedSignal || ensemble.signal;
  const cfg = signalConfig[detailedKey as keyof typeof signalConfig] || signalConfig[ensemble.signal as keyof typeof signalConfig] || signalConfig.hold;
  const Icon = cfg.icon;
  const risk = riskConfig[ai.riskLevel as keyof typeof riskConfig] || riskConfig.medium;

  const support = ai.stopLoss;
  const resistance = ai.targetPrice;

  return (
    <div className="space-y-3">
      {/* Indicator Agreement */}
      <ConfidenceGauge value={ensemble.confidence} label="Indicator Agreement (Non-Predictive)" size={110} />

      <div className="flex items-center gap-1.5 text-[9px] text-muted-foreground">
        <Info className="w-3 h-3" />
        <span>Observational Analysis · Not Financial Advice</span>
      </div>

      {/* Market Context */}
      <div className={`p-3 rounded-lg border ${cfg.border} ${cfg.bg}`}>
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <Icon className={`w-5 h-5 ${cfg.color}`} />
            <span className={`text-sm font-bold ${cfg.color}`}>{cfg.label}</span>
          </div>
          <span className={`text-[10px] ${risk.color} font-medium`}>{risk.label}</span>
        </div>
        <p className="text-[11px] text-muted-foreground leading-relaxed">{ensemble.reasoning}</p>
      </div>

      {/* Technical Indicator Summary (embedded) */}
      <TechnicalSummaryEmbed candles={candles} />

      {/* News & Sentiment */}
      {result.sentiment && <SentimentPanel sentiment={result.sentiment} />}

      {/* Support & Resistance with explanations */}
      {(support || resistance) && (
        <div className="p-2.5 rounded-md bg-primary/5 border border-primary/20 space-y-2">
          <div className="flex items-center gap-1.5">
            <Target className="w-3 h-3 text-primary" />
            <span className="text-[10px] font-semibold text-foreground">Key Support & Resistance Levels</span>
          </div>
          {support && support > 0 && (
            <div className="p-2 rounded bg-loss/5 border border-loss/15 space-y-0.5">
              <div className="flex justify-between text-[10px]">
                <span className="text-muted-foreground font-semibold">Support Level</span>
                <span className="font-mono font-bold text-loss">₹{toINR(support)}</span>
              </div>
              <p className="text-[9px] text-muted-foreground leading-relaxed">
                Based on recent price lows, EMA convergence zones, and Bollinger Band lower boundary. This level has historically acted as a demand zone.
              </p>
            </div>
          )}
          {resistance && resistance > 0 && (
            <div className="p-2 rounded bg-gain/5 border border-gain/15 space-y-0.5">
              <div className="flex justify-between text-[10px]">
                <span className="text-muted-foreground font-semibold">Resistance Level</span>
                <span className="font-mono font-bold text-gain">₹{toINR(resistance)}</span>
              </div>
              <p className="text-[9px] text-muted-foreground leading-relaxed">
                Derived from recent swing highs, EMA resistance confluence, and Bollinger Band upper boundary. This level has historically acted as a supply zone.
              </p>
            </div>
          )}
          {result.priceRange && (
            <div className="p-2 rounded bg-secondary/30 space-y-0.5">
              <div className="flex justify-between text-[10px]">
                <span className="text-muted-foreground">Observed Volatility Range</span>
                <span className="font-mono text-foreground">₹{toINR(result.priceRange.low)} – ₹{toINR(result.priceRange.high)}</span>
              </div>
              <p className="text-[9px] text-muted-foreground leading-relaxed">
                Range derived from ATR-based volatility and recent price action — not a prediction.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Bullish/Bearish Factors */}
      {(result.positiveFactors?.length > 0 || result.negativeFactors?.length > 0) && (
        <div className="space-y-1.5">
          {result.positiveFactors?.length > 0 && (
            <div>
              <span className="text-[10px] text-gain block mb-0.5 font-semibold">⬆ Bullish Factors (Observational)</span>
              {result.positiveFactors.slice(0, 3).map((f, i) => (
                <div key={i} className="flex items-start gap-1.5 text-[10px] text-foreground/80">
                  <span className="text-gain mt-0.5">+</span><span>{f}</span>
                </div>
              ))}
            </div>
          )}
          {result.negativeFactors?.length > 0 && (
            <div>
              <span className="text-[10px] text-loss block mb-0.5 font-semibold">⬇ Bearish Factors (Observational)</span>
              {result.negativeFactors.slice(0, 3).map((f, i) => (
                <div key={i} className="flex items-start gap-1.5 text-[10px] text-foreground/80">
                  <span className="text-loss mt-0.5">−</span><span>{f}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Observation Window */}
      {result.timeHorizon && (
        <div className="p-2 rounded-md bg-secondary/30 border border-border space-y-1">
          <div className="flex items-center gap-1.5">
            <Clock className="w-3 h-3 text-primary" />
            <span className="text-[10px] font-semibold text-foreground">Relevant Timeframe for Indicators</span>
          </div>
          <div className="flex justify-between text-[10px]">
            <span className="text-muted-foreground">Observation Window</span>
            <span className="font-mono text-foreground">{result.timeHorizon.label}</span>
          </div>
          {result.timeHorizon.catalyst && (
            <div className="flex justify-between text-[10px]">
              <span className="text-muted-foreground">Notable Event</span>
              <span className="font-mono text-warning">{result.timeHorizon.catalyst}</span>
            </div>
          )}
        </div>
      )}

      {/* Momentum */}
      <div className="p-2 rounded-md bg-secondary/50 border border-border">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Activity className="w-3 h-3 text-primary" />
            <span className="text-[10px] text-muted-foreground">Current Momentum</span>
          </div>
          <span className={`text-[11px] font-mono font-semibold ${
            prediction.direction === 'up' ? 'text-gain' : prediction.direction === 'down' ? 'text-loss' : 'text-muted-foreground'
          }`}>
            {prediction.direction === 'up' ? '↑ Upward Momentum' : prediction.direction === 'down' ? '↓ Downward Momentum' : '→ Consolidating'}
          </span>
        </div>
      </div>

      {/* Raw Indicators */}
      <div className="grid grid-cols-2 gap-1.5">
        {[
          { label: 'RSI', value: rule.indicators.rsi?.toFixed(1), warn: rule.indicators.rsi > 70 || rule.indicators.rsi < 30 },
          { label: 'MACD', value: rule.indicators.macd?.toFixed(4), warn: false },
          { label: 'ATR', value: rule.indicators.atr?.toFixed(4), warn: false },
          { label: 'Vol', value: rule.indicators.volatility?.toFixed(4), warn: rule.indicators.volatility > 0.03 },
        ].map(ind => (
          <div key={ind.label} className="flex items-center justify-between bg-secondary/30 rounded px-2 py-1">
            <div className="flex items-center gap-1">
              <span className="text-[10px] text-muted-foreground">{ind.label}</span>
              <InfoButton term={ind.label} size={10} />
            </div>
            <span className={`text-[10px] font-mono ${ind.warn ? 'text-warning' : 'text-foreground'}`}>{ind.value}</span>
          </div>
        ))}
      </div>

      {/* Compliance Disclaimer */}
      <div className="pt-2 border-t border-border">
        <p className="text-[8px] text-muted-foreground/40 leading-relaxed">
          {COMPLIANCE_DISCLAIMER}
        </p>
      </div>
    </div>
  );
}

export default function CryptoAISignals() {
  const { selectedPair, selectedInterval } = useCryptoStore();
  const { candles } = useCryptoData(selectedPair, selectedInterval);
  const { analysis, loading, error, analyze } = useAIAnalysis();
  const { gateWithAd, credits, showLowCreditsPopup, showConfirmPopup, handleConfirm, dismissConfirm, handleWatchAd, dismissPopup, creditCost } = useRewardedAd('AI Insight');

  const handlePredict = () => {
    if (candles.length >= 50) {
      gateWithAd(() => analyze(candles, selectedPair, selectedInterval));
    }
  };

  return (
    <div className="flex flex-col bg-card rounded-lg border border-border overflow-hidden h-full">
      <div className="px-4 py-2 bg-panel-header border-b border-border flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Brain className="w-3.5 h-3.5 text-primary" />
          <h2 className="text-sm font-semibold text-foreground">AI Market Insight</h2>
          {analysis && <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary/10 text-primary font-mono">READY</span>}
        </div>
        {analysis && (
          <button onClick={handlePredict} disabled={loading}
            className="p-1 rounded hover:bg-accent transition-colors text-muted-foreground hover:text-foreground disabled:opacity-40">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        )}
      </div>
      <div className="flex-1 overflow-y-auto scrollbar-thin p-3">
        {loading && !analysis && <AnalysisSkeleton />}
        {error && (
          <div className="flex items-center gap-2 p-2 rounded bg-warning/10 border border-warning/20 mb-3">
            <AlertTriangle className="w-3.5 h-3.5 text-warning flex-shrink-0" />
            <span className="text-[10px] text-warning">{error}</span>
          </div>
        )}
        {analysis && <SignalCard result={analysis} candles={candles} />}
        {!analysis && !loading && (
          <div className="flex flex-col items-center justify-center py-8 gap-3">
            <Shield className="w-10 h-10 text-muted-foreground/20" />
            <span className="text-xs text-muted-foreground">{selectedPair} ready for analysis</span>
            <button
              onClick={handlePredict}
              disabled={loading || candles.length < 50}
              className="flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-primary text-primary-foreground hover:opacity-90 active:scale-[0.97] transition-all disabled:opacity-50"
              style={{ minHeight: 44 }}
            >
              <Brain className="w-4 h-4" />
              Use 2 Credits — Get Analysis
            </button>
            <span className="text-[9px] text-muted-foreground/40">
              {candles.length < 50 ? `Loading data... (${candles.length}/50 candles)` : 'Observational analysis based on indicators & market context'}
            </span>
          </div>
        )}
        {analysis && (
          <div className="mt-3 pt-2 border-t border-border">
            <span className="text-[9px] text-muted-foreground/50 font-mono">
              Updated: {new Date(analysis.timestamp).toLocaleTimeString()} • For informational purposes only
            </span>
          </div>
        )}
      </div>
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
