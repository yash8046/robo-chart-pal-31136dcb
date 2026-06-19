// Factor breakdown bar — visualizes the deterministic confidence engine output.
// Each row shows: factor name, raw score (-100..+100), weighted contribution.
import type { AnalysisOutput } from '@/lib/analysis/types';

const ROWS: Array<{ key: keyof AnalysisOutput['factorScores']; label: string }> = [
  { key: 'trend',          label: 'Trend' },
  { key: 'momentum',       label: 'Momentum' },
  { key: 'volume',         label: 'Volume' },
  { key: 'structure',      label: 'Market Structure' },
  { key: 'multiTimeframe', label: 'Multi-Timeframe' },
  { key: 'sentiment',      label: 'Sentiment' },
  { key: 'context',        label: 'Market Context' },
];

const biasColor = (v: number) =>
  v > 8 ? 'bg-emerald-500/70' : v < -8 ? 'bg-rose-500/70' : 'bg-muted';

export function FactorBreakdown({ data }: { data: AnalysisOutput }) {
  return (
    <div className="rounded-xl border border-border/40 bg-card/40 p-3 space-y-2">
      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
        <span>Factor Breakdown</span>
        <span>Market: {data.marketStatus.replace('_', ' ')}</span>
      </div>
      {ROWS.map(({ key, label }) => {
        const v = data.factorScores[key];
        const w = data.weights[key];
        const pct = Math.min(100, Math.abs(v));
        const side = v >= 0 ? 'left-1/2' : 'right-1/2';
        return (
          <div key={key} className="space-y-1">
            <div className="flex justify-between text-[11px]">
              <span className="text-foreground/80">{label}</span>
              <span className="tabular-nums text-muted-foreground">
                {v > 0 ? '+' : ''}{v}  ·  w {Math.round(w * 100)}%
              </span>
            </div>
            <div className="relative h-1.5 rounded bg-muted/40 overflow-hidden">
              <div className="absolute top-0 bottom-0 left-1/2 w-px bg-border/60" />
              <div
                className={`absolute top-0 bottom-0 ${biasColor(v)} ${side}`}
                style={{ width: `${pct / 2}%` }}
              />
            </div>
          </div>
        );
      })}
      <div className="flex items-center justify-between pt-1 text-[11px]">
        <span className="text-muted-foreground">Raw bias</span>
        <span className="tabular-nums">{data.rawBias > 0 ? '+' : ''}{data.rawBias}</span>
      </div>
    </div>
  );
}

export default FactorBreakdown;
