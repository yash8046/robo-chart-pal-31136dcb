import { useMemo } from 'react';
import { BarChart3, TrendingUp, TrendingDown, Minus, ChevronDown, ChevronUp, Info } from 'lucide-react';
import { generateTechnicalSummary, type TechnicalSummaryResult, type SignalType } from '@/lib/technicalSummaryEngine';
import type { OHLCV } from '@/lib/technicalIndicators';
import { useState } from 'react';

const DISCLAIMER = "This is a technical analysis tool for informational purposes only. It does not constitute investment advice.";

const summaryConfig: Record<TechnicalSummaryResult['summary'], { color: string; bg: string; border: string; icon: typeof TrendingUp }> = {
  'Strongly Bullish': { color: 'text-gain', bg: 'bg-gain/10', border: 'border-gain/30', icon: TrendingUp },
  'Bullish': { color: 'text-gain', bg: 'bg-gain/5', border: 'border-gain/20', icon: TrendingUp },
  'Neutral': { color: 'text-warning', bg: 'bg-warning/5', border: 'border-warning/20', icon: Minus },
  'Bearish': { color: 'text-loss', bg: 'bg-loss/5', border: 'border-loss/20', icon: TrendingDown },
  'Strongly Bearish': { color: 'text-loss', bg: 'bg-loss/10', border: 'border-loss/30', icon: TrendingDown },
};

const signalDot: Record<SignalType, string> = {
  Bullish: 'bg-gain',
  Bearish: 'bg-loss',
  Neutral: 'bg-warning',
};

const signalText: Record<SignalType, string> = {
  Bullish: 'text-gain',
  Bearish: 'text-loss',
  Neutral: 'text-warning',
};

interface Props {
  candles: OHLCV[];
  symbol?: string;
}

export default function TechnicalSummary({ candles, symbol }: Props) {
  const [expanded, setExpanded] = useState(false);

  const result = useMemo(() => generateTechnicalSummary(candles), [candles]);

  if (!result) {
    return (
      <div className="p-3 rounded-lg border border-border bg-card text-center">
        <span className="text-xs text-muted-foreground">Need at least 50 candles for technical summary</span>
      </div>
    );
  }

  const cfg = summaryConfig[result.summary];
  const Icon = cfg.icon;
  const total = result.counts.bullish + result.counts.bearish + result.counts.neutral;

  return (
    <div className="rounded-lg border border-border bg-card overflow-hidden">
      {/* Header */}
      <div className="px-3 py-2 bg-panel-header border-b border-border flex items-center gap-2">
        <BarChart3 className="w-3.5 h-3.5 text-primary" />
        <span className="text-xs font-semibold text-foreground">Technical Summary</span>
        {symbol && <span className="text-[10px] text-muted-foreground font-mono">{symbol}</span>}
      </div>

      <div className="p-3 space-y-3">
        {/* Summary Banner */}
        <div className={`p-3 rounded-lg border ${cfg.border} ${cfg.bg} flex items-center justify-between`}>
          <div className="flex items-center gap-2">
            <Icon className={`w-5 h-5 ${cfg.color}`} />
            <span className={`text-sm font-bold ${cfg.color}`}>{result.summary}</span>
          </div>
          <div className="flex items-center gap-3 text-[10px] font-mono">
            <span className="text-gain">{result.counts.bullish} Bullish</span>
            <span className="text-loss">{result.counts.bearish} Bearish</span>
            <span className="text-warning">{result.counts.neutral} Neutral</span>
          </div>
        </div>

        {/* Signal Distribution Bar */}
        <div className="space-y-1">
          <div className="flex h-2 rounded-full overflow-hidden bg-secondary">
            {result.counts.bullish > 0 && (
              <div className="bg-gain transition-all" style={{ width: `${(result.counts.bullish / total) * 100}%` }} />
            )}
            {result.counts.neutral > 0 && (
              <div className="bg-warning transition-all" style={{ width: `${(result.counts.neutral / total) * 100}%` }} />
            )}
            {result.counts.bearish > 0 && (
              <div className="bg-loss transition-all" style={{ width: `${(result.counts.bearish / total) * 100}%` }} />
            )}
          </div>
          <div className="flex justify-between text-[9px] text-muted-foreground">
            <span>{total} indicators analyzed</span>
            <span>Observational only</span>
          </div>
        </div>

        {/* Expand/Collapse Indicator Details */}
        <button
          onClick={() => setExpanded(!expanded)}
          className="flex items-center justify-between w-full px-2 py-1.5 rounded-md bg-secondary/40 hover:bg-secondary/60 transition-colors text-[10px] text-muted-foreground"
        >
          <span className="font-medium">Indicator Breakdown</span>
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
                    <div className="flex items-center gap-1.5">
                      {ind.value !== undefined && (
                        <span className="text-[10px] font-mono text-muted-foreground">{ind.value}</span>
                      )}
                      <span className={`text-[10px] font-semibold ${signalText[ind.signal]}`}>{ind.signal}</span>
                    </div>
                  </div>
                  <p className="text-[9px] text-muted-foreground leading-relaxed">{ind.reason}</p>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Disclaimer */}
        <div className="flex items-start gap-1.5 pt-2 border-t border-border">
          <Info className="w-3 h-3 text-muted-foreground/40 mt-0.5 flex-shrink-0" />
          <p className="text-[8px] text-muted-foreground/50 leading-relaxed">{DISCLAIMER}</p>
        </div>
      </div>
    </div>
  );
}
