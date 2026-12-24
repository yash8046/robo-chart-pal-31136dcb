// Factor breakdown — visualises the deterministic confidence engine output.
// Top: per-factor signed bars (score + weight).
// Middle: data-quality warnings (if any).
// Bottom: Bullish / Bearish / Neutral classified factor lists — driven entirely
// by deterministic classification, never by free-form LLM output.
import { AlertTriangle, TrendingUp, TrendingDown, Minus } from 'lucide-react';
import type { AnalysisOutput, ClassifiedFactor } from '@/lib/analysis/types';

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

function FactorRow({ f, color, sign }: { f: ClassifiedFactor; color: string; sign: string }) {
  return (
    <div className="flex items-start gap-2 text-[10px] text-foreground/80 pl-1">
      <span className={`${color} mt-0.5 font-bold`}>{sign}</span>
      <span className="leading-relaxed">
        <span className="font-semibold text-foreground/90">{f.name}:</span> {f.detail}
      </span>
    </div>
  );
}

export function FactorBreakdown({ data }: { data: AnalysisOutput }) {
  const { classified, dataQuality, diagnostics } = data;
  const adx = diagnostics?.adx ?? 0;
  const bbPct = diagnostics?.bbWidthPctile ?? 50;
  const regimeLabel = adx <= 0 ? 'Transitional'
    : adx >= 25 ? 'Trending'
    : adx >= 20 ? 'Transitional'
    : 'Ranging';
  const volLabel = bbPct < 33 ? 'Low' : bbPct > 67 ? 'High' : 'Normal';
  return (
    <div className="rounded-xl border border-border/40 bg-card/40 p-3 space-y-3">
      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
        <span>Factor Breakdown</span>
        <span>Market: {data.marketStatus.replace('_', ' ')}</span>
      </div>
      <div className="text-[10px] text-muted-foreground/80 -mt-1">
        Weights adapted for: <span className="text-foreground/80 font-semibold">{regimeLabel}</span> market,
        {' '}<span className="text-foreground/80 font-semibold">{volLabel}</span> volatility
      </div>

      {/* Bar viz */}
      <div className="space-y-2">
        {ROWS.map(({ key, label }) => {
          const v = data.factorScores[key];
          // Prefer adaptive (normalized) weight when present, else base weight.
          const w = data.weightsNormalized?.[key] ?? data.weights[key];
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


      {/* Data-quality warnings */}
      {dataQuality && !dataQuality.volumeReliable && dataQuality.warnings.length > 0 && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 space-y-1">
          {dataQuality.warnings.map((w, i) => (
            <div key={i} className="flex items-start gap-2 text-[10px] text-amber-700 dark:text-amber-300/90">
              <AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" />
              <span className="leading-relaxed">{w}</span>
            </div>
          ))}
        </div>
      )}

      {/* Classified lists */}
      {classified && (
        <div className="space-y-2.5 pt-1">
          {classified.bullish.length > 0 && (
            <div className="space-y-1.5">
              <span className="text-[10px] text-emerald-700 dark:text-emerald-400 font-bold uppercase tracking-wider flex items-center gap-1">
                <TrendingUp className="w-3 h-3" /> Bullish Factors
              </span>
              {classified.bullish.map((f, i) => (
                <FactorRow key={`b-${i}`} f={f} color="text-emerald-700 dark:text-emerald-400" sign="+" />
              ))}
            </div>
          )}
          {classified.bearish.length > 0 && (
            <div className="space-y-1.5">
              <span className="text-[10px] text-rose-700 dark:text-rose-400 font-bold uppercase tracking-wider flex items-center gap-1">
                <TrendingDown className="w-3 h-3" /> Bearish Factors
              </span>
              {classified.bearish.map((f, i) => (
                <FactorRow key={`d-${i}`} f={f} color="text-rose-700 dark:text-rose-400" sign="−" />
              ))}
            </div>
          )}
          {classified.neutral.length > 0 && (
            <div className="space-y-1.5">
              <span className="text-[10px] text-muted-foreground font-bold uppercase tracking-wider flex items-center gap-1">
                <Minus className="w-3 h-3" /> Neutral Factors
              </span>
              {classified.neutral.map((f, i) => (
                <FactorRow key={`n-${i}`} f={f} color="text-muted-foreground" sign="·" />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default FactorBreakdown;
