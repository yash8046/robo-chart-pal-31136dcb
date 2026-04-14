import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useRewardedAd } from '@/hooks/useRewardedAd';
import LowCreditsPopup from '@/components/LowCreditsPopup';
import CreditConfirmPopup from '@/components/CreditConfirmPopup';
import { createChart, LineSeries, type IChartApi } from 'lightweight-charts';
import TopBar from '@/components/TopBar';
import { fetchKlines } from '@/lib/binanceApi';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { type OHLCV, type BacktestResult, type BacktestConfig, runBacktest } from '@/lib/technicalIndicators';
import { CRYPTO_PAIRS } from '@/stores/cryptoStore';
import { supabase } from '@/integrations/supabase/client';
import {
  type StrategyDefinition, type StrategyResult, type RuleCondition,
  type IndicatorConfig, type IndicatorType, type ConditionSource, type ConditionOperator,
  DEFAULT_INDICATOR_PARAMS, STRATEGY_TEMPLATES,
  runCustomStrategy, exportTradesCSV,
} from '@/lib/strategyEngine';
import {
  BarChart3, TrendingUp, TrendingDown, AlertTriangle, Play, Settings,
  ChevronDown, ChevronRight, Info, Search, X, Plus, Save, Trash2,
  Maximize2, Minimize2, Download, Layers, Target, Film, Copy, RefreshCw, Wifi,
} from 'lucide-react';
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from '@/components/ui/accordion';
import { AppSelect, type AppSelectOption } from '@/components/ui/app-select';
import { Capacitor } from '@capacitor/core';
import { useIsMobile } from '@/hooks/use-mobile';

interface StockOption { symbol: string; name: string; yahoo_symbol: string; }

interface StrategyPreset {
  id: string;
  name: string;
  description: string;
  config: Partial<BacktestConfig>;
  isCustom?: boolean;
}

const BUILTIN_PRESETS: StrategyPreset[] = [
  { id: 'default', name: 'AI Ensemble', description: 'RSI + MACD + Bollinger + ADX combined signals', config: {} },
  { id: 'trend_follow', name: 'Trend Following', description: 'SMA crossover with ADX filter for strong trends', config: { minConfidence: 0.6, stopLossATRMultiplier: 2.5, takeProfitATRMultiplier: 5, maxRiskPerTrade: 0.02 } },
  { id: 'mean_revert', name: 'Mean Reversion', description: 'RSI oversold/overbought + Bollinger Band bounce', config: { minConfidence: 0.5, stopLossATRMultiplier: 1.5, takeProfitATRMultiplier: 3, maxRiskPerTrade: 0.015 } },
  { id: 'momentum', name: 'Momentum', description: 'MACD histogram + volume surge breakout', config: { minConfidence: 0.55, stopLossATRMultiplier: 2, takeProfitATRMultiplier: 4.5, maxRiskPerTrade: 0.025 } },
  { id: 'conservative', name: 'Conservative', description: 'High confidence only, tight stops, 1% risk/trade', config: { minConfidence: 0.7, stopLossATRMultiplier: 1.5, takeProfitATRMultiplier: 3, maxRiskPerTrade: 0.01 } },
  { id: 'aggressive', name: 'Aggressive', description: 'Lower confidence threshold, wider targets, 3% risk', config: { minConfidence: 0.45, stopLossATRMultiplier: 1.5, takeProfitATRMultiplier: 6, maxRiskPerTrade: 0.03 } },
  { id: 'scalper', name: 'Scalper', description: 'Tight stops & targets for quick trades, low commission', config: { minConfidence: 0.5, stopLossATRMultiplier: 1, takeProfitATRMultiplier: 2, maxRiskPerTrade: 0.01, commissionPct: 0.0005 } },
];

function loadCustomPresets(): StrategyPreset[] {
  try {
    const stored = localStorage.getItem('custom_backtest_presets');
    return stored ? JSON.parse(stored) : [];
  } catch { return []; }
}
function saveCustomPresets(presets: StrategyPreset[]) {
  localStorage.setItem('custom_backtest_presets', JSON.stringify(presets));
}

// ============ Shared Sub-Components ============

function MetricCard({ label, value, sub, positive }: { label: string; value: string; sub?: string; positive?: boolean }) {
  return (
    <div className="bg-card rounded-lg border border-border p-2.5 sm:p-3">
      <div className="text-[10px] text-muted-foreground mb-0.5">{label}</div>
      <div className={`font-mono text-xs sm:text-sm font-bold ${positive === undefined ? 'text-foreground' : positive ? 'text-gain' : 'text-loss'}`}>{value}</div>
      {sub && <div className="text-[9px] text-muted-foreground mt-0.5">{sub}</div>}
    </div>
  );
}

function EquityChart({ result, fullscreen, onToggleFullscreen }: { result: BacktestResult; fullscreen?: boolean; onToggleFullscreen?: () => void }) {
  const chartRef = useRef<HTMLDivElement>(null);
  const chartInstance = useRef<IChartApi | null>(null);
  const seriesInstance = useRef<any>(null);
  const vMargins = useRef({ top: 0.2, bottom: 0.2 });
  const dataRef = useRef<any[]>([]);

  const zoomRange = (factor: number) => {
    const chart = chartInstance.current;
    if (!chart) return;
    const range = chart.timeScale().getVisibleLogicalRange();
    if (!range) return;
    const center = (range.from + range.to) / 2;
    const halfSpan = Math.max(10, (range.to - range.from) * factor);
    chart.timeScale().setVisibleLogicalRange({ from: center - halfSpan, to: center + halfSpan });
  };

  useEffect(() => {
    if (!chartRef.current || result.equityCurve.length === 0) return;
    if (chartInstance.current) { chartInstance.current.remove(); chartInstance.current = null; }

    const container = chartRef.current;
    const chart = createChart(container, {
      width: container.clientWidth,
      height: container.clientHeight,
      layout: {
        background: { color: 'hsl(222, 47%, 5%)' },
        textColor: 'hsl(215, 15%, 50%)',
        fontFamily: '"JetBrains Mono", monospace',
        fontSize: 10,
      },
      grid: {
        vertLines: { color: 'hsl(222, 30%, 12%)' },
        horzLines: { color: 'hsl(222, 30%, 12%)' },
      },
      rightPriceScale: { borderColor: 'hsl(222, 30%, 18%)', autoScale: true },
      timeScale: { borderColor: 'hsl(222, 30%, 18%)', timeVisible: true, rightOffset: 5 },
      crosshair: { mode: 0 },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: true },
      handleScale: { mouseWheel: true, pinch: true, axisPressedMouseMove: { time: true, price: true }, axisDoubleClickReset: true },
    });

    const series = chart.addSeries(LineSeries, {
      color: result.totalReturn >= 0 ? 'hsl(142, 71%, 45%)' : 'hsl(0, 72%, 51%)',
      lineWidth: 2,
      priceLineVisible: false,
    });

    const maxPoints = 500;
    const step = Math.max(1, Math.floor(result.equityCurve.length / maxPoints));
    const data = result.equityCurve
      .filter((_, i) => i % step === 0)
      .map(e => ({ time: e.time as any, value: e.equity }));
    series.setData(data);
    dataRef.current = data;
    series.priceScale().applyOptions({ scaleMargins: vMargins.current });
    chart.timeScale().fitContent();
    chartInstance.current = chart;
    seriesInstance.current = series;

    const observer = new ResizeObserver(() => {
      if (container) chart.applyOptions({ width: container.clientWidth, height: container.clientHeight });
    });
    observer.observe(container);

    return () => { observer.disconnect(); chart.remove(); chartInstance.current = null; seriesInstance.current = null; };
  }, [result]);

  const zoomIn = () => zoomRange(0.25);
  const zoomOut = () => zoomRange(1);

  const zoomInVertical = () => {
    const chart = chartInstance.current;
    if (!chart) return;
    chart.priceScale('right').applyOptions({ autoScale: false });
    const curr = vMargins.current;
    vMargins.current = { top: Math.min(0.45, curr.top + 0.05), bottom: Math.min(0.45, curr.bottom + 0.05) };
    seriesInstance.current?.priceScale().applyOptions({ scaleMargins: vMargins.current });
  };

  const zoomOutVertical = () => {
    const chart = chartInstance.current;
    if (!chart) return;
    chart.priceScale('right').applyOptions({ autoScale: false });
    const curr = vMargins.current;
    vMargins.current = { top: Math.max(0, curr.top - 0.05), bottom: Math.max(0, curr.bottom - 0.05) };
    seriesInstance.current?.priceScale().applyOptions({ scaleMargins: vMargins.current });
  };

  const fitAll = () => {
    const chart = chartInstance.current;
    if (!chart) return;
    chart.priceScale('right').applyOptions({ autoScale: true });
    vMargins.current = { top: 0.2, bottom: 0.2 };
    seriesInstance.current?.priceScale().applyOptions({ scaleMargins: vMargins.current });
    if (dataRef.current.length > 0) {
      chart.timeScale().setVisibleLogicalRange({ from: -1, to: dataRef.current.length });
    }
    requestAnimationFrame(() => {
      chart.priceScale('right').applyOptions({ autoScale: true });
      seriesInstance.current?.priceScale().applyOptions({ scaleMargins: vMargins.current });
    });
  };

  const btnBase = fullscreen
    ? "px-3 py-2 text-sm font-mono bg-card/90 border border-border rounded-lg hover:bg-accent transition-colors text-foreground"
    : "px-2 py-1 text-xs font-mono bg-card/80 border border-border rounded hover:bg-accent transition-colors text-foreground";
  const btnSmall = fullscreen
    ? "px-2.5 py-1.5 text-xs font-mono bg-card/90 border border-border rounded-lg hover:bg-accent transition-colors text-foreground"
    : "px-1.5 py-1 text-[10px] font-mono bg-card/80 border border-border rounded hover:bg-accent transition-colors text-foreground";

  return (
    <div className="relative w-full h-full" style={{ minHeight: '200px' }}>
      <div ref={chartRef} className="w-full h-full touch-none" />
      <div className="absolute top-2 right-2 flex gap-1 z-10">
        <button onClick={zoomIn} className={btnBase} title="Zoom In">+</button>
        <button onClick={zoomOut} className={btnBase} title="Zoom Out">−</button>
        <button onClick={fitAll} className={btnBase} title="Fit entire chart">Fit</button>
        {onToggleFullscreen && (
          <button onClick={onToggleFullscreen} className={btnBase} title={fullscreen ? 'Exit Fullscreen' : 'Fullscreen'}>
            {fullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        )}
      </div>
      <div className="absolute top-2 left-2 flex flex-col gap-1 z-10">
        <button onClick={zoomInVertical} className={btnSmall} title="Zoom In (Vertical)">↕+</button>
        <button onClick={zoomOutVertical} className={btnSmall} title="Zoom Out (Vertical)">↕−</button>
      </div>
    </div>
  );
}

function LWChart({ data, color, label, height }: { data: { time: number; value: number }[]; color: string; label: string; height: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);

  useEffect(() => {
    if (!ref.current || data.length === 0) return;
    if (chartRef.current) { chartRef.current.remove(); chartRef.current = null; }

    const chart = createChart(ref.current, {
      width: ref.current.clientWidth,
      height: ref.current.clientHeight,
      layout: { background: { color: 'hsl(222, 47%, 5%)' }, textColor: 'hsl(215, 15%, 50%)', fontFamily: '"JetBrains Mono", monospace', fontSize: 10 },
      grid: { vertLines: { color: 'hsl(222, 30%, 12%)' }, horzLines: { color: 'hsl(222, 30%, 12%)' } },
      rightPriceScale: { borderColor: 'hsl(222, 30%, 18%)' },
      timeScale: { borderColor: 'hsl(222, 30%, 18%)', timeVisible: true, rightOffset: 5 },
      crosshair: { mode: 0 },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: true },
      handleScale: { mouseWheel: true, pinch: true },
    });

    const series = chart.addSeries(LineSeries, { color, lineWidth: 2, priceLineVisible: false });
    const step = Math.max(1, Math.floor(data.length / 500));
    const filtered = data.filter((_, i) => i % step === 0);

    const seen = new Set<number>();
    const dedupedData = filtered.filter(d => {
      if (seen.has(d.time)) return false;
      seen.add(d.time);
      return true;
    }).sort((a, b) => a.time - b.time).map(d => ({ time: d.time as any, value: d.value }));

    if (dedupedData.length > 0) {
      series.setData(dedupedData);
      chart.timeScale().fitContent();
    }
    chartRef.current = chart;

    const el = ref.current;
    const obs = new ResizeObserver(() => {
      if (el) chart.applyOptions({ width: el.clientWidth, height: el.clientHeight });
    });
    obs.observe(el);
    return () => { obs.disconnect(); chart.remove(); chartRef.current = null; };
  }, [data, color]);

  return (
    <div className="bg-card rounded-lg border border-border overflow-hidden">
      <div className="px-3 py-1.5 bg-panel-header border-b border-border flex items-center gap-2">
        <TrendingUp className="w-3 h-3 text-primary" />
        <span className="text-[11px] font-semibold text-foreground">{label}</span>
      </div>
      <div style={{ height }} ref={ref} className="w-full" />
    </div>
  );
}

function TradesTable({ trades }: { trades: BacktestResult['trades'] }) {
  return (
    <div className="overflow-auto max-h-64 scrollbar-thin">
      <table className="w-full text-[10px]">
        <thead className="sticky top-0 bg-card">
          <tr className="text-muted-foreground border-b border-border">
            <th className="text-left py-1.5 px-2">Side</th>
            <th className="text-right py-1.5 px-2">Entry</th>
            <th className="text-right py-1.5 px-2">Exit</th>
            <th className="text-right py-1.5 px-2 hidden sm:table-cell">Qty</th>
            <th className="text-right py-1.5 px-2">P&L</th>
            <th className="text-right py-1.5 px-2 hidden sm:table-cell">P&L %</th>
            <th className="text-right py-1.5 px-2 hidden md:table-cell">Conf</th>
          </tr>
        </thead>
        <tbody>
          {trades.map((t, i) => (
            <tr key={i} className="border-b border-border/50 hover:bg-accent/30">
              <td className={`py-1.5 px-2 font-semibold uppercase ${t.side === 'long' ? 'text-gain' : 'text-loss'}`}>{t.side}</td>
              <td className="py-1.5 px-2 text-right font-mono">{t.entryPrice.toFixed(2)}</td>
              <td className="py-1.5 px-2 text-right font-mono">{t.exitPrice.toFixed(2)}</td>
              <td className="py-1.5 px-2 text-right font-mono hidden sm:table-cell">{t.quantity}</td>
              <td className={`py-1.5 px-2 text-right font-mono font-semibold ${t.pnl >= 0 ? 'text-gain' : 'text-loss'}`}>
                {t.pnl >= 0 ? '+' : ''}{t.pnl.toFixed(2)}
              </td>
              <td className={`py-1.5 px-2 text-right font-mono hidden sm:table-cell ${t.pnlPct >= 0 ? 'text-gain' : 'text-loss'}`}>
                {t.pnlPct >= 0 ? '+' : ''}{t.pnlPct.toFixed(2)}%
              </td>
              <td className="py-1.5 px-2 text-right font-mono hidden md:table-cell">{(t.confidence * 100).toFixed(0)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function BacktestExplainer({ onClose }: { onClose: () => void }) {
  return (
    <div className="bg-card rounded-lg border border-border p-3 sm:p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Info className="w-4 h-4 text-primary" />
          <h3 className="text-sm font-semibold text-foreground">What is Backtesting?</h3>
        </div>
        <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X className="w-4 h-4" /></button>
      </div>
      <div className="space-y-2 text-xs text-muted-foreground leading-relaxed">
        <p><strong className="text-foreground">Backtesting</strong> simulates a trading strategy on <em>historical data</em> to see how it would have performed.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div className="p-2 rounded bg-secondary/50 border border-border">
            <span className="text-[10px] font-semibold text-foreground block mb-1">📊 How it works</span>
            <span className="text-[10px]">Replays past candles, generates buy/sell signals, and tracks simulated P&L.</span>
          </div>
          <div className="p-2 rounded bg-secondary/50 border border-border">
            <span className="text-[10px] font-semibold text-foreground block mb-1">📈 Key Metrics</span>
            <span className="text-[10px]"><b>Sharpe</b> (risk-adj return), <b>Win Rate</b>, <b>Max Drawdown</b>, <b>Profit Factor</b>.</span>
          </div>
        </div>
        <p className="text-[10px] text-warning border-l-2 border-warning/40 pl-2">⚠️ Past performance ≠ future results. Always paper trade first.</p>
      </div>
    </div>
  );
}

// ============ Strategy Builder Sub-Components ============

const SOURCES: { value: ConditionSource; label: string }[] = [
  { value: 'price', label: 'Price' },
  { value: 'ema1', label: 'EMA 1' },
  { value: 'ema2', label: 'EMA 2' },
  { value: 'sma1', label: 'SMA 1' },
  { value: 'sma2', label: 'SMA 2' },
  { value: 'rsi', label: 'RSI' },
  { value: 'macd_line', label: 'MACD Line' },
  { value: 'macd_signal', label: 'MACD Signal' },
  { value: 'macd_histogram', label: 'MACD Hist' },
  { value: 'bb_upper', label: 'BB Upper' },
  { value: 'bb_lower', label: 'BB Lower' },
  { value: 'bb_middle', label: 'BB Middle' },
  { value: 'value', label: 'Value' },
];

const OPERATORS: { value: ConditionOperator; label: string }[] = [
  { value: '>', label: '>' },
  { value: '<', label: '<' },
  { value: 'crosses_above', label: 'Crosses Above' },
  { value: 'crosses_below', label: 'Crosses Below' },
];

function ConditionRow({ condition, onChange, onRemove }: {
  condition: RuleCondition;
  onChange: (c: RuleCondition) => void;
  onRemove: () => void;
}) {
  const leftOptions = SOURCES.filter(s => s.value !== 'value').map(s => ({ value: s.value, label: s.label }));
  const opOptions = OPERATORS.map(o => ({ value: o.value, label: o.label }));
  const rightOptions = SOURCES.map(s => ({ value: s.value, label: s.label }));

  return (
    <div className="flex flex-wrap items-center gap-1 p-1.5 bg-secondary/50 rounded-md border border-border/50">
      <AppSelect mini value={condition.left} onChange={v => onChange({ ...condition, left: v as ConditionSource })} options={leftOptions} />
      <AppSelect mini value={condition.operator} onChange={v => onChange({ ...condition, operator: v as ConditionOperator })} options={opOptions} />
      <AppSelect mini value={condition.right} onChange={v => onChange({ ...condition, right: v as ConditionSource })} options={rightOptions} />
      {condition.right === 'value' && (
        <input type="number" value={condition.rightValue ?? 0}
          onChange={e => onChange({ ...condition, rightValue: Number(e.target.value) })}
          className="bg-background text-foreground text-[9px] font-mono px-1 py-0.5 rounded border border-border w-14" />
      )}
      <button onClick={onRemove} className="p-0.5 text-loss/60 hover:text-loss"><Trash2 className="w-3 h-3" /></button>
    </div>
  );
}

function IndicatorBadge({ config, onRemove }: { config: IndicatorConfig; onRemove: () => void }) {
  const params = Object.entries(config.params).map(([k, v]) => `${k}=${v}`).join(', ');
  return (
    <div className="flex items-center gap-1 px-1.5 py-0.5 bg-primary/10 text-primary rounded text-[9px] font-mono border border-primary/20">
      <Layers className="w-2.5 h-2.5" />
      <span>{config.type}({params})</span>
      <button onClick={onRemove} className="ml-0.5 text-primary/50 hover:text-loss"><Trash2 className="w-2.5 h-2.5" /></button>
    </div>
  );
}

// ============ Main Page ============

export default function BacktestPage() {
  const { gateWithAd: gatePresetBacktest, showLowCreditsPopup: showPresetPopup, showConfirmPopup: showPresetConfirm, handleConfirm: handlePresetConfirm, dismissConfirm: dismissPresetConfirm, handleWatchAd: handlePresetAd, dismissPopup: dismissPresetPopup, credits: presetCredits, creditCost: presetCost } = useRewardedAd('Preset Backtest', 1);
  const { gateWithAd: gateCustomBacktest, showLowCreditsPopup: showCustomPopup, showConfirmPopup: showCustomConfirm, handleConfirm: handleCustomConfirm, dismissConfirm: dismissCustomConfirm, handleWatchAd: handleCustomAd, dismissPopup: dismissCustomPopup, credits: customCredits, creditCost: customCost } = useRewardedAd('Custom Backtest', 2);
  const isMobile = useIsMobile();
  const [mode, setMode] = useState<'preset' | 'custom'>('preset');

  // ---- Preset mode state ----
  const [assetType, setAssetType] = useState<'crypto' | 'stock'>('stock');
  const [presetSymbol, setPresetSymbol] = useState('NIFTY 50');
  const [presetInterval, setPresetInterval] = useState('1d');
  const [presetRunning, setPresetRunning] = useState(false);
  const [presetResult, setPresetResult] = useState<BacktestResult | null>(null);
  const [presetError, setPresetError] = useState<string | null>(null);
  const [showConfig, setShowConfig] = useState(false);
  const [showExplainer, setShowExplainer] = useState(false);
  const [stockOptions, setStockOptions] = useState<StockOption[]>([]);
  const [stockSearch, setStockSearch] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [selectedPreset, setSelectedPreset] = useState('default');
  const [customPresets, setCustomPresets] = useState<StrategyPreset[]>(() => loadCustomPresets());
  const [showCreateStrategy, setShowCreateStrategy] = useState(false);
  const [newStrategyName, setNewStrategyName] = useState('');
  const [newStrategyDesc, setNewStrategyDesc] = useState('');
  const [fullscreenChart, setFullscreenChart] = useState(false);
  const [presetDataTimestamp, setPresetDataTimestamp] = useState<number | null>(null);
  const [presetCandleCount, setPresetCandleCount] = useState(0);
  const [presetConfig, setPresetConfig] = useState<BacktestConfig>({
    initialCapital: 100000,
    maxRiskPerTrade: 0.02,
    minConfidence: 0.55,
    stopLossATRMultiplier: 2,
    takeProfitATRMultiplier: 4,
    commissionPct: 0.001,
    slippagePct: 0.001,
  });

  // ---- Custom mode state ----
  const [strategy, setStrategy] = useState<StrategyDefinition>({ ...STRATEGY_TEMPLATES[0] });
  const [customResult, setCustomResult] = useState<StrategyResult | null>(null);
  const [customRunning, setCustomRunning] = useState(false);
  const [customError, setCustomError] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(!isMobile);
  const [customSymbol, setCustomSymbol] = useState('NIFTY 50');
  const [customInterval, setCustomInterval] = useState('1d');
  const [customStockSearch, setCustomStockSearch] = useState<string | null>(null);
  const [addIndicatorOpen, setAddIndicatorOpen] = useState(false);
  const [newIndType, setNewIndType] = useState<IndicatorType>('EMA');
  const [newIndParams, setNewIndParams] = useState<Record<string, number>>({ ...DEFAULT_INDICATOR_PARAMS.EMA });
  const [fullscreenCustomChart, setFullscreenCustomChart] = useState<'equity' | 'drawdown' | null>(null);
  const [customDataTimestamp, setCustomDataTimestamp] = useState<number | null>(null);
  const [customCandleCount, setCustomCandleCount] = useState(0);
  const [savedStrategies, setSavedStrategies] = useState<StrategyDefinition[]>(() => {
    try { return JSON.parse(localStorage.getItem('saved_strategies') || '[]'); } catch { return []; }
  });

  const allPresets = [...BUILTIN_PRESETS, ...customPresets];

  // Memoized option lists for AppSelect
  const cryptoOptions: AppSelectOption[] = useMemo(() => CRYPTO_PAIRS.map(p => ({ value: p.symbol, label: p.label })), []);
  const stockSelectOptions: AppSelectOption[] = useMemo(() => stockOptions.map(s => ({ value: s.symbol, label: s.symbol, sublabel: s.name })), [stockOptions]);
  const indicatorTypeOptions: AppSelectOption[] = useMemo(() => (['EMA', 'SMA', 'RSI', 'MACD', 'BollingerBands', 'ATR'] as IndicatorType[]).map(t => ({ value: t, label: t })), []);
  const slTypeOptions: AppSelectOption[] = useMemo(() => [{ value: 'percentage', label: '% Based' }, { value: 'atr', label: 'ATR ×' }], []);
  const tpTypeOptions: AppSelectOption[] = useMemo(() => [{ value: 'percentage', label: '% Based' }, { value: 'rr_ratio', label: 'R:R Ratio' }], []);
  const cryptoIntervalOptions: AppSelectOption[] = useMemo(() => [{ value: '1m', label: '1m' }, { value: '5m', label: '5m' }, { value: '15m', label: '15m' }, { value: '1h', label: '1H' }, { value: '4h', label: '4H' }, { value: '1d', label: '1D' }], []);
  const stockIntervalOptions: AppSelectOption[] = useMemo(() => [{ value: '1h', label: '1H' }, { value: '4h', label: '4H' }, { value: '1d', label: '1D' }, { value: '1w', label: '1W' }], []);

  // Stock options loading (shared)
  useEffect(() => {
    if (mode === 'preset' && assetType !== 'stock') return;
    if (mode === 'custom' && strategy.market !== 'stocks') return;
    (async () => {
      const { data } = await supabase
        .from('watchlist_stocks')
        .select('symbol, name, yahoo_symbol')
        .eq('is_active', true)
        .order('symbol');
      if (data) setStockOptions(data as StockOption[]);
    })();
  }, [mode, assetType, strategy.market]);

  // Reset preset results when inputs change
  useEffect(() => {
    setPresetResult(null);
    setPresetError(null);
    setPresetDataTimestamp(null);
    setPresetCandleCount(0);
  }, [presetSymbol, presetInterval, assetType, selectedPreset]);

  // Reset custom results when inputs change
  useEffect(() => {
    setCustomResult(null);
    setCustomError(null);
    setCustomDataTimestamp(null);
    setCustomCandleCount(0);
  }, [customSymbol, customInterval, strategy.market, strategy.indicators, strategy.entryConditions, strategy.exitConditions]);

  const filteredStocks = stockSearch !== null && stockSearch.length > 0
    ? stockOptions.filter(s => s.symbol.toLowerCase().includes(stockSearch.toLowerCase()) || s.name.toLowerCase().includes(stockSearch.toLowerCase())).slice(0, 100)
    : stockOptions.slice(0, 100);

  const applyPreset = (presetId: string) => {
    setSelectedPreset(presetId);
    const preset = allPresets.find(p => p.id === presetId);
    if (preset) setPresetConfig(prev => ({ ...prev, ...preset.config }));
  };

  const saveCurrentAsPreset = () => {
    if (!newStrategyName.trim()) return;
    const newPreset: StrategyPreset = {
      id: `custom_${Date.now()}`,
      name: newStrategyName.trim(),
      description: newStrategyDesc.trim() || 'Custom strategy',
      config: { ...presetConfig },
      isCustom: true,
    };
    const updated = [...customPresets, newPreset];
    setCustomPresets(updated);
    saveCustomPresets(updated);
    setSelectedPreset(newPreset.id);
    setNewStrategyName('');
    setNewStrategyDesc('');
    setShowCreateStrategy(false);
  };

  const deleteCustomPreset = (id: string) => {
    const updated = customPresets.filter(p => p.id !== id);
    setCustomPresets(updated);
    saveCustomPresets(updated);
    if (selectedPreset === id) setSelectedPreset('default');
  };

  const runPresetTest = async () => {
    setPresetRunning(true);
    setPresetError(null);
    setPresetResult(null);
    try {
      let candles: OHLCV[];
      const fetchStart = Date.now();
      if (assetType === 'crypto') {
        const raw = await fetchKlines(presetSymbol, presetInterval, 1000);
        candles = raw.map(c => ({ time: c.time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume }));
      } else {
        const tf = presetInterval === '1h' ? '1H' : presetInterval === '4h' ? '4H' : presetInterval === '1d' ? '1D' : presetInterval === '1w' ? '1W' : '1D';
        const selectedStock = stockOptions.find(stock => stock.symbol === presetSymbol);
        const yahooSymbol = selectedStock?.yahoo_symbol || presetSymbol;
        const data = await fetchYahooFinanceData(yahooSymbol, tf, true, undefined, true, true);
        candles = data.candles.map(c => ({ time: c.time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume }));
      }
      console.log(`[Backtest] Fetched ${candles.length} candles for ${presetSymbol}/${presetInterval} in ${Date.now() - fetchStart}ms`);
      setPresetCandleCount(candles.length);
      setPresetDataTimestamp(Date.now());
      if (candles.length < 80) {
        setPresetError(`Only ${candles.length} candles available. Need ≥80. Try a longer interval.`);
        setPresetRunning(false);
        return;
      }
      console.log(`[Backtest] Running preset strategy: ${selectedPreset}`);
      const backtestResult = runBacktest(candles, presetConfig);
      setPresetResult(backtestResult);
    } catch (e: any) {
      setPresetError(e.message || 'Backtest failed');
    } finally {
      setPresetRunning(false);
    }
  };

  // ---- Custom mode logic ----
  const customFilteredStocks = customStockSearch !== null && customStockSearch.length > 0
    ? stockOptions.filter(s => s.symbol.toLowerCase().includes(customStockSearch.toLowerCase()) || s.name.toLowerCase().includes(customStockSearch.toLowerCase())).slice(0, 80)
    : stockOptions.slice(0, 80);

  const updateStrategy = useCallback((partial: Partial<StrategyDefinition>) => {
    setStrategy(prev => ({ ...prev, ...partial }));
  }, []);

  const addIndicator = () => {
    updateStrategy({ indicators: [...strategy.indicators, { type: newIndType, params: { ...newIndParams } }] });
    setAddIndicatorOpen(false);
  };

  const removeIndicator = (idx: number) => {
    updateStrategy({ indicators: strategy.indicators.filter((_, i) => i !== idx) });
  };

  const addCondition = (type: 'entry' | 'exit') => {
    const newCond: RuleCondition = { id: Date.now().toString(), left: 'price', operator: '>', right: 'sma1' };
    if (type === 'entry') updateStrategy({ entryConditions: [...strategy.entryConditions, newCond] });
    else updateStrategy({ exitConditions: [...strategy.exitConditions, newCond] });
  };

  const updateCondition = (type: 'entry' | 'exit', idx: number, cond: RuleCondition) => {
    const arr = type === 'entry' ? [...strategy.entryConditions] : [...strategy.exitConditions];
    arr[idx] = cond;
    if (type === 'entry') updateStrategy({ entryConditions: arr });
    else updateStrategy({ exitConditions: arr });
  };

  const removeCondition = (type: 'entry' | 'exit', idx: number) => {
    if (type === 'entry') updateStrategy({ entryConditions: strategy.entryConditions.filter((_, i) => i !== idx) });
    else updateStrategy({ exitConditions: strategy.exitConditions.filter((_, i) => i !== idx) });
  };

  const loadTemplate = (template: StrategyDefinition) => {
    setStrategy({ ...template });
    setCustomSymbol(template.market === 'crypto' ? 'BTCUSDT' : 'NIFTY 50');
    setCustomResult(null);
  };

  const saveStrategy = () => {
    const updated = [...savedStrategies.filter(s => s.name !== strategy.name), { ...strategy }];
    setSavedStrategies(updated);
    localStorage.setItem('saved_strategies', JSON.stringify(updated));
  };

  const deleteStrategy = (name: string) => {
    const updated = savedStrategies.filter(s => s.name !== name);
    setSavedStrategies(updated);
    localStorage.setItem('saved_strategies', JSON.stringify(updated));
  };

  const runCustomTest = async () => {
    setCustomRunning(true);
    setCustomError(null);
    setCustomResult(null);
    try {
      let candles: OHLCV[];
      const fetchStart = Date.now();
      if (strategy.market === 'crypto') {
        const raw = await fetchKlines(customSymbol, customInterval, 1000);
        candles = raw.map(c => ({ time: c.time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume }));
      } else {
        const tf = customInterval === '1h' ? '1H' : customInterval === '4h' ? '4H' : customInterval === '1d' ? '1D' : customInterval === '1w' ? '1W' : '1D';
        const selectedStock = stockOptions.find(stock => stock.symbol === customSymbol);
        const yahooSymbol = selectedStock?.yahoo_symbol || customSymbol;
        const data = await fetchYahooFinanceData(yahooSymbol, tf, true, undefined, true, true);
        candles = data.candles.map(c => ({ time: c.time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume }));
      }
      console.log(`[Backtest] Fetched ${candles.length} candles for ${customSymbol}/${customInterval} in ${Date.now() - fetchStart}ms`);
      setCustomCandleCount(candles.length);
      setCustomDataTimestamp(Date.now());
      if (candles.length < 80) {
        setCustomError(`Only ${candles.length} candles. Need ≥80 for analysis.`);
        setCustomRunning(false);
        return;
      }
      console.log(`[Backtest] Running custom strategy: ${strategy.name}`);
      const stratResult = runCustomStrategy(candles, strategy);
      setCustomResult(stratResult);
      if (isMobile) setSidebarOpen(false);
    } catch (e: any) {
      setCustomError(e.message || 'Backtest failed');
    } finally {
      setCustomRunning(false);
    }
  };

  const downloadCSV = async () => {
    if (!customResult) return;
    const csv = exportTradesCSV(customResult.trades);
    const filename = `${strategy.name.replace(/\s+/g, '_')}_trades.csv`;
    try {
      if (Capacitor.isNativePlatform()) {
        const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
        await Filesystem.writeFile({ path: filename, data: '\uFEFF' + csv, directory: Directory.Documents, encoding: Encoding.UTF8 });
        const { toast } = await import('sonner');
        toast.success('CSV saved to Documents folder', { description: filename });
      } else {
        const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
      }
    } catch (err: any) {
      console.error('[CSV] Export failed:', err);
      const { toast } = await import('sonner');
      toast.error('CSV export failed', { description: err?.message || 'Unknown error' });
    }
  };

  const configFields = [
    { key: 'initialCapital', label: 'Capital (₹)', step: 10000 },
    { key: 'commissionPct', label: 'Brokerage %', step: 0.0005, mult: 100, suffix: '%' },
    { key: 'slippagePct', label: 'Slippage %', step: 0.001, mult: 100, suffix: '%' },
    { key: 'maxRiskPerTrade', label: 'Risk/Trade', step: 0.005, mult: 100, suffix: '%' },
    { key: 'minConfidence', label: 'Min Confidence', step: 0.05, mult: 100, suffix: '%' },
    { key: 'stopLossATRMultiplier', label: 'SL ATR×', step: 0.5 },
    { key: 'takeProfitATRMultiplier', label: 'TP ATR×', step: 0.5 },
  ];

  // ---- Fullscreen overlays ----
  if (fullscreenChart && presetResult) {
    return (
      <div className="fixed inset-0 z-[100] bg-background flex flex-col">
        <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-card">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-primary" />
            <h3 className="text-sm font-semibold text-foreground">Equity Curve</h3>
            <span className="text-[10px] text-muted-foreground font-mono">{presetResult.totalTrades} trades</span>
          </div>
          <button onClick={() => setFullscreenChart(false)} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-secondary text-foreground hover:bg-accent transition-colors">
            <Minimize2 className="w-3.5 h-3.5" /> Exit
          </button>
        </div>
        <div className="flex-1 min-h-0">
          <EquityChart result={presetResult} fullscreen onToggleFullscreen={() => setFullscreenChart(false)} />
        </div>
      </div>
    );
  }

  if (fullscreenCustomChart && customResult) {
    const isEquity = fullscreenCustomChart === 'equity';
    const data = isEquity ? customResult.equityCurve.map(e => ({ time: e.time, value: e.equity })) : customResult.drawdownCurve.map(d => ({ time: d.time, value: d.drawdown }));
    return (
      <div className="fixed inset-0 z-[100] bg-background flex flex-col">
        <div className="flex items-center justify-between px-4 py-2 border-b border-border bg-card">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-primary" />
            <h3 className="text-sm font-semibold text-foreground">{isEquity ? 'Equity Curve' : 'Drawdown'}</h3>
          </div>
          <button onClick={() => setFullscreenCustomChart(null)} className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg bg-secondary text-foreground hover:bg-accent">
            <Minimize2 className="w-3.5 h-3.5" /> Exit
          </button>
        </div>
        <div className="flex-1 min-h-0">
          <LWChart data={data} color={isEquity ? (customResult.totalReturn >= 0 ? 'hsl(142, 71%, 45%)' : 'hsl(0, 72%, 51%)') : 'hsl(0, 72%, 51%)'} label="" height="100%" />
        </div>
      </div>
    );
  }

  // ---- Custom strategy config panel ----
  const strategyPanel = (
    <div className="h-full flex flex-col overflow-hidden">
      <div className="flex-1 overflow-y-auto overscroll-contain p-2.5 space-y-2.5 scrollbar-thin" style={{ WebkitOverflowScrolling: 'touch' }}>
        {/* Strategy Name */}
        <div>
          <label className="text-[9px] text-muted-foreground block mb-0.5">Strategy Name</label>
          <input type="text" value={strategy.name} onChange={e => updateStrategy({ name: e.target.value })}
            className="w-full bg-secondary text-foreground text-[10px] font-mono px-2 py-1.5 rounded border border-border" />
        </div>

        {/* Templates */}
        <div>
          <label className="text-[9px] text-muted-foreground block mb-1">Templates</label>
          <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto overscroll-contain scrollbar-thin">
            {STRATEGY_TEMPLATES.map(t => (
              <button key={t.name} onClick={() => loadTemplate(t)}
                className={`px-1.5 py-0.5 text-[9px] rounded min-h-[26px] active:scale-95 ${strategy.name === t.name ? 'bg-primary text-primary-foreground font-semibold' : 'bg-secondary text-muted-foreground hover:text-foreground'}`}>
                {t.name}
              </button>
            ))}
          </div>
          {savedStrategies.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1">
              {savedStrategies.map(s => (
                <div key={s.name} className="flex items-center gap-0.5">
                  <button onClick={() => loadTemplate(s)}
                    className="px-1.5 py-0.5 text-[9px] rounded bg-accent text-foreground hover:bg-accent/80">
                    {s.name}
                  </button>
                  <button onClick={() => deleteStrategy(s.name)} className="p-0.5 text-loss/50 hover:text-loss"><Trash2 className="w-2.5 h-2.5" /></button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Market & Asset */}
        <div className="space-y-1.5">
          <div>
            <label className="text-[9px] text-muted-foreground block mb-0.5">Market</label>
            <div className="flex gap-1">
              {(['crypto', 'stocks'] as const).map(m => (
                <button key={m} onClick={() => { updateStrategy({ market: m }); setCustomSymbol(m === 'crypto' ? 'BTCUSDT' : 'NIFTY 50'); }}
                  className={`flex-1 px-2 py-1 text-[9px] rounded capitalize min-h-[32px] active:scale-95 ${strategy.market === m ? 'bg-primary text-primary-foreground' : 'bg-secondary text-secondary-foreground'}`}>
                  {m}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-[9px] text-muted-foreground block mb-0.5">Asset</label>
            {strategy.market === 'crypto' ? (
              <select value={customSymbol} onChange={e => setCustomSymbol(e.target.value)}
                className="w-full bg-secondary text-foreground text-[9px] font-mono px-2 py-1.5 rounded border border-border min-h-[32px]">
                {CRYPTO_PAIRS.map(p => <option key={p.symbol} value={p.symbol}>{p.label}</option>)}
              </select>
            ) : (
              <div className="relative">
                <div className="flex items-center gap-1 bg-secondary rounded border border-border px-2 py-1">
                  <Search className="w-3 h-3 text-muted-foreground flex-shrink-0" />
                  <input type="text"
                    value={customStockSearch !== null ? customStockSearch : customSymbol}
                    onChange={e => setCustomStockSearch(e.target.value)}
                    onFocus={() => setCustomStockSearch('')}
                    onBlur={() => setTimeout(() => setCustomStockSearch(null), 200)}
                    placeholder="Search stocks..."
                    className="bg-transparent text-[9px] font-mono text-foreground outline-none w-full" />
                </div>
                {customStockSearch !== null && (
                  <div className="absolute z-20 top-full left-0 right-0 mt-1 bg-card border border-border rounded-md shadow-lg max-h-40 overflow-y-auto scrollbar-thin">
                    {customFilteredStocks.map(s => (
                      <button key={s.symbol} onMouseDown={e => e.preventDefault()}
                        onClick={() => { setCustomSymbol(s.symbol); setCustomStockSearch(null); }}
                        className={`w-full text-left px-2 py-1 text-[9px] hover:bg-accent ${customSymbol === s.symbol ? 'bg-accent' : ''}`}>
                        <span className="font-mono font-semibold text-foreground">{s.symbol}</span>
                        <span className="text-muted-foreground ml-1.5">{s.name}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div>
            <label className="text-[9px] text-muted-foreground block mb-0.5">Timeframe</label>
            <select value={customInterval} onChange={e => setCustomInterval(e.target.value)}
              className="w-full bg-secondary text-foreground text-[9px] font-mono px-2 py-1.5 rounded border border-border min-h-[32px]">
              {(strategy.market === 'crypto'
                ? [{ v: '1m', l: '1m' }, { v: '5m', l: '5m' }, { v: '15m', l: '15m' }, { v: '1h', l: '1H' }, { v: '4h', l: '4H' }, { v: '1d', l: '1D' }]
                : [{ v: '1h', l: '1H' }, { v: '4h', l: '4H' }, { v: '1d', l: '1D' }, { v: '1w', l: '1W' }]
              ).map(i => <option key={i.v} value={i.v}>{i.l}</option>)}
            </select>
          </div>
        </div>

        {/* Indicators */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-[9px] text-muted-foreground font-semibold flex items-center gap-1">
              <Layers className="w-3 h-3" /> Indicators
            </label>
            <button onClick={() => setAddIndicatorOpen(!addIndicatorOpen)} className="text-[9px] text-primary hover:text-primary/80 flex items-center gap-0.5">
              <Plus className="w-3 h-3" /> Add
            </button>
          </div>
          <div className="flex flex-wrap gap-1">
            {strategy.indicators.map((ind, i) => (
              <IndicatorBadge key={i} config={ind} onRemove={() => removeIndicator(i)} />
            ))}
          </div>
          {addIndicatorOpen && (
            <div className="mt-1.5 p-2 bg-secondary/50 rounded-md border border-border space-y-1.5">
              <select value={newIndType} onChange={e => {
                const t = e.target.value as IndicatorType;
                setNewIndType(t);
                setNewIndParams({ ...DEFAULT_INDICATOR_PARAMS[t] });
              }} className="w-full bg-background text-foreground text-[9px] font-mono px-2 py-1 rounded border border-border">
                {(['EMA', 'SMA', 'RSI', 'MACD', 'BollingerBands', 'ATR'] as IndicatorType[]).map(t =>
                  <option key={t} value={t}>{t}</option>
                )}
              </select>
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(newIndParams).map(([key, val]) => (
                  <div key={key} className="flex items-center gap-0.5">
                    <label className="text-[8px] text-muted-foreground">{key}</label>
                    <input type="number" value={val}
                      onChange={e => setNewIndParams({ ...newIndParams, [key]: Number(e.target.value) })}
                      className="bg-background text-foreground text-[9px] font-mono px-1 py-0.5 rounded border border-border w-12" />
                  </div>
                ))}
              </div>
              <button onClick={addIndicator} className="w-full px-2 py-1.5 text-[9px] bg-primary text-primary-foreground rounded font-semibold min-h-[32px]">
                Add {newIndType}
              </button>
            </div>
          )}
        </div>

        {/* Entry Conditions */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-[9px] text-muted-foreground font-semibold flex items-center gap-1">
              <TrendingUp className="w-3 h-3 text-gain" /> Entry Rules
            </label>
            <button onClick={() => addCondition('entry')} className="text-[9px] text-gain hover:text-gain/80 flex items-center gap-0.5">
              <Plus className="w-3 h-3" /> Add
            </button>
          </div>
          <div className="space-y-1">
            {strategy.entryConditions.map((c, i) => (
              <ConditionRow key={c.id} condition={c}
                onChange={cond => updateCondition('entry', i, cond)}
                onRemove={() => removeCondition('entry', i)} />
            ))}
            {strategy.entryConditions.length === 0 && (
              <p className="text-[8px] text-muted-foreground/50 italic">No entry conditions</p>
            )}
          </div>
        </div>

        {/* Exit Conditions */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-[9px] text-muted-foreground font-semibold flex items-center gap-1">
              <TrendingDown className="w-3 h-3 text-loss" /> Exit Rules
            </label>
            <button onClick={() => addCondition('exit')} className="text-[9px] text-loss hover:text-loss/80 flex items-center gap-0.5">
              <Plus className="w-3 h-3" /> Add
            </button>
          </div>
          <div className="space-y-1">
            {strategy.exitConditions.map((c, i) => (
              <ConditionRow key={c.id} condition={c}
                onChange={cond => updateCondition('exit', i, cond)}
                onRemove={() => removeCondition('exit', i)} />
            ))}
            {strategy.exitConditions.length === 0 && (
              <p className="text-[8px] text-muted-foreground/50 italic">No exit conditions</p>
            )}
          </div>
        </div>

        {/* Risk Management */}
        <div className="space-y-1.5">
          <label className="text-[9px] text-muted-foreground font-semibold flex items-center gap-1">
            <Target className="w-3 h-3" /> Risk
          </label>
          <div className="grid grid-cols-2 gap-1.5">
            <div>
              <label className="text-[8px] text-muted-foreground block mb-0.5">Stop Loss</label>
              <select value={strategy.stopLoss.type} onChange={e => updateStrategy({ stopLoss: { ...strategy.stopLoss, type: e.target.value as any } })}
                className="w-full bg-secondary text-foreground text-[9px] font-mono px-1 py-0.5 rounded border border-border mb-0.5">
                <option value="percentage">% Based</option>
                <option value="atr">ATR ×</option>
              </select>
              <input type="number" step={0.5} value={strategy.stopLoss.value}
                onChange={e => updateStrategy({ stopLoss: { ...strategy.stopLoss, value: Number(e.target.value) } })}
                className="w-full bg-secondary text-foreground text-[9px] font-mono px-1 py-0.5 rounded border border-border" />
            </div>
            <div>
              <label className="text-[8px] text-muted-foreground block mb-0.5">Take Profit</label>
              <select value={strategy.takeProfit.type} onChange={e => updateStrategy({ takeProfit: { ...strategy.takeProfit, type: e.target.value as any } })}
                className="w-full bg-secondary text-foreground text-[9px] font-mono px-1 py-0.5 rounded border border-border mb-0.5">
                <option value="percentage">% Based</option>
                <option value="rr_ratio">R:R Ratio</option>
              </select>
              <input type="number" step={0.5} value={strategy.takeProfit.value}
                onChange={e => updateStrategy({ takeProfit: { ...strategy.takeProfit, value: Number(e.target.value) } })}
                className="w-full bg-secondary text-foreground text-[9px] font-mono px-1 py-0.5 rounded border border-border" />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            <div>
              <label className="text-[8px] text-muted-foreground block mb-0.5">Capital (₹)</label>
              <input type="number" step={10000} value={strategy.initialCapital}
                onChange={e => updateStrategy({ initialCapital: Number(e.target.value) })}
                className="w-full bg-secondary text-foreground text-[9px] font-mono px-1 py-0.5 rounded border border-border" />
            </div>
            <div>
              <label className="text-[8px] text-muted-foreground block mb-0.5">Size %</label>
              <input type="number" step={1} value={strategy.positionSizePct}
                onChange={e => updateStrategy({ positionSizePct: Number(e.target.value) })}
                className="w-full bg-secondary text-foreground text-[9px] font-mono px-1 py-0.5 rounded border border-border" />
            </div>
            <div>
              <label className="text-[8px] text-muted-foreground block mb-0.5">Fee %</label>
              <input type="number" step={0.001} value={strategy.commissionPct * 100}
                onChange={e => updateStrategy({ commissionPct: Number(e.target.value) / 100 })}
                className="w-full bg-secondary text-foreground text-[9px] font-mono px-1 py-0.5 rounded border border-border" />
            </div>
          </div>
        </div>
      </div>

      {/* Sticky bottom action bar */}
      <div className="flex-shrink-0 flex gap-1.5 p-2.5 border-t border-border bg-card">
        <button onClick={() => gateCustomBacktest(runCustomTest)} disabled={customRunning || strategy.entryConditions.length === 0}
          className="flex-1 flex items-center justify-center gap-1.5 px-2 py-2 text-[10px] font-semibold rounded bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50 active:scale-[0.97] min-h-[44px]">
          <Film className="w-3.5 h-3.5" />
          {customRunning ? 'Running...' : '▶ Run Backtest'}
        </button>
        <button onClick={saveStrategy} className="px-2.5 py-2 text-[10px] rounded bg-secondary text-foreground hover:bg-accent border border-border min-h-[44px]" title="Save Strategy">
          <Save className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );

  return (
    <>
    <div className="flex flex-col h-[100dvh] overflow-hidden">
      <div className="flex-shrink-0">
        <TopBar />
      </div>

      {/* Mode toggle tabs */}
      <div className="flex-shrink-0 flex border-b border-border bg-card">
        <button
          onClick={() => setMode('preset')}
          className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold transition-colors min-h-[44px] ${
            mode === 'preset'
              ? 'text-primary border-b-2 border-primary bg-primary/5'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <BarChart3 className="w-4 h-4" />
          Preset Strategies
        </button>
        <button
          onClick={() => setMode('custom')}
          className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold transition-colors min-h-[44px] ${
            mode === 'custom'
              ? 'text-primary border-b-2 border-primary bg-primary/5'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <Layers className="w-4 h-4" />
          Custom Strategy
        </button>
      </div>

      {/* ==================== PRESET MODE ==================== */}
      {mode === 'preset' && (
        <div className="flex-1 flex flex-col gap-2 sm:gap-3 p-2 sm:p-3 overflow-y-auto pb-24 md:pb-3 scrollbar-thin">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-primary" />
              <h1 className="text-sm sm:text-lg font-bold text-foreground">Strategy Backtester</h1>
              <span className="text-[9px] sm:text-[10px] px-1.5 py-0.5 rounded-full bg-warning/10 text-warning border border-warning/20 font-medium">Simulation</span>
            </div>
            <button onClick={() => setShowExplainer(!showExplainer)} className="flex items-center gap-1 text-[11px] text-primary hover:text-primary/80 transition-colors">
              <Info className="w-3.5 h-3.5" /><span className="hidden sm:inline">What is this?</span>
            </button>
          </div>

          {showExplainer && <BacktestExplainer onClose={() => setShowExplainer(false)} />}

          {/* Strategy Presets */}
          <div className="bg-card rounded-lg border border-border p-2.5 sm:p-3">
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-[10px] text-muted-foreground">Strategy Pattern</label>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {allPresets.map(preset => (
                <div key={preset.id} className="flex items-center gap-0.5">
                  <button
                    onClick={() => applyPreset(preset.id)}
                    className={`px-2.5 py-1.5 text-[10px] sm:text-xs rounded-md transition-colors active:scale-[0.97] ${
                      selectedPreset === preset.id
                        ? 'bg-primary text-primary-foreground font-semibold'
                        : 'bg-secondary text-muted-foreground hover:text-foreground'
                    }`}
                    title={preset.description}
                  >
                    {preset.name}
                  </button>
                  {preset.isCustom && (
                    <button onClick={() => deleteCustomPreset(preset.id)} className="p-1 text-loss/60 hover:text-loss transition-colors" title="Delete custom strategy">
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            <p className="text-[9px] text-muted-foreground/60 mt-1.5">
              {allPresets.find(p => p.id === selectedPreset)?.description}
            </p>

            {showCreateStrategy && (
              <div className="mt-2 pt-2 border-t border-border space-y-2">
                <p className="text-[10px] text-foreground font-semibold">Save Current Config as Strategy</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input type="text" value={newStrategyName} onChange={e => setNewStrategyName(e.target.value)}
                    placeholder="Strategy name"
                    className="bg-secondary text-foreground text-xs font-mono px-2 py-1.5 rounded border border-border" />
                  <input type="text" value={newStrategyDesc} onChange={e => setNewStrategyDesc(e.target.value)}
                    placeholder="Short description (optional)"
                    className="bg-secondary text-foreground text-xs font-mono px-2 py-1.5 rounded border border-border" />
                </div>
                <div className="flex gap-2">
                  <button onClick={saveCurrentAsPreset} disabled={!newStrategyName.trim()}
                    className="flex items-center gap-1 px-3 py-1.5 text-xs bg-primary text-primary-foreground rounded disabled:opacity-50 active:scale-95">
                    <Save className="w-3 h-3" />Save Strategy
                  </button>
                  <button onClick={() => setShowCreateStrategy(false)} className="px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground">Cancel</button>
                </div>
              </div>
            )}
          </div>

          {/* Controls */}
          <div className="bg-card rounded-lg border border-border p-2.5 sm:p-4">
            <div className="flex flex-wrap items-end gap-2 sm:gap-3">
              <div>
                <label className="text-[10px] text-muted-foreground block mb-1">Asset</label>
                <div className="flex gap-1">
                  {(['crypto', 'stock'] as const).map(t => (
                    <button key={t} onClick={() => { setAssetType(t); setPresetSymbol(t === 'crypto' ? 'BTCUSDT' : 'NIFTY 50'); setStockSearch(null); }}
                      className={`px-2.5 py-1.5 text-[10px] sm:text-xs rounded capitalize transition-colors ${assetType === t ? 'bg-primary text-primary-foreground' : 'bg-secondary text-secondary-foreground'}`}
                    >{t}</button>
                  ))}
                </div>
              </div>

              <div className="min-w-[120px] sm:min-w-[160px]">
                <label className="text-[10px] text-muted-foreground block mb-1">Symbol</label>
                {assetType === 'crypto' ? (
                  <select value={presetSymbol} onChange={e => setPresetSymbol(e.target.value)}
                    className="bg-secondary text-foreground text-[10px] sm:text-xs font-mono px-2 py-1.5 rounded border border-border w-full">
                    {CRYPTO_PAIRS.map(p => <option key={p.symbol} value={p.symbol}>{p.label}</option>)}
                  </select>
                ) : (
                  <div className="relative">
                    <div className="flex items-center gap-1 bg-secondary rounded border border-border px-2 py-1.5">
                      <Search className="w-3 h-3 text-muted-foreground flex-shrink-0" />
                      <input
                        ref={searchInputRef}
                        type="text"
                        value={stockSearch !== null ? stockSearch : presetSymbol}
                        onChange={e => setStockSearch(e.target.value)}
                        onFocus={() => setStockSearch('')}
                        onBlur={() => setTimeout(() => setStockSearch(null), 200)}
                        placeholder="Search 500+ stocks..."
                        className="bg-transparent text-[10px] sm:text-xs font-mono text-foreground outline-none w-full"
                      />
                    </div>
                    {stockSearch !== null && (
                      <div className="absolute z-20 top-full left-0 right-0 mt-1 bg-card border border-border rounded-md shadow-lg max-h-56 overflow-y-auto scrollbar-thin">
                        {filteredStocks.map(s => (
                          <button key={s.symbol}
                            onMouseDown={e => e.preventDefault()}
                            onClick={() => { setPresetSymbol(s.symbol); setStockSearch(null); }}
                            className={`w-full text-left px-3 py-1.5 text-[10px] sm:text-xs hover:bg-accent transition-colors ${presetSymbol === s.symbol ? 'bg-accent' : ''}`}>
                            <span className="font-mono font-semibold text-foreground">{s.symbol}</span>
                            <span className="text-muted-foreground ml-2">{s.name}</span>
                          </button>
                        ))}
                        {filteredStocks.length === 0 && <div className="px-3 py-2 text-xs text-muted-foreground">No stocks found</div>}
                        <div className="px-3 py-1 text-[9px] text-muted-foreground/40 border-t border-border">{stockOptions.length} stocks available</div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="text-[10px] text-muted-foreground block mb-1">Interval</label>
                <select value={presetInterval} onChange={e => setPresetInterval(e.target.value)}
                  className="bg-secondary text-foreground text-[10px] sm:text-xs font-mono px-2 py-1.5 rounded border border-border">
                  {assetType === 'crypto'
                    ? [{ v: '1m', l: '1m' }, { v: '5m', l: '5m' }, { v: '15m', l: '15m' }, { v: '1h', l: '1H' }, { v: '4h', l: '4H' }, { v: '1d', l: '1D' }].map(i =>
                      <option key={i.v} value={i.v}>{i.l}</option>)
                    : [{ v: '1h', l: '1H' }, { v: '4h', l: '4H' }, { v: '1d', l: '1D' }, { v: '1w', l: '1W' }].map(i =>
                      <option key={i.v} value={i.v}>{i.l}</option>)
                  }
                </select>
              </div>

              <button onClick={() => gatePresetBacktest(runPresetTest)} disabled={presetRunning}
                className="flex items-center gap-1.5 px-3 sm:px-4 py-2 text-[10px] sm:text-xs font-semibold rounded bg-primary text-primary-foreground hover:opacity-90 active:scale-[0.97] disabled:opacity-50 transition-all"
                style={{ minHeight: 44 }}
              >
                {presetRunning ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                {presetRunning ? 'Running...' : '▶ Run Backtest'}
              </button>
            </div>

            {/* Always-visible config: Capital, Fees, Slippage */}
            <div className="mt-3 pt-3 border-t border-border">
              <div className="flex items-center justify-between mb-2">
                <label className="text-[10px] text-muted-foreground font-semibold flex items-center gap-1">
                  <Settings className="w-3 h-3" /> Strategy Parameters
                </label>
                <button onClick={() => setShowConfig(!showConfig)} className="text-[9px] text-primary hover:text-primary/80">
                  {showConfig ? 'Less ▲' : 'More ▼'}
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {configFields.slice(0, 3).map(({ key, label, step, mult }) => (
                  <div key={key}>
                    <label className="text-[9px] text-muted-foreground block mb-0.5">{label}</label>
                    <input type="number" step={step}
                      value={mult ? (presetConfig as any)[key] * mult : (presetConfig as any)[key]}
                      onChange={e => setPresetConfig({ ...presetConfig, [key]: mult ? Number(e.target.value) / mult : Number(e.target.value) })}
                      className="w-full bg-secondary text-foreground text-[10px] sm:text-xs font-mono px-2 py-1.5 rounded border border-border" />
                  </div>
                ))}
              </div>
              {showConfig && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2">
                  {configFields.slice(3).map(({ key, label, step, mult }) => (
                    <div key={key}>
                      <label className="text-[9px] text-muted-foreground block mb-0.5">{label}</label>
                      <input type="number" step={step}
                        value={mult ? (presetConfig as any)[key] * mult : (presetConfig as any)[key]}
                        onChange={e => setPresetConfig({ ...presetConfig, [key]: mult ? Number(e.target.value) / mult : Number(e.target.value) })}
                        className="w-full bg-secondary text-foreground text-[10px] sm:text-xs font-mono px-2 py-1.5 rounded border border-border" />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Data freshness indicator for preset */}
          {presetDataTimestamp && (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-primary/5 border border-primary/10">
              <Wifi className="w-3 h-3 text-gain" />
              <span className="text-[9px] text-muted-foreground font-mono">
                Live Data • {presetCandleCount} candles • Updated {new Date(presetDataTimestamp).toLocaleTimeString()}
              </span>
              <button onClick={() => gatePresetBacktest(runPresetTest)} disabled={presetRunning}
                className="ml-auto flex items-center gap-1 text-[9px] text-primary hover:text-primary/80 disabled:opacity-50">
                <RefreshCw className={`w-3 h-3 ${presetRunning ? 'animate-spin' : ''}`} /> Refresh
              </button>
            </div>
          )}

          {presetError && (
            <div className="flex items-center gap-2 p-2.5 rounded-lg bg-loss/10 border border-loss/20">
              <AlertTriangle className="w-4 h-4 text-loss flex-shrink-0" />
              <span className="text-[10px] sm:text-xs text-loss">{presetError}</span>
            </div>
          )}

          {presetResult && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-1.5 sm:gap-2">
                <MetricCard label="Total Return" value={`${presetResult.totalReturnPct >= 0 ? '+' : ''}${presetResult.totalReturnPct.toFixed(2)}%`}
                  sub={`₹${presetResult.totalReturn.toFixed(0)}`} positive={presetResult.totalReturn >= 0} />
                <MetricCard label="Sharpe Ratio" value={presetResult.sharpeRatio.toFixed(2)} positive={presetResult.sharpeRatio > 1} />
                <MetricCard label="Max Drawdown" value={`-${presetResult.maxDrawdownPct.toFixed(2)}%`}
                  sub={`₹${presetResult.maxDrawdown.toFixed(0)}`} positive={presetResult.maxDrawdownPct < 15} />
                <MetricCard label="Win Rate" value={`${(presetResult.winRate * 100).toFixed(1)}%`}
                  sub={`${presetResult.winningTrades}W / ${presetResult.losingTrades}L`} positive={presetResult.winRate > 0.5} />
                <MetricCard label="Profit Factor" value={presetResult.profitFactor === Infinity ? '∞' : presetResult.profitFactor.toFixed(2)} positive={presetResult.profitFactor > 1.5} />
                <MetricCard label="Calmar Ratio" value={presetResult.calmarRatio.toFixed(2)} positive={presetResult.calmarRatio > 1} />
                <MetricCard label="Avg Win" value={`₹${presetResult.avgWin.toFixed(0)}`} positive />
                <MetricCard label="Avg Loss" value={`₹${presetResult.avgLoss.toFixed(0)}`} positive={false} />
              </div>

              <Accordion type="single" collapsible defaultValue="equity">
                <AccordionItem value="equity" className="bg-card rounded-lg border border-border overflow-hidden">
                  <AccordionTrigger className="px-3 sm:px-4 py-2 bg-panel-header hover:no-underline">
                    <div className="flex items-center gap-2">
                      <TrendingUp className="w-3.5 h-3.5 text-primary" />
                      <span className="text-xs sm:text-sm font-semibold text-foreground">Equity Curve</span>
                      <span className="text-[10px] text-muted-foreground font-mono">{presetResult.totalTrades} trades</span>
                    </div>
                  </AccordionTrigger>
                  <AccordionContent className="p-0">
                    <div className="h-[300px] sm:h-[400px] lg:h-[500px]">
                      <EquityChart result={presetResult} onToggleFullscreen={() => setFullscreenChart(true)} />
                    </div>
                  </AccordionContent>
                </AccordionItem>

                <AccordionItem value="trades" className="bg-card rounded-lg border border-border overflow-hidden mt-2">
                  <AccordionTrigger className="px-3 sm:px-4 py-2 bg-panel-header hover:no-underline">
                    <div className="flex items-center gap-2">
                      <BarChart3 className="w-3.5 h-3.5 text-primary" />
                      <span className="text-xs sm:text-sm font-semibold text-foreground">Trade History</span>
                      <span className="text-[10px] text-muted-foreground">{presetResult.trades.length} trades</span>
                    </div>
                  </AccordionTrigger>
                  <AccordionContent className="p-0">
                    <TradesTable trades={presetResult.trades} />
                  </AccordionContent>
                </AccordionItem>
              </Accordion>
            </>
          )}

          {presetRunning && (
            <div className="flex flex-col items-center justify-center gap-3 py-8">
              <RefreshCw className="w-8 h-8 text-primary animate-spin" />
              <p className="text-xs text-muted-foreground">Fetching live data & running strategy...</p>
              <div className="flex gap-2">
                {[1,2,3,4].map(i => (
                  <div key={i} className="h-16 w-20 rounded bg-secondary animate-pulse" />
                ))}
              </div>
            </div>
          )}

          {!presetResult && !presetRunning && (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 text-muted-foreground py-8 sm:py-12">
              <BarChart3 className="w-10 h-10 sm:w-12 sm:h-12 opacity-20" />
              <p className="text-xs sm:text-sm text-center">Configure parameters and run a backtest</p>
              <p className="text-[9px] sm:text-[10px] text-muted-foreground/60 text-center px-4">Fresh live data fetched on every run • No stale cache</p>
            </div>
          )}
        </div>
      )}

      {/* ==================== CUSTOM MODE ==================== */}
      {mode === 'custom' && (
        <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
          {/* Mobile: Toggle bar */}
          {isMobile && (
            <button
              onClick={() => setSidebarOpen(!sidebarOpen)}
              className="flex items-center gap-2 px-3 py-2 bg-card border-b border-border active:bg-accent min-h-[44px]"
            >
              <Settings className="w-4 h-4 text-primary" />
              <span className="text-xs font-semibold text-foreground flex-1 text-left">{strategy.name}</span>
              <span className="text-[10px] text-muted-foreground">{customSymbol} • {customInterval}</span>
              <ChevronDown className={`w-4 h-4 text-muted-foreground transition-transform ${sidebarOpen ? 'rotate-180' : ''}`} />
            </button>
          )}

          {/* Sidebar / Bottom sheet */}
          {sidebarOpen && (
            <div className={`${isMobile ? 'max-h-[60vh] border-b border-border' : 'w-72 lg:w-80 border-r border-border'} bg-card flex-shrink-0 overflow-hidden`}>
              {strategyPanel}
            </div>
          )}

          {/* Desktop sidebar toggle */}
          {!isMobile && !sidebarOpen && (
            <button onClick={() => setSidebarOpen(true)} className="w-8 flex-shrink-0 flex items-center justify-center bg-card border-r border-border hover:bg-accent">
              <ChevronRight className="w-4 h-4 text-muted-foreground" />
            </button>
          )}

          {/* Main Content */}
          <div className="flex-1 flex flex-col overflow-auto pb-20 md:pb-0">
            {!isMobile && (
              <div className="flex items-center gap-2 px-3 py-1.5 border-b border-border bg-card">
                <button onClick={() => setSidebarOpen(!sidebarOpen)} className="p-1 rounded hover:bg-accent text-muted-foreground">
                  {sidebarOpen ? <ChevronDown className="w-4 h-4 rotate-90" /> : <ChevronRight className="w-4 h-4" />}
                </button>
                <span className="text-xs font-semibold text-foreground">{strategy.name}</span>
                <span className="text-[10px] text-muted-foreground">• {customSymbol} • {customInterval}</span>
                {customResult && (
                  <span className={`text-[10px] font-mono font-semibold ml-auto ${customResult.totalReturn >= 0 ? 'text-gain' : 'text-loss'}`}>
                    {customResult.totalReturnPct >= 0 ? '+' : ''}{customResult.totalReturnPct.toFixed(2)}%
                  </span>
                )}
              </div>
            )}

            {customError && (
              <div className="flex items-center gap-2 p-2 m-2 rounded-lg bg-loss/10 border border-loss/20">
                <AlertTriangle className="w-3.5 h-3.5 text-loss flex-shrink-0" />
                <span className="text-[10px] text-loss">{customError}</span>
              </div>
            )}

            {customResult ? (
              <div className="p-2 space-y-2">
                {/* Data freshness indicator for custom */}
                {customDataTimestamp && (
                  <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-primary/5 border border-primary/10">
                    <Wifi className="w-3 h-3 text-gain" />
                    <span className="text-[9px] text-muted-foreground font-mono">
                      Live Data • {customCandleCount} candles • {new Date(customDataTimestamp).toLocaleTimeString()}
                    </span>
                    <button onClick={() => gateCustomBacktest(runCustomTest)} disabled={customRunning}
                      className="ml-auto flex items-center gap-1 text-[9px] text-primary hover:text-primary/80 disabled:opacity-50">
                      <RefreshCw className={`w-3 h-3 ${customRunning ? 'animate-spin' : ''}`} /> Refresh
                    </button>
                  </div>
                )}
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-1">
                  <MetricCard label="Return" value={`${customResult.totalReturnPct >= 0 ? '+' : ''}${customResult.totalReturnPct.toFixed(2)}%`}
                    sub={`₹${customResult.totalReturn.toFixed(0)}`} positive={customResult.totalReturn >= 0} />
                  <MetricCard label="Sharpe" value={customResult.sharpeRatio.toFixed(2)} positive={customResult.sharpeRatio > 1} />
                  <MetricCard label="Max DD" value={`-${customResult.maxDrawdownPct.toFixed(2)}%`} positive={customResult.maxDrawdownPct < 15} />
                  <MetricCard label="Win Rate" value={`${(customResult.winRate * 100).toFixed(1)}%`}
                    sub={`${customResult.winningTrades}W/${customResult.losingTrades}L`} positive={customResult.winRate > 0.5} />
                  <MetricCard label="Profit Factor" value={customResult.profitFactor === Infinity ? '∞' : customResult.profitFactor.toFixed(2)} positive={customResult.profitFactor > 1.5} />
                  <MetricCard label="Trades" value={customResult.totalTrades.toString()} />
                  <MetricCard label="Avg Win" value={`₹${customResult.avgWin.toFixed(0)}`} positive />
                  <MetricCard label="Avg Loss" value={`₹${customResult.avgLoss.toFixed(0)}`} positive={false} />
                </div>

                <div className="relative">
                  <LWChart
                    data={customResult.equityCurve.map(e => ({ time: e.time, value: e.equity }))}
                    color={customResult.totalReturn >= 0 ? 'hsl(142, 71%, 45%)' : 'hsl(0, 72%, 51%)'}
                    label={`Equity — ${customResult.totalTrades} trades`}
                    height={isMobile ? '220px' : '350px'}
                  />
                  <button onClick={() => setFullscreenCustomChart('equity')}
                    className="absolute top-2 right-2 p-1.5 bg-card/80 border border-border rounded hover:bg-accent z-10">
                    <Maximize2 className="w-3.5 h-3.5 text-foreground" />
                  </button>
                </div>

                <div className="relative">
                  <LWChart
                    data={customResult.drawdownCurve.map(d => ({ time: d.time, value: d.drawdown }))}
                    color="hsl(0, 72%, 51%)"
                    label="Drawdown %"
                    height={isMobile ? '150px' : '200px'}
                  />
                  <button onClick={() => setFullscreenCustomChart('drawdown')}
                    className="absolute top-2 right-2 p-1.5 bg-card/80 border border-border rounded hover:bg-accent z-10">
                    <Maximize2 className="w-3.5 h-3.5 text-foreground" />
                  </button>
                </div>

                <div className="bg-card rounded-lg border border-border overflow-hidden">
                  <div className="px-2 py-1.5 bg-panel-header border-b border-border flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <BarChart3 className="w-3 h-3 text-primary" />
                      <h3 className="text-[10px] font-semibold text-foreground">Trade Log</h3>
                      <span className="text-[9px] text-muted-foreground">{customResult.trades.length} trades</span>
                    </div>
                    <button onClick={downloadCSV} className="flex items-center gap-1 text-[9px] text-primary hover:text-primary/80 px-2 py-1 rounded bg-primary/10 min-h-[28px]">
                      <Download className="w-3 h-3" /> CSV
                    </button>
                  </div>
                  <div className="overflow-auto max-h-60 scrollbar-thin">
                    <table className="w-full text-[9px]">
                      <thead className="sticky top-0 bg-card">
                        <tr className="text-muted-foreground border-b border-border">
                          <th className="text-left py-1 px-1.5">#</th>
                          <th className="text-right py-1 px-1.5">Entry</th>
                          <th className="text-right py-1 px-1.5">Exit</th>
                          <th className="text-right py-1 px-1.5 hidden sm:table-cell">Qty</th>
                          <th className="text-right py-1 px-1.5">P&L</th>
                          <th className="text-right py-1 px-1.5">%</th>
                          <th className="text-right py-1 px-1.5 hidden md:table-cell">Bars</th>
                          <th className="text-right py-1 px-1.5 hidden lg:table-cell">Reason</th>
                        </tr>
                      </thead>
                      <tbody>
                        {customResult.trades.map((t, i) => (
                          <tr key={i} className="border-b border-border/50 hover:bg-accent/30">
                            <td className="py-1 px-1.5 text-muted-foreground">{i + 1}</td>
                            <td className="py-1 px-1.5 text-right font-mono">{t.entryPrice.toFixed(2)}</td>
                            <td className="py-1 px-1.5 text-right font-mono">{t.exitPrice.toFixed(2)}</td>
                            <td className="py-1 px-1.5 text-right font-mono hidden sm:table-cell">{t.quantity}</td>
                            <td className={`py-1 px-1.5 text-right font-mono font-semibold ${t.pnl >= 0 ? 'text-gain' : 'text-loss'}`}>
                              {t.pnl >= 0 ? '+' : ''}{t.pnl.toFixed(0)}
                            </td>
                            <td className={`py-1 px-1.5 text-right font-mono ${t.pnlPct >= 0 ? 'text-gain' : 'text-loss'}`}>
                              {t.pnlPct >= 0 ? '+' : ''}{t.pnlPct.toFixed(1)}%
                            </td>
                            <td className="py-1 px-1.5 text-right font-mono hidden md:table-cell text-muted-foreground">{t.duration}</td>
                            <td className="py-1 px-1.5 text-right hidden lg:table-cell">
                              <span className={`text-[8px] px-1 py-0.5 rounded-full ${
                                t.exitReason === 'take_profit' ? 'bg-gain/10 text-gain' :
                                t.exitReason === 'stop_loss' ? 'bg-loss/10 text-loss' :
                                'bg-secondary text-muted-foreground'
                              }`}>
                                {t.exitReason.replace('_', ' ')}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center gap-3 text-muted-foreground p-4">
                <Layers className="w-10 h-10 opacity-20" />
                <div className="text-center">
                  <p className="text-xs">Configure your strategy</p>
                  <p className="text-[9px] text-muted-foreground/60 mt-1">Define indicators, entry/exit rules, then run backtest</p>
                </div>
                {!sidebarOpen && (
                  <button onClick={() => setSidebarOpen(true)} className="flex items-center gap-1.5 px-4 py-2 text-xs bg-primary text-primary-foreground rounded hover:opacity-90 min-h-[44px]">
                    <Settings className="w-3.5 h-3.5" /> Open Strategy Builder
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
    <CreditConfirmPopup open={showPresetConfirm} onClose={dismissPresetConfirm} onConfirm={handlePresetConfirm} credits={presetCredits} cost={presetCost} featureName="Preset Backtest" />
    <CreditConfirmPopup open={showCustomConfirm} onClose={dismissCustomConfirm} onConfirm={handleCustomConfirm} credits={customCredits} cost={customCost} featureName="Custom Backtest" />
    <LowCreditsPopup open={showPresetPopup} onClose={dismissPresetPopup} onWatchAd={handlePresetAd} credits={presetCredits} needed={presetCost} />
    <LowCreditsPopup open={showCustomPopup} onClose={dismissCustomPopup} onWatchAd={handleCustomAd} credits={customCredits} needed={customCost} />
    </>
  );
}
