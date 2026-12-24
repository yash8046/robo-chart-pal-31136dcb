import { useEffect, useMemo, useState } from 'react';
import { Layers, TrendingUp, TrendingDown, Minus, ChevronDown, ChevronUp, Info, RefreshCw, Sparkles } from 'lucide-react';
import { fetchKlines } from '@/lib/binanceApi';
import { generateTechnicalSummary, type TechnicalSummaryResult } from '@/lib/technicalSummaryEngine';
import { filterTimeframesByConviction } from '@/lib/analysis/marketRegimeClassifier';
import type { OHLCV } from '@/lib/technicalIndicators';

type TFKey = '5m' | '15m' | '30m' | '1h' | '2h' | '4h' | '12h' | '1d' | '3d' | '1w' | '1M';

interface TFRow {
  key: TFKey;
  label: string;
  horizon: string;
  audience: string;
}

// Crypto markets trade 24/7 — no session banner. Binance-supported intervals only.
const TIMEFRAMES: TFRow[] = [
  { key: '5m',  label: '5 min',  horizon: 'Scalp',      audience: 'Scalpers · minutes-long trades' },
  { key: '15m', label: '15 min', horizon: 'Intraday',   audience: 'Scalpers · same-day trades' },
  { key: '30m', label: '30 min', horizon: 'Intraday',   audience: 'Intraday traders · same-day setups' },
  { key: '1h',  label: '1 hour', horizon: 'Short-term', audience: 'Day traders · 1–3 day holds' },
  { key: '2h',  label: '2 hour', horizon: 'Short-term', audience: 'Day/swing traders · 2–5 day holds' },
  { key: '4h',  label: '4 hour', horizon: 'Swing',      audience: 'Swing traders · 1–2 week holds' },
  { key: '12h', label: '12 hour',horizon: 'Swing',      audience: 'Swing traders · multi-day holds' },
  { key: '1d',  label: 'Daily',  horizon: 'Positional', audience: 'Positional traders · weeks to months' },
  { key: '3d',  label: '3 Day',  horizon: 'Positional', audience: 'Positional holders · multi-week view' },
  { key: '1w',  label: 'Weekly', horizon: 'Long-term',  audience: 'Long-term holders · months to years' },
  { key: '1M',  label: 'Monthly',horizon: 'Macro',      audience: 'Investors · multi-month structural view' },
];

const biasColor = {
  Bullish:  { text: 'text-gain',    glow: 'hsl(142 71% 45%)', dot: 'bg-gain'    },
  Bearish:  { text: 'text-loss',    glow: 'hsl(0 72% 51%)',   dot: 'bg-loss'    },
  Neutral:  { text: 'text-warning', glow: 'hsl(38 92% 50%)',  dot: 'bg-warning' },
} as const;

type Bias = 'Bullish' | 'Bearish' | 'Neutral';

function summaryToBias(s: TechnicalSummaryResult['summary']): Bias {
  if (s === 'Strongly Bullish' || s === 'Bullish') return 'Bullish';
  if (s === 'Strongly Bearish' || s === 'Bearish') return 'Bearish';
  return 'Neutral';
}

interface TFResult {
  key: TFKey;
  loading: boolean;
  bias?: Bias;
  summary?: TechnicalSummaryResult['summary'];
  counts?: { bullish: number; bearish: number; neutral: number };
  error?: string;
}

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

export default function CryptoMultiTimeframeAnalysis({
  symbol,
  currentTimeframe,
}: {
  symbol: string;
  currentTimeframe?: string;
}) {
  const [rows, setRows] = useState<TFResult[]>(TIMEFRAMES.map(t => ({ key: t.key, loading: true })));
  const [showGuide, setShowGuide] = useState(false);
  const [showAllTfs, setShowAllTfs] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setRows(TIMEFRAMES.map(t => ({ key: t.key, loading: true })));

    // Throttled pool — Android WebView OOM-crashes if all timeframes
    // fetch + run heavy indicator math concurrently.
    const POOL_SIZE = 2;
    const queue = [...TIMEFRAMES];

    const runOne = async (tf: TFRow) => {
      try {
        const klines = await fetchKlines(symbol, tf.key, 250);
        if (cancelled) return;
        if (!klines || klines.length < 50) {
          setRows(prev => prev.map(r => r.key === tf.key ? { ...r, loading: false, error: 'Not enough data' } : r));
          return;
        }
        const candles: OHLCV[] = klines.map(c => ({
          time: c.time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume,
        }));
        await new Promise(r => setTimeout(r, 0));
        if (cancelled) return;
        const summary = generateTechnicalSummary(candles);
        if (cancelled) return;
        if (!summary) {
          setRows(prev => prev.map(r => r.key === tf.key ? { ...r, loading: false, error: 'Unavailable' } : r));
          return;
        }
        setRows(prev => prev.map(r => r.key === tf.key ? {
          ...r,
          loading: false,
          summary: summary.summary,
          bias: summaryToBias(summary.summary),
          counts: summary.counts,
        } : r));
      } catch {
        if (cancelled) return;
        setRows(prev => prev.map(r => r.key === tf.key ? { ...r, loading: false, error: 'Failed' } : r));
      }
    };

    const worker = async () => {
      while (!cancelled && queue.length) {
        const tf = queue.shift();
        if (!tf) return;
        await runOne(tf);
        await new Promise(r => setTimeout(r, 60));
      }
    };

    for (let i = 0; i < POOL_SIZE; i++) worker();

    return () => { cancelled = true; };
  }, [symbol]);

  const consensus = useMemo(() => {
    const ready = rows.filter(r => r.bias);
    if (!ready.length) return null;
    const score = ready.reduce((s, r) => s + (r.bias === 'Bullish' ? 1 : r.bias === 'Bearish' ? -1 : 0), 0);
    const ratio = score / ready.length;
    let label: string;
    let bias: Bias;
    if (ratio >= 0.6) { label = 'Aligned Bullish'; bias = 'Bullish'; }
    else if (ratio >= 0.2) { label = 'Tilting Bullish'; bias = 'Bullish'; }
    else if (ratio <= -0.6) { label = 'Aligned Bearish'; bias = 'Bearish'; }
    else if (ratio <= -0.2) { label = 'Tilting Bearish'; bias = 'Bearish'; }
    else { label = 'Mixed / Conflicting'; bias = 'Neutral'; }
    return { label, bias, ratio };
  }, [rows]);

  const consensusColor = consensus ? biasColor[consensus.bias] : biasColor.Neutral;

  // Adaptive timeframe filter — keeps panel to 3..6 strongest-signal TFs.
  const { displayedTfs, strongestKey, allReadyCount } = useMemo(() => {
    const ready = TIMEFRAMES
      .map(tf => ({ tf, row: rows.find(r => r.key === tf.key) }))
      .filter(x => x.row && x.row.counts);
    if (!ready.length) return { displayedTfs: TIMEFRAMES, strongestKey: null as TFKey | null, allReadyCount: 0 };
    const filtered = filterTimeframesByConviction(
      ready.map(x => ({
        item: x.tf,
        bullCount: x.row!.counts!.bullish,
        bearCount: x.row!.counts!.bearish,
      })),
      { min: 3, max: 6, threshold: 0.5 },
    );
    return {
      displayedTfs: filtered.selected,
      strongestKey: filtered.selected[filtered.strongestIndex]?.key ?? null,
      allReadyCount: ready.length,
    };
  }, [rows]);
  const tfsToRender = showAllTfs ? TIMEFRAMES : displayedTfs;


  return (
    <GlassCard className="p-4 space-y-3" glow={consensus ? consensusColor.glow : undefined}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center">
            <Layers className="w-3.5 h-3.5 text-primary" />
          </div>
          <span className="text-[12px] font-bold text-foreground tracking-tight">Multi-Timeframe Analysis</span>
        </div>
        {consensus && (
          <span
            className={`text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded-full ${consensusColor.text}`}
            style={{
              background: `${consensusColor.glow}14`,
              border: `1px solid ${consensusColor.glow}33`,
            }}
          >
            {consensus.label}
          </span>
        )}
      </div>

      {allReadyCount > 0 && (
        <div className="flex items-center justify-between px-1 text-[10px] text-muted-foreground/80">
          <span>
            Showing <span className="text-foreground/90 font-semibold">{tfsToRender.length}</span> of {TIMEFRAMES.length} timeframes
            {!showAllTfs && ' — filtered to strongest signal/agreement'}
          </span>
          <button
            onClick={() => setShowAllTfs(s => !s)}
            className="text-[10px] font-semibold text-primary hover:underline active:scale-95"
          >
            {showAllTfs ? 'Show filtered' : `Show all ${TIMEFRAMES.length}`}
          </button>
        </div>
      )}

      <div className="space-y-1.5">
        {tfsToRender.map((tf) => {
          const row = rows.find(r => r.key === tf.key)!;
          const isCurrent = currentTimeframe?.toLowerCase() === tf.key.toLowerCase();
          const isStrongest = !showAllTfs && tf.key === strongestKey;
          const color = row.bias ? biasColor[row.bias] : biasColor.Neutral;
          const Icon = row.bias === 'Bullish' ? TrendingUp : row.bias === 'Bearish' ? TrendingDown : Minus;

          return (
            <div
              key={tf.key}
              className="flex items-center gap-2.5 px-3 py-2 rounded-xl"
              style={{
                background: isCurrent ? 'hsl(var(--primary) / 0.06)' : 'hsl(0 0% 100% / 0.025)',
                border: isCurrent ? '1px solid hsl(var(--primary) / 0.25)' : '1px solid hsl(0 0% 100% / 0.04)',
              }}
            >
              <div className="flex-shrink-0 w-12">
                <div className="text-[11px] font-bold text-foreground">{tf.key}</div>
                <div className="text-[10px] text-muted-foreground/60 uppercase tracking-wider">{tf.horizon}</div>
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <div className="text-[10px] text-muted-foreground/70 leading-tight truncate">
                    {tf.audience}
                  </div>
                  {isStrongest && (
                    <span className="flex-shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-primary/15 border border-primary/30 text-[10px] font-bold text-primary uppercase tracking-wider">
                      <Sparkles className="w-2 h-2" /> Strongest
                    </span>
                  )}
                </div>
              </div>

              {row.loading ? (
                <RefreshCw className="w-3 h-3 text-muted-foreground/40 animate-spin" />
              ) : row.error ? (
                <span className="text-[10px] text-muted-foreground/50">{row.error}</span>
              ) : (
                <div className="flex items-center gap-1.5 flex-shrink-0">
                  {row.counts && (
                    <span className="text-[10px] font-mono text-muted-foreground/60">
                      {row.counts.bullish}/{row.counts.bearish}
                    </span>
                  )}
                  <div
                    className="flex items-center gap-1 px-2 py-0.5 rounded-full"
                    style={{
                      background: `${color.glow}1a`,
                      border: `1px solid ${color.glow}33`,
                    }}
                  >
                    <Icon className={`w-2.5 h-2.5 ${color.text}`} />
                    <span className={`text-[10px] font-bold ${color.text}`}>{row.summary}</span>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>


      <button
        onClick={() => setShowGuide(s => !s)}
        className="flex items-center justify-between w-full px-3 py-2 rounded-xl bg-foreground/[0.03] hover:bg-foreground/[0.06] transition-all text-[10px] text-muted-foreground active:scale-[0.98]"
      >
        <span className="flex items-center gap-1.5 font-semibold">
          <Info className="w-3 h-3" />
          Which timeframe fits my style?
        </span>
        {showGuide ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
      </button>

      {showGuide && (
        <div className="space-y-2 animate-in fade-in slide-in-from-top-2 duration-300">
          {TIMEFRAMES.map((tf) => (
            <div key={tf.key} className="flex items-start gap-2.5 px-3 py-2 rounded-xl bg-foreground/[0.025]">
              <div className="flex-shrink-0 w-12">
                <div className="text-[10px] font-bold text-foreground">{tf.key}</div>
                <div className="text-[10px] text-muted-foreground/60 uppercase tracking-wider">{tf.horizon}</div>
              </div>
              <p className="text-[10px] text-foreground/75 leading-relaxed flex-1">
                {tfDescription(tf.key)}
              </p>
            </div>
          ))}

          <div className="px-3 py-2 rounded-xl bg-primary/[0.06] border border-primary/15">
            <p className="text-[10px] text-foreground/80 leading-relaxed">
              <span className="font-bold text-primary">Pro tip:</span> Crypto trades 24/7, so timeframe alignment matters more than session timing.
              Strong setups usually show alignment across 2–3 timeframes. Use a higher TF for bias, a lower one for timing.
            </p>
          </div>
        </div>
      )}

      <p className="text-[10px] text-muted-foreground/50 leading-relaxed pt-1">
        Observational only — derived from indicator aggregates per timeframe. Not financial advice.
      </p>
    </GlassCard>
  );
}

function tfDescription(key: TFKey): string {
  switch (key) {
    case '15m': return 'Captures intraday noise and momentum bursts. Best for scalpers and very short-term trades. High signal turnover and lower per-trade conviction.';
    case '1h':  return 'Short-term momentum and intraday structure. Suited for active day traders holding from a few hours up to 1–3 days.';
    case '4h':  return 'Classic swing-trading horizon. Filters out intraday noise while still reacting to multi-day shifts. Useful for trades held roughly 1–2 weeks.';
    case '1d':  return 'Reflects daily trend, on-chain flow and key support/resistance. Ideal for positional traders and core directional bias over weeks to months.';
    case '1w':  return 'Long-term structural trend and macro context. Best for HODLers making decisions over months to years. Highest signal reliability.';
    case '1M':  return 'Monthly view captures multi-quarter momentum and full crypto-cycle phases. Useful for macro regime assessment and long-horizon allocation.';
  }
}
