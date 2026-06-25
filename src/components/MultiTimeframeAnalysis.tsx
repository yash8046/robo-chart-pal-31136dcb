import { useEffect, useMemo, useState } from 'react';
import { Layers, TrendingUp, TrendingDown, Minus, ChevronDown, ChevronUp, Info, RefreshCw, CalendarClock, Sparkles } from 'lucide-react';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { generateTechnicalSummary, type TechnicalSummaryResult } from '@/lib/technicalSummaryEngine';
import { filterTimeframesByConviction } from '@/lib/analysis/marketRegimeClassifier';
import type { OHLCV } from '@/lib/technicalIndicators';

type TFKey = '5m' | '15m' | '30m' | '1H' | '2H' | '4H' | '1D' | '1W' | '1M' | '3M' | '6M' | '1Y';

interface TFRow {
  key: TFKey;
  label: string;
  horizon: string;
  audience: string;
}

const TIMEFRAMES: TFRow[] = [
  { key: '5m',  label: '5 min',  horizon: 'Scalp',     audience: 'Scalpers · minutes-long trades' },
  { key: '15m', label: '15 min', horizon: 'Intraday',  audience: 'Scalpers · same-day trades' },
  { key: '30m', label: '30 min', horizon: 'Intraday',  audience: 'Intraday traders · same-day setups' },
  { key: '1H',  label: '1 hour', horizon: 'Short-term',audience: 'Day traders · 1–3 day holds' },
  { key: '2H',  label: '2 hour', horizon: 'Short-term',audience: 'Day/swing traders · 2–5 day holds' },
  { key: '4H',  label: '4 hour', horizon: 'Swing',     audience: 'Swing traders · 1–2 week holds' },
  { key: '1D',  label: 'Daily',  horizon: 'Positional',audience: 'Positional traders · weeks to months' },
  { key: '1W',  label: 'Weekly', horizon: 'Long-term', audience: 'Long-term investors · months to years' },
  { key: '1M',  label: '1 Month',horizon: 'Macro',     audience: 'Investors · multi-month to 1 year' },
  { key: '3M',  label: '3 Month',horizon: 'Macro',     audience: 'Investors · quarterly trend view' },
  { key: '6M',  label: '6 Month',horizon: 'Macro',     audience: 'Investors · semi-annual outlook' },
  { key: '1Y',  label: '1 Year', horizon: 'Macro',     audience: 'Investors · yearly structural view' },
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

type SessionState = {
  isOpen: boolean;
  reason: 'open' | 'weekend' | 'after-hours' | 'pre-market';
  nextSessionLabel: string; // e.g. "Monday"
  daysUntilNext: number;
  bannerText: string;
};

function getMarketSession(region: 'IN' | 'US'): SessionState {
  const now = new Date();
  // Convert to market local time
  const tz = region === 'IN' ? 'Asia/Kolkata' : 'America/New_York';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(now);
  const wd = parts.find(p => p.type === 'weekday')?.value || 'Mon';
  const hour = parseInt(parts.find(p => p.type === 'hour')?.value || '0', 10);
  const minute = parseInt(parts.find(p => p.type === 'minute')?.value || '0', 10);
  const mins = hour * 60 + minute;
  const dayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const dow = dayMap[wd] ?? now.getDay();

  // Market hours (local)
  const open = region === 'IN' ? 9 * 60 + 15 : 9 * 60 + 30;   // 9:15 IST or 9:30 ET
  const close = region === 'IN' ? 15 * 60 + 30 : 16 * 60;     // 15:30 IST or 16:00 ET

  const isWeekend = dow === 0 || dow === 6;
  let isOpen = false;
  let reason: SessionState['reason'] = 'after-hours';
  if (isWeekend) reason = 'weekend';
  else if (mins < open) reason = 'pre-market';
  else if (mins >= open && mins < close) { isOpen = true; reason = 'open'; }
  else reason = 'after-hours';

  // Days until next trading session (Mon–Fri)
  let daysUntilNext = 0;
  if (!isOpen) {
    if (reason === 'after-hours') daysUntilNext = dow === 5 ? 3 : 1;
    else if (reason === 'pre-market') daysUntilNext = 0;
    else if (dow === 6) daysUntilNext = 2; // Sat -> Mon
    else if (dow === 0) daysUntilNext = 1; // Sun -> Mon
  }
  const nextDow = (dow + (daysUntilNext || 0)) % 7;
  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const nextSessionLabel = daysUntilNext === 0 && reason === 'pre-market' ? 'later today' : dayNames[nextDow];

  let bannerText = '';
  if (reason === 'weekend') {
    bannerText = `Market is closed for the weekend. Intraday timeframes (15m · 1H · 4H) reflect Friday's last session — ${nextSessionLabel}'s open can gap or reverse on fresh news. Treat short-timeframe bias as stale until the bell.`;
  } else if (reason === 'after-hours') {
    bannerText = `Market is closed for the day. Intraday timeframes may not reflect overnight news; ${nextSessionLabel}'s open could differ.`;
  } else if (reason === 'pre-market') {
    bannerText = `Pre-market hours. Intraday timeframes show the previous session — wait for the open for fresh intraday structure.`;
  }

  return { isOpen, reason, nextSessionLabel, daysUntilNext, bannerText };
}

const INTRADAY_KEYS: TFKey[] = ['5m', '15m', '30m', '1H', '2H', '4H'];

export default function MultiTimeframeAnalysis({
  symbol,
  marketRegion,
  currentTimeframe,
}: {
  symbol: string;
  marketRegion: 'IN' | 'US';
  currentTimeframe?: string;
}) {
  const [rows, setRows] = useState<TFResult[]>(TIMEFRAMES.map(t => ({ key: t.key, loading: true })));
  const [showGuide, setShowGuide] = useState(false);
  const [showAllTfs, setShowAllTfs] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setRows(TIMEFRAMES.map(t => ({ key: t.key, loading: true })));

    // Throttled pool — Android WebView OOM-crashes if all 9 timeframes
    // fetch + run heavy indicator math concurrently. Process 2 at a time
    // and yield to the event loop between batches so the renderer can GC.
    const POOL_SIZE = 2;
    const queue = [...TIMEFRAMES];

    const runOne = async (tf: TFRow) => {
      try {
        const data = await fetchYahooFinanceData(symbol, tf.key, false, marketRegion);
        if (cancelled) return;
        if (!data.candles || data.candles.length < 50) {
          setRows(prev => prev.map(r => r.key === tf.key ? { ...r, loading: false, error: 'Not enough data' } : r));
          return;
        }
        const candles: OHLCV[] = data.candles.map(c => ({
          time: c.time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume,
        }));
        // Yield before CPU-heavy compute so we don't block the UI thread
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
        // Small gap between tasks → lets WebView reclaim memory
        await new Promise(r => setTimeout(r, 60));
      }
    };

    for (let i = 0; i < POOL_SIZE; i++) worker();

    return () => { cancelled = true; };
  }, [symbol, marketRegion]);

  // Consensus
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
  const session = useMemo(() => getMarketSession(marketRegion), [marketRegion]);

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
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center">
            <Layers className="w-3.5 h-3.5 text-primary" />
          </div>
          <span className="text-[12px] font-bold text-foreground tracking-tight">Multi-Timeframe Analysis</span>
        </div>
        {consensus && (
          <span
            className={`text-[9px] font-bold uppercase tracking-wider px-2 py-1 rounded-full ${consensusColor.text}`}
            style={{
              background: `${consensusColor.glow}14`,
              border: `1px solid ${consensusColor.glow}33`,
            }}
          >
            {consensus.label}
          </span>
        )}
      </div>

      {/* Market session banner */}
      {!session.isOpen && session.bannerText && (
        <div
          className="flex items-start gap-2 px-3 py-2 rounded-xl"
          style={{
            background: 'hsl(38 92% 50% / 0.08)',
            border: '1px solid hsl(38 92% 50% / 0.22)',
          }}
        >
          <CalendarClock className="w-3.5 h-3.5 text-warning flex-shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <div className="text-[10px] font-bold text-warning uppercase tracking-wider mb-0.5">
              {session.reason === 'weekend' ? 'Weekend · Market Closed'
                : session.reason === 'after-hours' ? 'After Hours · Market Closed'
                : 'Pre-Market'}
            </div>
            <p className="text-[9px] text-foreground/75 leading-relaxed">{session.bannerText}</p>
          </div>
        </div>
      )}

      {/* Adaptive filter caption */}
      {allReadyCount > 0 && (
        <div className="flex items-center justify-between px-1 text-[9px] text-muted-foreground/80">
          <span>
            Showing <span className="text-foreground/90 font-semibold">{tfsToRender.length}</span> of {TIMEFRAMES.length} timeframes
            {!showAllTfs && ' — filtered to strongest signal/agreement'}
          </span>
          <button
            onClick={() => setShowAllTfs(s => !s)}
            className="text-[9px] font-semibold text-primary hover:underline active:scale-95"
          >
            {showAllTfs ? 'Show filtered' : `Show all ${TIMEFRAMES.length}`}
          </button>
        </div>
      )}

      {/* Timeframe rows */}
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
                <div className="text-[8px] text-muted-foreground/60 uppercase tracking-wider">{tf.horizon}</div>
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <div className="text-[9px] text-muted-foreground/70 leading-tight truncate">
                    {tf.audience}
                  </div>
                  {isStrongest && (
                    <span className="flex-shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-primary/15 border border-primary/30 text-[7px] font-bold text-primary uppercase tracking-wider">
                      <Sparkles className="w-2 h-2" /> Strongest
                    </span>
                  )}
                </div>
                {!session.isOpen && INTRADAY_KEYS.includes(tf.key) && (
                  <div className="text-[8px] text-warning/80 font-semibold mt-0.5">
                    May shift at {session.nextSessionLabel}'s open
                  </div>
                )}
              </div>

              {row.loading ? (
                <RefreshCw className="w-3 h-3 text-muted-foreground/40 animate-spin" />
              ) : row.error ? (
                <span className="text-[9px] text-muted-foreground/50">{row.error}</span>
              ) : (
                <div className="flex items-center gap-1.5 flex-shrink-0">
                  {row.counts && (
                    <span className="text-[8px] font-mono text-muted-foreground/60">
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
                    <span className={`text-[9px] font-bold ${color.text}`}>{row.summary}</span>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>


      {/* Guide toggle */}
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
                <div className="text-[8px] text-muted-foreground/60 uppercase tracking-wider">{tf.horizon}</div>
              </div>
              <p className="text-[9px] text-foreground/75 leading-relaxed flex-1">
                {tfDescription(tf.key)}
              </p>
            </div>
          ))}

          <div className="px-3 py-2 rounded-xl bg-primary/[0.06] border border-primary/15">
            <p className="text-[9px] text-foreground/80 leading-relaxed">
              <span className="font-bold text-primary">Pro tip:</span> Strong setups usually show alignment across at
              least 2–3 timeframes. Use a higher timeframe to define the underlying bias, then a lower one for timing.
              Conflicting timeframes signal indecision — wait for clarity.
            </p>
          </div>
        </div>
      )}

      <p className="text-[8px] text-muted-foreground/50 leading-relaxed pt-1">
        Observational only — derived from indicator aggregates per timeframe. Not financial advice.
      </p>
    </GlassCard>
  );
}

function tfDescription(key: TFKey): string {
  switch (key) {
    case '15m': return 'Captures intraday noise and momentum bursts. Best for scalpers and very short-term trades closed the same session. High signal turnover and lower per-trade conviction.';
    case '1H':  return 'Short-term momentum and intraday structure. Suited for active day traders holding from a few hours up to 1–3 days. Balances responsiveness with reduced noise vs. 15m.';
    case '4H':  return 'Classic swing-trading horizon. Filters out intraday noise while still reacting to multi-day shifts. Useful for trades held roughly 1–2 weeks.';
    case '1D':  return 'Reflects institutional flow, daily trend and key support/resistance. Ideal for positional traders and core directional bias over weeks to a few months.';
    case '1W':  return 'Long-term structural trend and macro context. Best for investors making decisions over months to years. Slow to react but highest signal reliability.';
    case '1M':  return 'Monthly view captures multi-quarter momentum and seasonal patterns. Useful for medium-term portfolio rotation and assessing 3–12 month trend health.';
    case '3M':  return 'Quarterly aggregation smooths monthly volatility and reveals macro regime shifts. Best for strategic allocation and identifying yearly trend arcs.';
    case '6M':  return 'Semi-annual perspective filters short-term cycles and highlights major trend inflections. Ideal for long-horizon investors and macro trend validation.';
    case '1Y':  return 'Yearly candles reveal multi-year structural trends and secular bull/bear phases. Highest signal stability for core portfolio decisions and generational allocation views.';
  }
}
