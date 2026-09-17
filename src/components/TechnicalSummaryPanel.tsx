import { useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { BarChart3, RefreshCw, Info, TrendingUp, TrendingDown, Minus, ChevronDown, ChevronUp } from 'lucide-react';
import InfoButton from '@/components/InfoButton';
import { useTradingStore } from '@/stores/tradingStore';
import { useTechnicalSummary } from '@/hooks/useTechnicalSummary';
import type { TechnicalSummaryResult, SignalType } from '@/lib/technicalSummaryEngine';
import { useState } from 'react';
import { displayStockSymbol } from '@/lib/displaySymbols';

const DISCLAIMER = "This is a technical analysis tool for informational purposes only. It does not constitute investment advice.";

const summaryConfig: Record<TechnicalSummaryResult['summary'], { color: string; bg: string; border: string; icon: typeof TrendingUp }> = {
  'Strongly Bullish': { color: 'text-gain', bg: 'bg-gain/10', border: 'border-gain/30', icon: TrendingUp },
  'Bullish': { color: 'text-gain', bg: 'bg-gain/5', border: 'border-gain/20', icon: TrendingUp },
  'Neutral': { color: 'text-warning', bg: 'bg-warning/5', border: 'border-warning/20', icon: Minus },
  'Bearish': { color: 'text-loss', bg: 'bg-loss/5', border: 'border-loss/20', icon: TrendingDown },
  'Strongly Bearish': { color: 'text-loss', bg: 'bg-loss/10', border: 'border-loss/30', icon: TrendingDown },
};

const signalDot: Record<SignalType, string> = { Bullish: 'bg-gain', Bearish: 'bg-loss', Neutral: 'bg-warning' };
const signalText: Record<SignalType, string> = { Bullish: 'text-gain', Bearish: 'text-loss', Neutral: 'text-warning' };

export default function TechnicalSummaryPanel() {
  const { selectedSymbol, selectedTimeframe, marketRegion } = useTradingStore(useShallow((s) => ({ selectedSymbol: s.selectedSymbol, selectedTimeframe: s.selectedTimeframe, marketRegion: s.marketRegion })));
  const { result, loading, error, analyze } = useTechnicalSummary(selectedSymbol, selectedTimeframe, marketRegion);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    analyze();
  }, [selectedSymbol, selectedTimeframe, marketRegion]);

  if (loading && !result) {
    return (
      <div className="rounded-lg border border-border bg-card p-4 flex items-center justify-center gap-2">
        <RefreshCw className="w-4 h-4 text-primary animate-spin" />
        <span className="text-xs text-muted-foreground">Computing technical summary…</span>
      </div>
    );
  }

  if (error && !result) {
    return (
      <div className="rounded-lg border border-border bg-card p-3 text-center">
        <span className="text-[10px] text-muted-foreground">{error}</span>
      </div>
    );
  }

  if (!result) return null;

  const cfg = summaryConfig[result.summary];
  const Icon = cfg.icon;
  const total = result.counts.bullish + result.counts.bearish + result.counts.neutral;

  return (
    <div className="rounded-lg border border-border bg-card overflow-hidden">
      <div className="px-3 py-2 bg-panel-header border-b border-border flex items-center justify-between">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-3.5 h-3.5 text-primary" />
          <span className="text-xs font-semibold text-foreground">Technical Summary</span>
          <span className="text-[10px] text-muted-foreground font-mono">{displayStockSymbol(selectedSymbol)}</span>
        </div>
        <button
          onClick={analyze}
          disabled={loading}
          className="p-1.5 rounded hover:bg-accent transition-colors"
          title="Refresh"
        >
          <RefreshCw className={`w-3 h-3 text-muted-foreground ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      <div className="p-3 space-y-2.5">
        {/* Summary */}
        <div className={`p-2.5 rounded-lg border ${cfg.border} ${cfg.bg} flex items-center justify-between`}>
          <div className="flex items-center gap-2">
            <Icon className={`w-4 h-4 ${cfg.color}`} />
            <span className={`text-xs font-bold ${cfg.color}`}>{result.summary}</span>
          </div>
          <div className="flex items-center gap-2 text-[10px] font-mono">
            <span className="text-gain">{result.counts.bullish} Bullish</span>
            <span className="text-loss">{result.counts.bearish} Bearish</span>
            <span className="text-warning">{result.counts.neutral} Neutral</span>
          </div>
        </div>

        {/* Distribution bar */}
        <div className="space-y-0.5">
          <div className="flex h-1.5 rounded-full overflow-hidden bg-secondary">
            {result.counts.bullish > 0 && <div className="bg-gain" style={{ width: `${(result.counts.bullish / total) * 100}%` }} />}
            {result.counts.neutral > 0 && <div className="bg-warning" style={{ width: `${(result.counts.neutral / total) * 100}%` }} />}
            {result.counts.bearish > 0 && <div className="bg-loss" style={{ width: `${(result.counts.bearish / total) * 100}%` }} />}
          </div>
          <div className="flex justify-between text-[9px] text-muted-foreground">
            <span>{total} indicators analyzed</span>
            <span>Observational only</span>
          </div>
        </div>

        {/* Expand/Collapse */}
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
                    <InfoButton term={ind.name} size={10} />
                    <div className="flex items-center gap-1.5">
                      {ind.value !== undefined && <span className="text-[10px] font-mono text-muted-foreground">{ind.value}</span>}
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
