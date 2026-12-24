import { useEffect, useMemo, useState, useCallback } from 'react';
import { Activity, TrendingUp, TrendingDown, Minus, Gauge, Loader2 } from 'lucide-react';
import { fetchKlines } from '@/lib/binanceApi';
import { generateTechnicalSummary, type SignalType, type TechnicalSummaryResult } from '@/lib/technicalSummaryEngine';
import type { OHLCV } from '@/lib/technicalIndicators';
import { runDeterministicAnalysis } from '@/lib/analysis/confidenceEngine';
import { formatPrice } from '@/lib/exchangeRate';
import { cn } from '@/lib/utils';

/** Classic floor-pivot levels from the previous session's last candle. */
function floorPivots(c: { high: number; low: number; close: number }) {
  const p = (c.high + c.low + c.close) / 3;
  const r1 = 2 * p - c.low;
  const s1 = 2 * p - c.high;
  const r2 = p + (c.high - c.low);
  const s2 = p - (c.high - c.low);
  return { p, r1, r2, s1, s2 };
}

function badgeClass(signal: SignalType) {
  if (signal === 'Bullish') return 'bg-gain/15 text-gain border-gain/25';
  if (signal === 'Bearish') return 'bg-loss/15 text-loss border-loss/25';
  return 'bg-muted/25 text-muted-foreground border-border/40';
}

function SignalBadge({ signal }: { signal: SignalType }) {
  const Icon = signal === 'Bullish' ? TrendingUp : signal === 'Bearish' ? TrendingDown : Minus;
  return (
    <span className={cn('inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold', badgeClass(signal))}>
      <Icon className="w-3 h-3" />
      {signal}
    </span>
  );
}

/**
 * Technicals view for a crypto pair — parity with StockDetailTechnicals but
 * powered by Binance klines (USD) instead of Yahoo (INR).
 */
export function CryptoDetailTechnicals({ pair, interval, adSlot }: { pair: string; interval: string; adSlot?: React.ReactNode }) {
  const [result, setResult] = useState<TechnicalSummaryResult | null>(null);
  const [lastCandle, setLastCandle] = useState<{ high: number; low: number; close: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const analyze = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const bars = await fetchKlines(pair, interval, 200);
      if (!bars || bars.length < 50) {
        setError('Insufficient candle data');
        return;
      }
      const candles: OHLCV[] = bars.map(c => ({
        time: c.time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume,
      }));
      const summary = generateTechnicalSummary(candles);
      if (!summary) {
        setError('Not enough data for analysis');
        return;
      }
      // Overlay deterministic bias label (mirrors stock technicals surface).
      try {
        const det = runDeterministicAnalysis({
          symbol: pair, timeframe: interval, candles, assetType: 'crypto',
        });
        const mag = Math.abs(det.rawBias);
        const label =
          det.bias === 'BULLISH' ? (mag >= 55 ? 'Strongly Bullish' : 'Bullish') :
          det.bias === 'BEARISH' ? (mag >= 55 ? 'Strongly Bearish' : 'Bearish') : 'Neutral';
        setResult({ ...summary, summary: label as any });
      } catch {
        setResult(summary);
      }
      const last = bars[bars.length - 1];
      setLastCandle({ high: last.high, low: last.low, close: last.close });
    } catch {
      setError('Failed to compute technicals');
    } finally {
      setLoading(false);
    }
  }, [pair, interval]);

  useEffect(() => { analyze(); }, [analyze]);

  const pivots = useMemo(() => (lastCandle ? floorPivots(lastCandle) : null), [lastCandle]);

  if (loading && !result) {
    return (
      <div className="flex items-center justify-center py-16 text-muted-foreground/70">
        <Loader2 className="w-5 h-5 animate-spin mr-2" />
        <span className="text-sm">Analyzing indicators…</span>
      </div>
    );
  }
  if (error && !result) {
    return (
      <div className="rounded-2xl bg-card/40 p-6 text-center text-sm text-muted-foreground/70">{error}</div>
    );
  }
  if (!result) return null;

  const { summary, counts, indicators } = result;
  const total = counts.bullish + counts.bearish + counts.neutral;
  const summaryTone =
    summary.includes('Bullish') ? 'text-gain' :
    summary.includes('Bearish') ? 'text-loss' : 'text-muted-foreground';

  return (
    <div className="space-y-5">
      <div className="rounded-2xl bg-card/40 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Gauge className="w-4 h-4 text-primary" />
            <p className="text-[10px] font-bold text-muted-foreground/60 uppercase tracking-wider">Technical Bias</p>
          </div>
          <span className={cn('text-sm font-black', summaryTone)}>{summary}</span>
        </div>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-gain/10 p-2.5">
            <p className="text-[10px] font-bold text-gain/80 uppercase tracking-wider">Bullish</p>
            <p className="text-lg font-black text-gain">{counts.bullish}</p>
          </div>
          <div className="rounded-xl bg-muted/20 p-2.5">
            <p className="text-[10px] font-bold text-muted-foreground/70 uppercase tracking-wider">Neutral</p>
            <p className="text-lg font-black text-foreground">{counts.neutral}</p>
          </div>
          <div className="rounded-xl bg-loss/10 p-2.5">
            <p className="text-[10px] font-bold text-loss/80 uppercase tracking-wider">Bearish</p>
            <p className="text-lg font-black text-loss">{counts.bearish}</p>
          </div>
        </div>
        {total > 0 && (
          <div className="h-1.5 rounded-full overflow-hidden bg-muted/20 flex">
            <span className="bg-gain" style={{ width: `${(counts.bullish / total) * 100}%` }} />
            <span className="bg-muted-foreground/30" style={{ width: `${(counts.neutral / total) * 100}%` }} />
            <span className="bg-loss" style={{ width: `${(counts.bearish / total) * 100}%` }} />
          </div>
        )}
        <p className="text-[10px] text-muted-foreground/50 leading-snug">
          Observational bias derived from classical indicators. Not investment advice.
        </p>
      </div>

      {adSlot}

      <div>
        <p className="text-xs font-bold text-foreground/70 uppercase tracking-wider mb-3 px-1">Indicators</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {indicators.map((ind) => (
            <div key={ind.name} className="rounded-2xl bg-card/40 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Activity className="w-3 h-3 text-muted-foreground/40 shrink-0" />
                  <p className="text-[11px] font-bold text-foreground/85 truncate">{ind.name}</p>
                </div>
                <SignalBadge signal={ind.signal} />
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <p className="font-mono text-lg font-black text-foreground">
                  {ind.value != null ? ind.value.toFixed(2) : '—'}
                </p>
              </div>
              <p className="text-[10px] text-muted-foreground/60 leading-snug">{ind.reason}</p>
            </div>
          ))}
        </div>
      </div>

      {pivots && (
        <div>
          <p className="text-xs font-bold text-foreground/70 uppercase tracking-wider mb-3 px-1">Support & Resistance</p>
          <div className="rounded-2xl bg-card/40 p-4 space-y-2">
            {[
              { label: 'Resistance 2', value: pivots.r2, tone: 'text-loss' },
              { label: 'Resistance 1', value: pivots.r1, tone: 'text-loss/80' },
              { label: 'Pivot', value: pivots.p, tone: 'text-foreground' },
              { label: 'Support 1', value: pivots.s1, tone: 'text-gain/80' },
              { label: 'Support 2', value: pivots.s2, tone: 'text-gain' },
            ].map((row) => (
              <div key={row.label} className="flex items-center justify-between py-1.5 border-b border-border/10 last:border-b-0">
                <span className="text-[11px] font-semibold text-muted-foreground/70 uppercase tracking-wider">{row.label}</span>
                <span className={cn('font-mono text-sm font-bold', row.tone)}>{formatPrice(row.value, 'USD')}</span>
              </div>
            ))}
          </div>
          <p className="mt-2 px-1 text-[10px] text-muted-foreground/50">
            Classic floor pivots computed from the last completed session.
          </p>
        </div>
      )}
    </div>
  );
}
