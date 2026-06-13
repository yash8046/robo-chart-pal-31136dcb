import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import DesktopLayout from '@/components/DesktopLayout';
import { useRewardedAd } from '@/hooks/useRewardedAd';
import LowCreditsPopup from '@/components/LowCreditsPopup';
import CreditConfirmPopup from '@/components/CreditConfirmPopup';
import { createChart, LineSeries, type IChartApi } from 'lightweight-charts';
import TopBar from '@/components/TopBar';
import { fetchKlines } from '@/lib/binanceApi';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { type OHLCV, type BacktestResult, type BacktestConfig, runBacktest } from '@/lib/technicalIndicators';
import { CRYPTO_PAIRS, useCryptoStore } from '@/stores/cryptoStore';
import { isIndianYahooSymbol } from '@/lib/tradePriceSafety';
import type { ChargeMarket } from '@/lib/tradingCharges';
import { ASSET_PACKS, type AssetPackId, resolveActivePack } from '@/lib/assetClassPacks';
import { hasV2Strategy, getPresetStrategy } from '@/lib/presetStrategies';
import { supabase } from '@/integrations/supabase/client';
import {
  type StrategyDefinition, type StrategyResult, type RuleCondition,
  type IndicatorConfig, type IndicatorType, type ConditionSource, type ConditionOperator,
  DEFAULT_INDICATOR_PARAMS, STRATEGY_TEMPLATES,
  exportTradesCSV,
} from '@/lib/strategyEngine';
import { runCustomStrategyAsync } from '@/lib/backtestWorkerClient';
import {
  OPTIMIZABLE_PARAMS, runGridOptimization, applyParamsToStrategy,
  type ParamRangeSelection, type OptimizationOutcome, type OptimizationRunResult,
} from '@/lib/strategyOptimizer';
import ExplainTradeButton from '@/components/ExplainTradeButton';
import { type DateRangePreset, DATE_RANGE_OPTIONS, filterCandlesByRange, formatBacktestPeriod } from '@/lib/backtestDateRange';
import {
  BarChart3, TrendingUp, TrendingDown, AlertTriangle, Play, Settings,
  ChevronDown, ChevronRight, Info, X, Plus, Save, Trash2,
  Maximize2, Minimize2, Download, Layers, Target, Film, RefreshCw, Wifi,
  Shield, Zap, Activity, Calendar, HelpCircle,
} from 'lucide-react';
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from '@/components/ui/accordion';
import { AppSelect, type AppSelectOption } from '@/components/ui/app-select';
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from '@/components/ui/tooltip';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useIsMobile } from '@/hooks/use-mobile';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { showAdBeforeAction } from '@/lib/adService';

interface StockOption { symbol: string; name: string; yahoo_symbol: string; }

interface StrategyPreset {
  id: string;
  name: string;
  description: string;
  config: Partial<BacktestConfig>;
  /** Bumped whenever a preset's defaults change. Lets saved strategies
   *  warn the user if their saved version differs from the current built-in. */
  version?: number;
  isCustom?: boolean;
}

const BUILTIN_PRESETS: StrategyPreset[] = [
  { id: 'default', name: 'AI Ensemble', version: 1, description: 'RSI + MACD + Bollinger + ADX combined signals', config: { minConfidence: 0.45 } },
  { id: 'trend_follow', name: 'Trend Following', version: 1, description: 'SMA crossover with ADX filter for strong trends', config: { minConfidence: 0.5, stopLossATRMultiplier: 2.5, takeProfitATRMultiplier: 5, maxRiskPerTrade: 0.02 } },
  { id: 'mean_revert', name: 'Mean Reversion', version: 1, description: 'RSI oversold/overbought + Bollinger Band bounce', config: { minConfidence: 0.4, stopLossATRMultiplier: 1.5, takeProfitATRMultiplier: 3, maxRiskPerTrade: 0.015 } },
  { id: 'momentum', name: 'Momentum', version: 1, description: 'MACD histogram + volume surge breakout', config: { minConfidence: 0.45, stopLossATRMultiplier: 2, takeProfitATRMultiplier: 4.5, maxRiskPerTrade: 0.025 } },
  { id: 'conservative', name: 'Conservative', version: 1, description: 'High confidence only, tight stops, 1% risk/trade', config: { minConfidence: 0.6, stopLossATRMultiplier: 1.5, takeProfitATRMultiplier: 3, maxRiskPerTrade: 0.01 } },
  { id: 'aggressive', name: 'Aggressive', version: 1, description: 'Lower confidence threshold, wider targets, 3% risk', config: { minConfidence: 0.35, stopLossATRMultiplier: 1.5, takeProfitATRMultiplier: 6, maxRiskPerTrade: 0.03 } },
  { id: 'scalper', name: 'Scalper', version: 1, description: 'Tight stops & targets for quick trades, low commission', config: { minConfidence: 0.4, stopLossATRMultiplier: 1, takeProfitATRMultiplier: 2, maxRiskPerTrade: 0.01, commissionPct: 0.0005 } },
];

/** Lightweight, observational metadata for the strategy detail card.
 *  These are heuristic indicators (not advice), shown alongside the picker. */
const STRATEGY_META: Record<string, { risk: 1 | 2 | 3; winRateLabel: string; sparkline: string }> = {
  default:      { risk: 2, winRateLabel: '58%', sparkline: 'M0,28 L12,24 L24,26 L36,18 L48,20 L60,12 L72,14 L84,8 L96,10 L108,4' },
  trend_follow: { risk: 2, winRateLabel: '52%', sparkline: 'M0,30 L12,28 L24,22 L36,24 L48,16 L60,18 L72,10 L84,12 L96,6 L108,8' },
  mean_revert:  { risk: 2, winRateLabel: '61%', sparkline: 'M0,18 L12,24 L24,14 L36,22 L48,12 L60,20 L72,10 L84,18 L96,8 L108,16' },
  momentum:     { risk: 3, winRateLabel: '49%', sparkline: 'M0,28 L12,22 L24,26 L36,12 L48,18 L60,6 L72,14 L84,4 L96,10 L108,2' },
  conservative: { risk: 1, winRateLabel: '64%', sparkline: 'M0,24 L12,22 L24,20 L36,18 L48,16 L60,14 L72,12 L84,10 L96,9 L108,8' },
  aggressive:   { risk: 3, winRateLabel: '46%', sparkline: 'M0,26 L12,18 L24,28 L36,10 L48,22 L60,4 L72,16 L84,2 L96,12 L108,0' },
  scalper:      { risk: 3, winRateLabel: '55%', sparkline: 'M0,20 L12,16 L24,22 L36,14 L48,20 L60,12 L72,18 L84,10 L96,16 L108,8' },
};
const RISK_LABEL: Record<1 | 2 | 3, string> = { 1: 'Low risk', 2: 'Moderate risk', 3: 'High risk' };
const RISK_TONE: Record<1 | 2 | 3, string> = {
  1: 'text-gain bg-gain/10',
  2: 'text-primary bg-primary/10',
  3: 'text-warning bg-warning/10',
};

const BUILTIN_PRESET_EXPLAINERS: Record<string, { about: string; works: string; bestFor: string }> = {
  default: {
    about: 'AI Ensemble blends multiple technical signals instead of relying on one indicator.',
    works: 'It combines RSI momentum, MACD trend shifts, Bollinger Band extremes, and ADX trend strength, then only trades when combined confidence clears the threshold.',
    bestFor: 'Balanced testing across trending and choppy markets.',
  },
  trend_follow: {
    about: 'Trend Following tries to ride strong directional moves after a trend is confirmed.',
    works: 'It leans on moving-average direction and ADX strength, uses wider ATR stops, and targets larger moves while avoiding weak-trend noise.',
    bestFor: 'Markets with clean uptrends or downtrends.',
  },
  mean_revert: {
    about: 'Mean Reversion looks for stretched prices that may snap back toward their average.',
    works: 'It watches RSI overbought/oversold zones and Bollinger Band extremes, then uses tighter stops because reversal trades can fail quickly.',
    bestFor: 'Range-bound markets with repeated bounces.',
  },
  momentum: {
    about: 'Momentum targets breakout-style moves where price strength is accelerating.',
    works: 'It uses MACD histogram expansion and volume confirmation, with higher risk per trade and wider targets to capture fast follow-through.',
    bestFor: 'High-volume breakouts and strong continuation phases.',
  },
  conservative: {
    about: 'Conservative filters out weaker setups and keeps risk smaller.',
    works: 'It requires higher signal confidence, risks only 1% per trade, and uses tighter targets/stops to prioritize drawdown control.',
    bestFor: 'Lower-risk simulations and unstable market conditions.',
  },
  aggressive: {
    about: 'Aggressive accepts more trades and more volatility for higher upside attempts.',
    works: 'It lowers the confidence threshold, risks 3% per trade, and sets wider profit targets, which can improve gains but increases drawdowns.',
    bestFor: 'Strong market phases where you can tolerate larger swings.',
  },
  scalper: {
    about: 'Scalper is designed for quick entries and exits rather than long holds.',
    works: 'It uses tight ATR stops, smaller targets, and lower commission assumptions to model frequent short-duration trades.',
    bestFor: 'Short intervals and liquid markets with low trading costs.',
  },
};

const TEMPLATE_EXPLAINERS: Record<string, { about: string; works: string; bestFor: string }> = {
  'EMA Crossover': {
    about: 'A classic trend-following template using two Exponential Moving Averages (EMA 9 and EMA 21).',
    works: 'It opens a LONG when the fast EMA (9) crosses above the slow EMA (21) and exits when it crosses back below. Risk is controlled with a 2× ATR stop and a 1:3 risk-reward target.',
    bestFor: 'Trending stocks or indices on daily/4h timeframes. Struggles in sideways chop.',
  },
  'RSI Reversal': {
    about: 'A momentum-reversal template using the 14-period Relative Strength Index.',
    works: 'It enters LONG when RSI crosses back above 30 (recovering from oversold) and exits when RSI pushes above 70 (overbought). Stops are 3% and targets 6%.',
    bestFor: 'Range-bound markets where price oscillates between support and resistance.',
  },
  'Bollinger Bounce': {
    about: 'A mean-reversion template combining Bollinger Bands (20, 2σ) with RSI confirmation.',
    works: 'It enters LONG when price dips below the lower Bollinger Band AND RSI is under 35, then exits when price reaches the upper band. 4% stop, 1:2.5 RR target.',
    bestFor: 'Crypto pairs in ranging conditions with clear band touches.',
  },
  'MACD Momentum': {
    about: 'A trend + momentum template using MACD crossovers filtered by a 50-period SMA.',
    works: 'It enters LONG when the MACD line crosses above its signal AND price is above the 50 SMA (uptrend filter). Exits on bearish MACD cross. 1.5× ATR stop, 1:2 RR target.',
    bestFor: 'Stocks in clear medium-term uptrends; the SMA filter avoids counter-trend trades.',
  },
  'Triple EMA': {
    about: 'A confirmation-heavy trend template using EMA 9, EMA 21, and RSI.',
    works: 'It opens a LONG when EMA 9 crosses above EMA 21 AND RSI is above 50 (momentum confirmation), exits on the opposite EMA cross. 2× ATR stop, 1:2.5 RR target.',
    bestFor: 'Avoiding false EMA crosses during weak momentum or sideways markets.',
  },
  'Mean Reversion': {
    about: 'A pure mean-reversion template using SMA 20 + Bollinger Bands + RSI.',
    works: 'It enters LONG when price drops below the lower band AND RSI crosses above 25 (oversold bounce), then exits when price returns to the SMA 20. 5% stop, 10% target.',
    bestFor: 'Quality stocks with consistent reversion behavior; not for strong trends.',
  },
  'Scalper RSI': {
    about: 'A fast crypto scalping template using a 7-period RSI with EMA 20 trend filter.',
    works: 'It enters LONG on RSI crossing above 20 (deep oversold reversal) while price is above EMA 20, exits when RSI > 65. Tight 2% stop, 1:2 RR target.',
    bestFor: 'Liquid crypto pairs on 5m–15m timeframes with low fees.',
  },
  'BB Squeeze': {
    about: 'A breakout template combining Bollinger Bands with MACD histogram confirmation.',
    works: 'It enters LONG when price breaks above the upper Bollinger Band AND MACD histogram is positive, exits when price falls back below the middle band. 1.5× ATR stop, 1:3 RR target.',
    bestFor: 'Stocks coming out of low-volatility squeezes into expanding ranges.',
  },
};

function buildCustomExplainer(strat: StrategyDefinition): { about: string; works: string; bestFor: string } {
  const inds = strat.indicators?.map(i => `${i.type}${i.params?.period ? `(${i.params.period})` : ''}`).join(', ') || 'none';
  const entries = strat.entryConditions?.length || 0;
  const exits = strat.exitConditions?.length || 0;
  const sl = strat.stopLoss ? `${strat.stopLoss.value}${strat.stopLoss.type === 'percentage' ? '%' : strat.stopLoss.type === 'atr' ? '× ATR' : ''} stop` : 'no stop';
  const tp = strat.takeProfit ? `${strat.takeProfit.value}${strat.takeProfit.type === 'percentage' ? '%' : strat.takeProfit.type === 'rr_ratio' ? ':1 RR' : ''} target` : 'no target';
  return {
    about: `A user-saved ${strat.market} strategy built on: ${inds}.`,
    works: `It checks ${entries} entry rule${entries === 1 ? '' : 's'} to open a LONG and ${exits} exit rule${exits === 1 ? '' : 's'} to close, with ${sl} and ${tp}. Position size: ${strat.positionSizePct}% of capital.`,
    bestFor: 'The market conditions you originally designed it for — re-test on different timeframes to validate.',
  };
}

function loadCustomPresets(): StrategyPreset[] {
  try {
    const stored = localStorage.getItem('custom_backtest_presets');
    return stored ? JSON.parse(stored) : [];
  } catch { return []; }
}
function saveCustomPresets(presets: StrategyPreset[]) {
  localStorage.setItem('custom_backtest_presets', JSON.stringify(presets));
}

// ============ Last-run settings persistence ============
const LAST_PRESET_KEY = 'backtest_last_preset_v1';
const LAST_CUSTOM_KEY = 'backtest_last_custom_v1';

function loadLastSettings<T>(key: string): Partial<T> | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}
function saveLastSettings(key: string, data: unknown) {
  try { localStorage.setItem(key, JSON.stringify(data)); } catch { /* ignore quota */ }
}

// Adapter: StrategyResult (custom engine) → BacktestResult (legacy UI shape).
// Lets the existing preset-mode UI render results from v2 preset strategies
// without duplicating the equity / trade-table components.
function adaptStrategyResultToBacktest(s: StrategyResult): BacktestResult {
  const calmar = s.maxDrawdownPct > 0 ? s.totalReturnPct / s.maxDrawdownPct : 0;
  return {
    totalReturn: s.totalReturn,
    totalReturnPct: s.totalReturnPct,
    sharpeRatio: s.sharpeRatio,
    maxDrawdown: s.maxDrawdown,
    maxDrawdownPct: s.maxDrawdownPct,
    winRate: s.winRate,
    profitFactor: s.profitFactor,
    totalTrades: s.totalTrades,
    winningTrades: s.winningTrades,
    losingTrades: s.losingTrades,
    avgWin: s.avgWin,
    avgLoss: s.avgLoss,
    calmarRatio: calmar,
    equityCurve: s.equityCurve,
    trades: s.trades.map(t => ({
      entryTime: t.entryTime, exitTime: t.exitTime,
      entryPrice: t.entryPrice, exitPrice: t.exitPrice,
      side: t.side, quantity: t.quantity, pnl: t.pnl, pnlPct: t.pnlPct,
      signal: t.side === 'long' ? 'buy' : 'sell',
      confidence: 1,
      initialRisk: t.initialRisk,
    })),
    tearSheet: s.tearSheet,
  };
}



// ============ Premium Sub-Components ============

function GlassMetricCard({ label, value, sub, positive, icon }: { label: string; value: string; sub?: string; positive?: boolean; icon?: React.ReactNode }) {
  return (
    <div className="glass-card rounded-2xl p-3 group hover:scale-[1.02] transition-transform duration-200">
      <div className="flex items-center gap-1.5 mb-1">
        {icon && <span className="text-muted-foreground/60">{icon}</span>}
        <span className="text-[10px] text-muted-foreground tracking-wide uppercase">{label}</span>
      </div>
      <div className={`font-mono text-sm font-bold ${positive === undefined ? 'text-foreground' : positive ? 'text-gain' : 'text-loss'}`}>
        {value}
      </div>
      {sub && <div className="text-[9px] text-muted-foreground/70 mt-0.5 font-mono">{sub}</div>}
    </div>
  );
}

function formatTradeDate(timestamp: number) {
  return new Date(timestamp * 1000).toLocaleDateString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric',
  });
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
        background: { color: 'transparent' },
        textColor: 'hsl(215, 15%, 45%)',
        fontFamily: '"JetBrains Mono", monospace',
        fontSize: 10,
      },
      grid: {
        vertLines: { color: 'hsl(222, 30%, 10%)' },
        horzLines: { color: 'hsl(222, 30%, 10%)' },
      },
      rightPriceScale: { borderColor: 'hsl(222, 30%, 15%)', autoScale: true },
      timeScale: { borderColor: 'hsl(222, 30%, 15%)', timeVisible: true, rightOffset: 5 },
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

  const btnClass = "px-2.5 py-1.5 text-[10px] font-mono glass-card rounded-lg text-foreground/80 hover:text-foreground transition-colors";

  return (
    <div className="relative w-full h-full" style={{ minHeight: '200px' }}>
      <div ref={chartRef} className="w-full h-full touch-none" />
      <div className="absolute top-2.5 right-2.5 flex gap-1.5 z-10">
        <button onClick={() => zoomRange(0.25)} className={btnClass}>+</button>
        <button onClick={() => zoomRange(1)} className={btnClass}>−</button>
        <button onClick={fitAll} className={btnClass}>Fit</button>
        {onToggleFullscreen && (
          <button onClick={onToggleFullscreen} className={btnClass}>
            {fullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        )}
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
      layout: { background: { color: 'transparent' }, textColor: 'hsl(215, 15%, 45%)', fontFamily: '"JetBrains Mono", monospace', fontSize: 10 },
      grid: { vertLines: { color: 'hsl(222, 30%, 10%)' }, horzLines: { color: 'hsl(222, 30%, 10%)' } },
      rightPriceScale: { borderColor: 'hsl(222, 30%, 15%)' },
      timeScale: { borderColor: 'hsl(222, 30%, 15%)', timeVisible: true, rightOffset: 5 },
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
    <div className="glass-card rounded-2xl overflow-hidden">
      <div className="px-4 py-2.5 border-b border-border/30 flex items-center gap-2">
        <div className="w-6 h-6 rounded-lg bg-primary/10 flex items-center justify-center">
          <TrendingUp className="w-3.5 h-3.5 text-primary" />
        </div>
        <span className="text-xs font-semibold text-foreground">{label}</span>
      </div>
      <div style={{ height }} ref={ref} className="w-full" />
    </div>
  );
}

function TradesTable({ trades, symbol, mode, timeframe, presetName, presetDescription, config }: {
  trades: BacktestResult['trades'];
  symbol?: string;
  mode?: 'stocks' | 'crypto';
  timeframe?: string;
  presetName?: string;
  presetDescription?: string;
  config?: BacktestConfig;
}) {
  const presetStrategy: StrategyDefinition | null = (symbol && presetName) ? {
    name: presetName,
    description: presetDescription || '',
    market: mode === 'crypto' ? 'crypto' : 'stocks',
    indicators: [],
    entryConditions: [],
    exitConditions: [],
    stopLoss: { type: 'atr', value: config?.stopLossATRMultiplier ?? 2 },
    takeProfit: { type: 'rr_ratio', value: ((config?.takeProfitATRMultiplier ?? 4) / (config?.stopLossATRMultiplier ?? 2)) },
    initialCapital: config?.initialCapital ?? 100000,
    positionSizePct: (config?.maxRiskPerTrade ?? 0.02) * 100,
    commissionPct: config?.commissionPct ?? 0.001,
  } : null;

  return (
    <div className="overflow-auto max-h-64 scrollbar-thin">
      <table className="w-full text-[10px]">
        <thead className="sticky top-0 bg-card/90 backdrop-blur-sm">
          <tr className="text-muted-foreground/70 border-b border-border/30">
            <th className="text-left py-2 px-3 font-medium">Side</th>
            <th className="text-right py-2 px-3 font-medium">Entry</th>
            <th className="text-right py-2 px-3 font-medium">Exit</th>
            <th className="text-right py-2 px-3 hidden sm:table-cell font-medium">Qty</th>
            <th className="text-right py-2 px-3 font-medium">P&L</th>
            <th className="text-right py-2 px-3 hidden sm:table-cell font-medium">P&L %</th>
            <th className="text-right py-2 px-3 hidden md:table-cell font-medium">Conf</th>
            {presetStrategy && <th className="text-right py-2 px-3 font-medium">AI</th>}
          </tr>
        </thead>
        <tbody>
          {trades.map((t, i) => (
            <tr key={i} className="border-b border-border/20 hover:bg-primary/5 transition-colors">
              <td className={`py-2 px-3 font-semibold uppercase ${t.side === 'long' ? 'text-gain' : 'text-loss'}`}>
                <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] ${t.side === 'long' ? 'bg-gain/10' : 'bg-loss/10'}`}>
                  {t.side === 'long' ? <TrendingUp className="w-2.5 h-2.5" /> : <TrendingDown className="w-2.5 h-2.5" />}
                  {t.side === 'long' ? 'Buy' : 'Sell'}
                </span>
              </td>
              <td className="py-2 px-3 text-right font-mono">
                <div>{t.entryPrice.toFixed(2)}</div>
                <div className="text-[9px] text-muted-foreground/60 font-sans">{formatTradeDate(t.entryTime)}</div>
              </td>
              <td className="py-2 px-3 text-right font-mono">
                <div>{t.exitPrice.toFixed(2)}</div>
                <div className="text-[9px] text-muted-foreground/60 font-sans">{formatTradeDate(t.exitTime)}</div>
              </td>
              <td className="py-2 px-3 text-right font-mono hidden sm:table-cell">{t.quantity}</td>
              <td className={`py-2 px-3 text-right font-mono font-semibold ${t.pnl >= 0 ? 'text-gain' : 'text-loss'}`}>
                {t.pnl >= 0 ? '+' : ''}{t.pnl.toFixed(2)}
              </td>
              <td className={`py-2 px-3 text-right font-mono hidden sm:table-cell ${t.pnlPct >= 0 ? 'text-gain' : 'text-loss'}`}>
                {t.pnlPct >= 0 ? '+' : ''}{t.pnlPct.toFixed(2)}%
              </td>
              <td className="py-2 px-3 text-right font-mono hidden md:table-cell">{(t.confidence * 100).toFixed(0)}%</td>
              {presetStrategy && (
                <td className="py-2 px-3 text-right">
                  <ExplainTradeButton
                    symbol={symbol!}
                    mode={mode === 'crypto' ? 'crypto' : 'stocks'}
                    timeframe={timeframe}
                    strategy={presetStrategy}
                    trade={{
                      entryTime: t.entryTime,
                      exitTime: t.exitTime,
                      entryPrice: t.entryPrice,
                      exitPrice: t.exitPrice,
                      side: t.side,
                      quantity: t.quantity,
                      pnl: t.pnl,
                      pnlPct: t.pnlPct,
                      exitReason: 'signal',
                      duration: 0,
                    }}
                  />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function BacktestExplainer({ onClose }: { onClose: () => void }) {
  return (
    <div className="glass-card rounded-2xl p-4 space-y-3 animate-fade-in">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-primary/10 flex items-center justify-center">
            <Info className="w-4 h-4 text-primary" />
          </div>
          <h3 className="text-sm font-bold text-foreground">What is Backtesting?</h3>
        </div>
        <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-accent/50 text-muted-foreground hover:text-foreground transition-colors"><X className="w-4 h-4" /></button>
      </div>
      <div className="space-y-2.5 text-xs text-muted-foreground leading-relaxed">
        <p><strong className="text-foreground">Backtesting</strong> simulates a trading strategy on <em>historical data</em> to see how it would have performed.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div className="p-3 rounded-xl bg-primary/5 border border-primary/10">
            <span className="text-[10px] font-semibold text-foreground block mb-1">📊 How it works</span>
            <span className="text-[10px]">Replays past candles, generates buy/sell signals, and tracks simulated P&L.</span>
          </div>
          <div className="p-3 rounded-xl bg-primary/5 border border-primary/10">
            <span className="text-[10px] font-semibold text-foreground block mb-1">📈 Key Metrics</span>
            <span className="text-[10px]"><b>Sharpe</b> (risk-adj return), <b>Win Rate</b>, <b>Max Drawdown</b>, <b>Profit Factor</b>.</span>
          </div>
        </div>
        <p className="text-[10px] text-warning border-l-2 border-warning/40 pl-3 py-1">⚠️ Past performance ≠ future results. Always paper trade first.</p>
      </div>
    </div>
  );
}

function StrategyInfoButton({ title, description, about, works, bestFor }: { title: string; description: string; about?: string; works?: string; bestFor?: string }) {
  const { trackFeatureUse, unlockAchievement } = useGamificationContext();
  const handleOpenChange = (open: boolean) => {
    if (!open) return;
    try {
      const KEY = 'strategy_info_seen_titles';
      const seen: string[] = JSON.parse(localStorage.getItem(KEY) || '[]');
      if (!seen.includes(title)) {
        seen.push(title);
        localStorage.setItem(KEY, JSON.stringify(seen));
        trackFeatureUse('strategy_info_views').catch(() => {});
        if (seen.length >= 3) unlockAchievement('strategy_info_3').catch(() => {});
        if (seen.length >= 7) unlockAchievement('strategy_info_all').catch(() => {});
      }
    } catch {}
  };
  return (
    <Popover onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          onClick={(event) => event.stopPropagation()}
          className="inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full border border-primary/20 bg-primary/10 text-primary hover:bg-primary/15 transition-colors"
          aria-label={`Learn about ${title}`}
        >
          <Info className="w-3 h-3" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-72 rounded-2xl border-border/30 glass-card-strong p-3" align="start" onClick={(event) => event.stopPropagation()}>
        <div className="space-y-2.5">
          <div>
            <h4 className="text-xs font-bold text-foreground">{title}</h4>
            <p className="text-[10px] text-muted-foreground leading-relaxed mt-1">{description}</p>
          </div>
          <div className="space-y-2 text-[10px] leading-relaxed">
            <div className="rounded-xl bg-primary/5 border border-primary/10 p-2.5">
              <span className="block font-semibold text-foreground mb-0.5">What it is</span>
              <span className="text-muted-foreground">{about || 'A saved custom strategy using your selected indicators, entry rules, exit rules, and risk settings.'}</span>
            </div>
            <div className="rounded-xl bg-gain/5 border border-gain/10 p-2.5">
              <span className="block font-semibold text-foreground mb-0.5">How it works</span>
              <span className="text-muted-foreground">{works || 'The backtester replays historical candles, checks your entry rules, opens simulated trades, then exits using your exit rules, stop loss, or take profit.'}</span>
            </div>
            <div className="rounded-xl bg-warning/5 border border-warning/10 p-2.5">
              <span className="block font-semibold text-foreground mb-0.5">Best for</span>
              <span className="text-muted-foreground">{bestFor || 'Testing your own idea before using it in live or paper trading.'}</span>
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

// ============ Strategy Builder Sub-Components ============

const SOURCES: { value: ConditionSource; label: string }[] = [
  { value: 'price', label: 'Price' }, { value: 'ema1', label: 'EMA 1' }, { value: 'ema2', label: 'EMA 2' },
  { value: 'sma1', label: 'SMA 1' }, { value: 'sma2', label: 'SMA 2' }, { value: 'rsi', label: 'RSI' },
  { value: 'macd_line', label: 'MACD Line' }, { value: 'macd_signal', label: 'MACD Signal' },
  { value: 'macd_histogram', label: 'MACD Hist' }, { value: 'bb_upper', label: 'BB Upper' },
  { value: 'bb_lower', label: 'BB Lower' }, { value: 'bb_middle', label: 'BB Middle' }, { value: 'value', label: 'Value' },
];

const OPERATORS: { value: ConditionOperator; label: string }[] = [
  { value: '>', label: '>' }, { value: '<', label: '<' },
  { value: 'crosses_above', label: 'Crosses Above' }, { value: 'crosses_below', label: 'Crosses Below' },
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
    <div className="glass-card flex flex-wrap items-center gap-1.5 p-2.5 rounded-xl">
      <AppSelect mini value={condition.left} onChange={v => onChange({ ...condition, left: v as ConditionSource })} options={leftOptions} />
      <span className="text-primary/60 text-[9px] font-bold">→</span>
      <AppSelect mini value={condition.operator} onChange={v => onChange({ ...condition, operator: v as ConditionOperator })} options={opOptions} />
      <span className="text-primary/60 text-[9px] font-bold">→</span>
      <AppSelect mini value={condition.right} onChange={v => onChange({ ...condition, right: v as ConditionSource })} options={rightOptions} />
      {condition.right === 'value' && (
        <input type="number" value={condition.rightValue ?? 0}
          onChange={e => onChange({ ...condition, rightValue: Number(e.target.value) })}
          className="glass-input text-foreground text-[10px] font-mono px-2 py-1 rounded-lg w-16" />
      )}
      <button onClick={onRemove} className="p-1.5 rounded-lg text-loss/40 hover:text-loss hover:bg-loss/10 transition-colors ml-auto">
        <Trash2 className="w-3 h-3" />
      </button>
    </div>
  );
}

function IndicatorBadge({ config, onRemove }: { config: IndicatorConfig; onRemove: () => void }) {
  const params = Object.entries(config.params).map(([k, v]) => `${k}=${v}`).join(', ');
  return (
    <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-primary/10 text-primary rounded-xl text-[10px] font-mono border border-primary/15 hover:bg-primary/15 transition-colors group">
      <Layers className="w-3 h-3 opacity-60" />
      <span className="font-medium">{config.type}({params})</span>
      <button onClick={onRemove} className="ml-1 text-primary/30 hover:text-loss opacity-0 group-hover:opacity-100 transition-opacity">
        <Trash2 className="w-3 h-3" />
      </button>
    </div>
  );
}

// ============ Section Header ============
function SectionHeader({ icon, title, color, action }: { icon: React.ReactNode; title: string; color?: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between mb-2">
      <div className="flex items-center gap-2">
        <div className={`w-6 h-6 rounded-lg flex items-center justify-center ${color || 'bg-primary/10'}`}>
          {icon}
        </div>
        <span className="text-[11px] font-bold text-foreground tracking-wide uppercase">{title}</span>
      </div>
      {action}
    </div>
  );
}

// ============ Main Page ============

export default function BacktestPage() {
  const { gateWithAd: gatePresetBacktest, showLowCreditsPopup: showPresetPopup, showConfirmPopup: showPresetConfirm, handleConfirm: handlePresetConfirm, dismissConfirm: dismissPresetConfirm, handleWatchAd: handlePresetAd, dismissPopup: dismissPresetPopup, credits: presetCredits, creditCost: presetCost } = useRewardedAd('Preset Backtest', 1);
  const { gateWithAd: gateCustomBacktest, showLowCreditsPopup: showCustomPopup, showConfirmPopup: showCustomConfirm, handleConfirm: handleCustomConfirm, dismissConfirm: dismissCustomConfirm, handleWatchAd: handleCustomAd, dismissPopup: dismissCustomPopup, credits: customCredits, creditCost: customCost } = useRewardedAd('Custom Backtest', 2);
  const isMobile = useIsMobile();
  const { awardXP, unlockAchievement } = useGamificationContext();
  const [mode, setMode] = useState<'preset' | 'custom'>('preset');

  // ---- Hydrate last-run settings (preset + custom) ----
  const lastPreset = useMemo(() => loadLastSettings<any>(LAST_PRESET_KEY) ?? {}, []);
  const lastCustom = useMemo(() => loadLastSettings<any>(LAST_CUSTOM_KEY) ?? {}, []);

  // ---- Preset mode state ----
  const [assetType, setAssetType] = useState<'crypto' | 'stock'>(lastPreset.assetType ?? 'stock');
  const [presetSymbol, setPresetSymbol] = useState(lastPreset.presetSymbol ?? 'NIFTY 50');
  const [presetInterval, setPresetInterval] = useState(lastPreset.presetInterval ?? '1d');
  const [presetRunning, setPresetRunning] = useState(false);
  const [presetResult, setPresetResult] = useState<BacktestResult | null>(null);
  const [presetRegime, setPresetRegime] = useState<'trending' | 'ranging' | 'volatile' | null>(null);
  const [presetError, setPresetError] = useState<string | null>(null);
  const [showConfig, setShowConfig] = useState(false);
  const [showExplainer, setShowExplainer] = useState(false);
  const [stockOptions, setStockOptions] = useState<StockOption[]>([]);
  const [selectedPreset, setSelectedPreset] = useState(lastPreset.selectedPreset ?? 'default');
  const [assetPack, setAssetPack] = useState<AssetPackId>(lastPreset.assetPack ?? 'auto');
  // Phase C — entry filters. Off by default so existing presets behave the same.
  const [filterVolume, setFilterVolume] = useState<boolean>(lastPreset.filterVolume ?? false);
  const [filterSession, setFilterSession] = useState<boolean>(lastPreset.filterSession ?? false);
  const [filterRegime, setFilterRegime] = useState<'off' | 'trending' | 'ranging'>(lastPreset.filterRegime ?? 'off');
  const [customPresets, setCustomPresets] = useState<StrategyPreset[]>(() => loadCustomPresets());
  const [showCreateStrategy, setShowCreateStrategy] = useState(false);
  const [newStrategyName, setNewStrategyName] = useState('');
  const [newStrategyDesc, setNewStrategyDesc] = useState('');
  const [fullscreenChart, setFullscreenChart] = useState(false);
  const [presetDataTimestamp, setPresetDataTimestamp] = useState<number | null>(null);
  const [presetCandleCount, setPresetCandleCount] = useState(0);
  const [presetDateRange, setPresetDateRange] = useState<DateRangePreset>(lastPreset.presetDateRange ?? '3m');
  const [presetPeriodLabel, setPresetPeriodLabel] = useState('');
  const [presetConfig, setPresetConfig] = useState<BacktestConfig>(lastPreset.presetConfig ?? {
    initialCapital: 100000,
    maxRiskPerTrade: 0.02,
    minConfidence: 0.45,
    stopLossATRMultiplier: 2,
    takeProfitATRMultiplier: 4,
    commissionPct: 0.001,
    slippagePct: 0.001,
  });

  // ---- Custom mode state ----
  const [strategy, setStrategy] = useState<StrategyDefinition>(lastCustom.strategy ?? { ...STRATEGY_TEMPLATES[0] });
  const [customResult, setCustomResult] = useState<StrategyResult | null>(null);
  const [customRunning, setCustomRunning] = useState(false);
  const [customError, setCustomError] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [customSymbol, setCustomSymbol] = useState(lastCustom.customSymbol ?? 'NIFTY 50');
  const [customInterval, setCustomInterval] = useState(lastCustom.customInterval ?? '1d');
  
  const [addIndicatorOpen, setAddIndicatorOpen] = useState(false);
  const [newIndType, setNewIndType] = useState<IndicatorType>('EMA');
  const [newIndParams, setNewIndParams] = useState<Record<string, number>>({ ...DEFAULT_INDICATOR_PARAMS.EMA });
  const [fullscreenCustomChart, setFullscreenCustomChart] = useState<'equity' | 'drawdown' | null>(null);
  const [customDataTimestamp, setCustomDataTimestamp] = useState<number | null>(null);
  const [customCandleCount, setCustomCandleCount] = useState(0);
  const [customDateRange, setCustomDateRange] = useState<DateRangePreset>('3m');
  const [customPeriodLabel, setCustomPeriodLabel] = useState('');
  const [savedStrategies, setSavedStrategies] = useState<StrategyDefinition[]>(() => {
    try { return JSON.parse(localStorage.getItem('saved_strategies') || '[]'); } catch { return []; }
  });

  // ---- Optimizer state (Phase E) ----
  // We cache the candles + market context from the last successful backtest run
  // so the optimizer doesn't have to refetch from the network for every grid
  // sweep. The optimizer always reuses these — keeps the comparison apples-to-apples.
  const [optimizerOpen, setOptimizerOpen] = useState(false);
  const [optSelections, setOptSelections] = useState<ParamRangeSelection[]>([]);
  const [optRunning, setOptRunning] = useState(false);
  const [optProgress, setOptProgress] = useState<{ done: number; total: number } | null>(null);
  const [optOutcome, setOptOutcome] = useState<OptimizationOutcome | null>(null);
  const [optError, setOptError] = useState<string | null>(null);
  const lastRunCandlesRef = useRef<OHLCV[] | null>(null);
  const lastRunContextRef = useRef<{ chargeMarket: ChargeMarket; usdInrRate: number } | null>(null);

  useEffect(() => {
    if (mode === 'custom') setSidebarOpen(true);
  }, [mode]);

  const allPresets = [...BUILTIN_PRESETS, ...customPresets];

  // Memoized option lists
  const cryptoOptions: AppSelectOption[] = useMemo(() => CRYPTO_PAIRS.map(p => ({ value: p.symbol, label: p.label })), []);
  const stockSelectOptions: AppSelectOption[] = useMemo(() => stockOptions.map(s => ({ value: s.symbol, label: s.symbol, sublabel: s.name })), [stockOptions]);
  const indicatorTypeOptions: AppSelectOption[] = useMemo(() => (['EMA', 'SMA', 'RSI', 'MACD', 'BollingerBands', 'ATR'] as IndicatorType[]).map(t => ({ value: t, label: t })), []);
  const slTypeOptions: AppSelectOption[] = useMemo(() => [{ value: 'percentage', label: '% Based' }, { value: 'atr', label: 'ATR ×' }], []);
  const tpTypeOptions: AppSelectOption[] = useMemo(() => [{ value: 'percentage', label: '% Based' }, { value: 'rr_ratio', label: 'R:R Ratio' }], []);
  const cryptoIntervalOptions: AppSelectOption[] = useMemo(() => [{ value: '1m', label: '1m' }, { value: '5m', label: '5m' }, { value: '15m', label: '15m' }, { value: '1h', label: '1H' }, { value: '4h', label: '4H' }, { value: '1d', label: '1D' }], []);
  const stockIntervalOptions: AppSelectOption[] = useMemo(() => [{ value: '1m', label: '1m' }, { value: '5m', label: '5m' }, { value: '15m', label: '15m' }, { value: '1h', label: '1H' }, { value: '4h', label: '4H' }, { value: '1d', label: '1D' }, { value: '1w', label: '1W' }, { value: '1M', label: '1M' }, { value: '3M', label: '3M' }, { value: '6M', label: '6M' }, { value: '1Y', label: '1Y' }], []);

  useEffect(() => {
    if (mode === 'preset' && assetType !== 'stock') return;
    if (mode === 'custom' && strategy.market !== 'stocks') return;
    (async () => {
      const { data } = await supabase.from('watchlist_stocks').select('symbol, name, yahoo_symbol').eq('is_active', true).order('symbol');
      if (data) setStockOptions(data as StockOption[]);
    })();
  }, [mode, assetType, strategy.market]);

  useEffect(() => {
    setPresetResult(null); setPresetError(null); setPresetDataTimestamp(null); setPresetCandleCount(0);
  }, [presetSymbol, presetInterval, assetType, selectedPreset]);

  useEffect(() => {
    setCustomResult(null); setCustomError(null); setCustomDataTimestamp(null); setCustomCandleCount(0);
  }, [customSymbol, customInterval, strategy.market, strategy.indicators, strategy.entryConditions, strategy.exitConditions]);

  const applyPreset = (presetId: string) => {
    setSelectedPreset(presetId);
    const preset = allPresets.find(p => p.id === presetId);
    if (preset) setPresetConfig(prev => ({ ...prev, ...preset.config }));
  };

  const saveCurrentAsPreset = () => {
    if (!newStrategyName.trim()) return;
    const newPreset: StrategyPreset = {
      id: `custom_${Date.now()}`, name: newStrategyName.trim(),
      description: newStrategyDesc.trim() || 'Custom strategy',
      config: { ...presetConfig }, version: 1, isCustom: true,
    };
    const updated = [...customPresets, newPreset];
    setCustomPresets(updated); saveCustomPresets(updated);
    setSelectedPreset(newPreset.id); setNewStrategyName(''); setNewStrategyDesc(''); setShowCreateStrategy(false);
  };

  const deleteCustomPreset = (id: string) => {
    const updated = customPresets.filter(p => p.id !== id);
    setCustomPresets(updated); saveCustomPresets(updated);
    if (selectedPreset === id) setSelectedPreset('default');
  };

  const runPresetTest = async (): Promise<boolean> => {
    setPresetRunning(true); setPresetError(null); setPresetResult(null);
    try {
      let allCandles: OHLCV[];
      if (assetType === 'crypto') {
        const raw = await fetchKlines(presetSymbol, presetInterval, 1000);
        allCandles = raw.map(c => ({ time: c.time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume }));
      } else {
        const tfMap: Record<string, string> = { '1m': '1m', '5m': '5m', '15m': '15m', '1h': '1H', '4h': '4H', '1d': '1D', '1w': '1W', '1M': '1M', '3M': '3M', '6M': '6M', '1Y': '1Y' };
        const tf = tfMap[presetInterval] || '1D';
        const selectedStock = stockOptions.find(stock => stock.symbol === presetSymbol);
        const yahooSymbol = selectedStock?.yahoo_symbol || presetSymbol;
        const data = await fetchYahooFinanceData(yahooSymbol, tf, true, undefined, true, true);
        allCandles = data.candles.map(c => ({ time: c.time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume }));
      }
      const candles = filterCandlesByRange(allCandles, presetDateRange);
      setPresetCandleCount(candles.length); setPresetDataTimestamp(Date.now());
      setPresetPeriodLabel(formatBacktestPeriod(candles));
      if (candles.length < 80) { setPresetError(`Only ${candles.length} candles in selected range. Need ≥80. Try a longer date range or shorter interval.`); return false; }
      // Pick realistic broker fees + slippage / risk profile from the active
      // Asset-Class Pack. 'auto' resolves via symbol heuristics.
      const usdToInr = useCryptoStore.getState().usdToInr;
      const selectedStockMeta = stockOptions.find(s => s.symbol === presetSymbol);
      const yahooSymbol = selectedStockMeta?.yahoo_symbol || presetSymbol;
      const pack = resolveActivePack(assetPack, assetType, assetType === 'crypto' ? undefined : yahooSymbol);
      const usdInrRate = pack.chargeMarket === 'in_stock' ? 1 : usdToInr;
      const chargeMarket: ChargeMarket = pack.chargeMarket;
      // Effective config = preset values overridden by pack-calibrated
      // commission/slippage/risk and ATR stop bias for noisier assets.
      const effectiveConfig: BacktestConfig = {
        ...presetConfig,
        commissionPct: pack.commissionPct,
        slippagePct: pack.slippagePct,
        maxRiskPerTrade: Math.min(presetConfig.maxRiskPerTrade, pack.maxRiskPerTrade),
        stopLossATRMultiplier: presetConfig.stopLossATRMultiplier * pack.atrStopMultiplierBias,
      };
      // ---- v2 engine route: presets with a full StrategyDefinition run
      // through the custom rule engine; AI Ensemble keeps the legacy ensemble. ----
      let backtestResult: BacktestResult;
      if (hasV2Strategy(selectedPreset)) {
        const v2 = getPresetStrategy(selectedPreset)!;
        // Build entry filters from UI toggles. Only attach the keys the user enabled
        // so an "off" filter is truly absent (no perf cost, no behavior change).
        const entryFilters: StrategyDefinition['entryFilters'] = {};
        if (filterVolume) entryFilters.volumeMultiple = 1.5;
        if (filterSession) entryFilters.allowedWindowsIST = [{ start: '09:30', end: '15:00' }];
        if (filterRegime === 'trending') entryFilters.minADX = 20;
        if (filterRegime === 'ranging') entryFilters.maxADX = 20;
        const hasAnyFilter = Object.keys(entryFilters).length > 0;
        const v2Strategy: StrategyDefinition = {
          ...v2,
          market: assetType === 'crypto' ? 'crypto' : 'stocks',
          commissionPct: pack.commissionPct,
          slippagePct: pack.slippagePct,
          stopLoss: { ...v2.stopLoss, value: v2.stopLoss.value * pack.atrStopMultiplierBias },
          chargeMarket,
          usdInrRate,
          entryFilters: hasAnyFilter ? entryFilters : undefined,
        };
        const stratResult = await runCustomStrategyAsync(candles, v2Strategy);
        backtestResult = adaptStrategyResultToBacktest(stratResult);
        setPresetRegime(stratResult.detectedRegime ?? null);
      } else {
        backtestResult = runBacktest(candles, { ...effectiveConfig, chargeMarket, usdInrRate });
        setPresetRegime(null);
      }
      await showAdBeforeAction();
      setPresetResult(backtestResult);
      saveLastSettings(LAST_PRESET_KEY, { assetType, presetSymbol, presetInterval, selectedPreset, assetPack, presetDateRange, presetConfig, filterVolume, filterSession, filterRegime });
      awardXP('BACKTEST_USED').catch(() => {});
      unlockAchievement('used_backtest').catch(() => {});
      return true;
    } catch (e: any) { setPresetError(e.message || 'Backtest failed'); return false; }
    finally { setPresetRunning(false); }
  };

  const updateStrategy = useCallback((partial: Partial<StrategyDefinition>) => {
    setStrategy(prev => ({ ...prev, ...partial }));
  }, []);

  const addIndicator = () => {
    updateStrategy({ indicators: [...strategy.indicators, { type: newIndType, params: { ...newIndParams } }] });
    setAddIndicatorOpen(false);
  };
  const removeIndicator = (idx: number) => updateStrategy({ indicators: strategy.indicators.filter((_, i) => i !== idx) });

  const addCondition = (type: 'entry' | 'exit') => {
    const newCond: RuleCondition = { id: Date.now().toString(), left: 'price', operator: '>', right: 'sma1' };
    if (type === 'entry') updateStrategy({ entryConditions: [...strategy.entryConditions, newCond] });
    else updateStrategy({ exitConditions: [...strategy.exitConditions, newCond] });
  };
  const updateCondition = (type: 'entry' | 'exit', idx: number, cond: RuleCondition) => {
    const arr = type === 'entry' ? [...strategy.entryConditions] : [...strategy.exitConditions];
    arr[idx] = cond;
    if (type === 'entry') updateStrategy({ entryConditions: arr }); else updateStrategy({ exitConditions: arr });
  };
  const removeCondition = (type: 'entry' | 'exit', idx: number) => {
    if (type === 'entry') updateStrategy({ entryConditions: strategy.entryConditions.filter((_, i) => i !== idx) });
    else updateStrategy({ exitConditions: strategy.exitConditions.filter((_, i) => i !== idx) });
  };

  const loadTemplate = (template: StrategyDefinition) => {
    setStrategy({ ...template }); setCustomSymbol(template.market === 'crypto' ? 'BTCUSDT' : 'NIFTY 50'); setCustomResult(null);
  };
  const saveStrategy = () => {
    const updated = [...savedStrategies.filter(s => s.name !== strategy.name), { ...strategy }];
    setSavedStrategies(updated); localStorage.setItem('saved_strategies', JSON.stringify(updated));
    awardXP('SAVE_STRATEGY').catch(() => {});
    unlockAchievement('used_strategy').catch(() => {});
  };
  const deleteStrategy = (name: string) => {
    const updated = savedStrategies.filter(s => s.name !== name);
    setSavedStrategies(updated); localStorage.setItem('saved_strategies', JSON.stringify(updated));
  };

  const runCustomTest = async (): Promise<boolean> => {
    setCustomRunning(true); setCustomError(null); setCustomResult(null);
    try {
      let allCandles: OHLCV[];
      if (strategy.market === 'crypto') {
        const raw = await fetchKlines(customSymbol, customInterval, 1000);
        allCandles = raw.map(c => ({ time: c.time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume }));
      } else {
        const tfMap: Record<string, string> = { '1m': '1m', '5m': '5m', '15m': '15m', '1h': '1H', '4h': '4H', '1d': '1D', '1w': '1W', '1M': '1M', '3M': '3M', '6M': '6M', '1Y': '1Y' };
        const tf = tfMap[customInterval] || '1D';
        const selectedStock = stockOptions.find(stock => stock.symbol === customSymbol);
        const yahooSymbol = selectedStock?.yahoo_symbol || customSymbol;
        const data = await fetchYahooFinanceData(yahooSymbol, tf, true, undefined, true, true);
        allCandles = data.candles.map(c => ({ time: c.time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume }));
      }
      const candles = filterCandlesByRange(allCandles, customDateRange);
      setCustomCandleCount(candles.length); setCustomDataTimestamp(Date.now());
      setCustomPeriodLabel(formatBacktestPeriod(candles));
      if (candles.length < 80) { setCustomError(`Only ${candles.length} candles in selected range. Need ≥80. Try a longer date range or shorter interval.`); return false; }
      const usdToInr = useCryptoStore.getState().usdToInr;
      let chargeMarket: ChargeMarket;
      let usdInrRate = 1;
      if (strategy.market === 'crypto') {
        chargeMarket = 'crypto'; usdInrRate = usdToInr;
      } else {
        const selectedStock = stockOptions.find(s => s.symbol === customSymbol);
        const yahooSymbol = selectedStock?.yahoo_symbol || customSymbol;
        if (isIndianYahooSymbol(yahooSymbol)) chargeMarket = 'in_stock';
        else { chargeMarket = 'us_stock'; usdInrRate = usdToInr; }
      }
      const stratResult = await runCustomStrategyAsync(candles, { ...strategy, chargeMarket, usdInrRate });
      await showAdBeforeAction();
      setCustomResult(stratResult);
      lastRunCandlesRef.current = candles;
      lastRunContextRef.current = { chargeMarket, usdInrRate };
      saveLastSettings(LAST_CUSTOM_KEY, { customSymbol, customInterval, customDateRange, strategy });
      awardXP('BACKTEST_USED').catch(() => {});
      unlockAchievement('used_backtest').catch(() => {});
      return true;
    } catch (e: any) { setCustomError(e.message || 'Backtest failed'); return false; }
    finally { setCustomRunning(false); if (isMobile) setSidebarOpen(false); }
  };

  // ---- Optimizer handlers (Phase E) ----
  // Available params depend on the current strategy (e.g. RSI knobs only
  // appear when RSI is in the indicator list). Recomputed per render so the
  // selector list stays in sync as the user edits indicators.
  const availableOptParams = useMemo(
    () => OPTIMIZABLE_PARAMS.filter(p => p.isApplicable(strategy)),
    [strategy],
  );

  const toggleOptParam = (id: string) => {
    setOptSelections(prev => {
      if (prev.some(s => s.id === id)) return prev.filter(s => s.id !== id);
      const def = OPTIMIZABLE_PARAMS.find(p => p.id === id);
      if (!def) return prev;
      if (prev.length >= 3) return prev; // hard-cap at 3 axes to keep grid small
      return [...prev, { id, min: def.defaultMin, max: def.defaultMax, step: def.defaultStep }];
    });
  };

  const updateOptSelection = (id: string, patch: Partial<ParamRangeSelection>) => {
    setOptSelections(prev => prev.map(s => s.id === id ? { ...s, ...patch } : s));
  };

  const runOptimizer = async () => {
    const candles = lastRunCandlesRef.current;
    const ctx = lastRunContextRef.current;
    if (!candles || !ctx) {
      setOptError('Run a backtest first — the optimizer reuses the same candles.');
      return;
    }
    if (optSelections.length === 0) {
      setOptError('Select at least one parameter to sweep.');
      return;
    }
    setOptError(null); setOptRunning(true); setOptOutcome(null); setOptProgress({ done: 0, total: 0 });
    try {
      const outcome = await runGridOptimization(
        candles,
        { ...strategy, chargeMarket: ctx.chargeMarket, usdInrRate: ctx.usdInrRate },
        optSelections,
        (done, total) => setOptProgress({ done, total }),
      );
      setOptOutcome(outcome);
    } catch (e: any) {
      setOptError(e?.message || 'Optimization failed');
    } finally {
      setOptRunning(false);
    }
  };

  const adoptOptResult = async (r: OptimizationRunResult) => {
    setStrategy(prev => applyParamsToStrategy(prev, r.params));
    setOptimizerOpen(false);
    try {
      const { toast } = await import('sonner');
      toast.success('Parameters applied — re-run backtest to confirm');
    } catch { /* sonner not loaded */ }
  };



  const downloadCSV = async () => {
    if (!customResult) return;
    const csv = exportTradesCSV(customResult.trades);
    const filename = `${strategy.name.replace(/\s+/g, '_')}_trades.csv`;
    try {
      const { saveCSV } = await import('@/lib/csvExport');
      await saveCSV(csv, filename);
      const { toast } = await import('sonner');
      toast.success('CSV saved to Documents folder', { description: filename });
      unlockAchievement('used_export').catch(() => {});
    } catch (err: any) {
      const { toast } = await import('sonner');
      toast.error('CSV export failed', { description: err?.message || 'Unknown error' });
    }
  };

  const downloadPresetCSV = async () => {
    if (!presetResult) return;
    const header = 'Entry Time,Exit Time,Side,Entry Price,Exit Price,Quantity,P&L,P&L %,Signal,Confidence\n';
    const rows = presetResult.trades.map(t =>
      `${new Date(t.entryTime).toISOString()},${new Date(t.exitTime).toISOString()},${t.side},${t.entryPrice.toFixed(2)},${t.exitPrice.toFixed(2)},${t.quantity},${t.pnl.toFixed(2)},${t.pnlPct.toFixed(2)}%,${t.signal},${(t.confidence * 100).toFixed(1)}%`
    ).join('\n');
    const csv = header + rows;
    const filename = `${presetSymbol.replace(/\s+/g, '_')}_${presetInterval}_backtest.csv`;
    try {
      const { saveCSV } = await import('@/lib/csvExport');
      await saveCSV(csv, filename);
      const { toast } = await import('sonner');
      toast.success('CSV saved to Documents folder', { description: filename });
      unlockAchievement('used_export').catch(() => {});
    } catch (err: any) {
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
        <div className="flex items-center justify-between px-4 py-3 border-b border-border/30 glass-card-strong">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-primary/10 flex items-center justify-center">
              <TrendingUp className="w-4 h-4 text-primary" />
            </div>
            <h3 className="text-sm font-bold text-foreground">Equity Curve</h3>
            <span className="text-[10px] text-muted-foreground font-mono">{presetResult.totalTrades} trades</span>
          </div>
          <button onClick={() => setFullscreenChart(false)} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-xl glass-card text-foreground hover:bg-accent/50 transition-colors">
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
        <div className="flex items-center justify-between px-4 py-3 border-b border-border/30 glass-card-strong">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-primary/10 flex items-center justify-center">
              <TrendingUp className="w-4 h-4 text-primary" />
            </div>
            <h3 className="text-sm font-bold text-foreground">{isEquity ? 'Equity Curve' : 'Drawdown'}</h3>
          </div>
          <button onClick={() => setFullscreenCustomChart(null)} className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-xl glass-card text-foreground hover:bg-accent/50 transition-colors">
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
      <div className="flex-1 overflow-y-auto overscroll-contain px-3 py-4 space-y-5 scrollbar-thin" style={{ WebkitOverflowScrolling: 'touch' }}>
        {/* Strategy Name */}
        <div className="space-y-1.5">
          <label className="text-[11px] text-muted-foreground/80 font-medium">Strategy name</label>
          <input
            type="text"
            value={strategy.name}
            onChange={e => updateStrategy({ name: e.target.value })}
            className="w-full text-foreground text-[14px] font-semibold px-3.5 py-2.5 rounded-xl"
            style={{
              background: 'hsl(var(--card) / 0.7)',
              border: '1px solid hsl(var(--border) / 0.4)',
              boxShadow: '0 1px 0 hsl(var(--foreground) / 0.025) inset',
            }}
          />
        </div>

        {/* Templates */}
        <section className="space-y-2.5">
          <div className="flex items-baseline justify-between">
            <h3 className="text-[13px] font-semibold text-foreground tracking-tight">Templates</h3>
            <span className="text-[10.5px] text-muted-foreground/70">{STRATEGY_TEMPLATES.length} presets</span>
          </div>
          <div
            className="rounded-2xl p-2.5"
            style={{
              background: 'hsl(var(--card) / 0.5)',
              border: '1px solid hsl(var(--border) / 0.3)',
            }}
          >
            <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto overscroll-contain scrollbar-thin">
              {STRATEGY_TEMPLATES.map(t => {
                const active = strategy.name === t.name;
                return (
                  <button
                    key={t.name}
                    onClick={() => loadTemplate(t)}
                    className={`px-3 py-1.5 text-[11.5px] rounded-lg min-h-[32px] active:scale-[0.97] transition-all ${
                      active ? 'text-primary font-semibold' : 'text-muted-foreground/85 hover:text-foreground font-medium'
                    }`}
                    style={
                      active
                        ? {
                            background: 'linear-gradient(180deg, hsl(var(--primary) / 0.16), hsl(var(--primary) / 0.08))',
                            border: '1px solid hsl(var(--primary) / 0.3)',
                          }
                        : {
                            background: 'hsl(var(--secondary) / 0.5)',
                            border: '1px solid transparent',
                          }
                    }
                    title={t.description}
                  >
                    {t.name}
                  </button>
                );
              })}
            </div>
          </div>
          {savedStrategies.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {savedStrategies.map(s => (
                <div key={s.name} className="flex items-center gap-0.5">
                  <button
                    onClick={() => loadTemplate(s)}
                    className="px-3 py-1.5 text-[11px] rounded-lg text-foreground font-medium"
                    style={{
                      background: 'hsl(var(--secondary) / 0.6)',
                      border: '1px solid hsl(var(--border) / 0.3)',
                    }}
                  >
                    {s.name}
                  </button>
                  <button onClick={() => deleteStrategy(s.name)} className="p-1 text-loss/40 hover:text-loss transition-colors">
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Market & Asset */}
        <section className="space-y-3">
          <h3 className="text-[13px] font-semibold text-foreground tracking-tight">Market</h3>
          <div
            className="rounded-2xl p-3.5 space-y-3.5"
            style={{
              background: 'hsl(var(--card) / 0.7)',
              border: '1px solid hsl(var(--border) / 0.35)',
              boxShadow: '0 1px 0 hsl(var(--foreground) / 0.03) inset',
            }}
          >
            {/* Market segmented control */}
            <div className="space-y-1.5">
              <label className="text-[11px] text-muted-foreground/80 font-medium">Asset class</label>
              <div
                className="relative grid grid-cols-2 p-1 rounded-xl"
                style={{
                  background: 'hsl(var(--secondary) / 0.6)',
                  border: '1px solid hsl(var(--border) / 0.3)',
                }}
              >
                <div
                  className="absolute top-1 bottom-1 w-[calc(50%-4px)] rounded-lg transition-transform duration-300 ease-out"
                  style={{
                    transform: strategy.market === 'crypto' ? 'translateX(0)' : 'translateX(calc(100% + 8px))',
                    background: 'linear-gradient(180deg, hsl(var(--primary) / 0.18), hsl(var(--primary) / 0.08))',
                    border: '1px solid hsl(var(--primary) / 0.3)',
                    boxShadow: '0 1px 0 hsl(var(--foreground) / 0.04) inset',
                  }}
                />
                {(['crypto', 'stocks'] as const).map(m => (
                  <button
                    key={m}
                    onClick={() => { updateStrategy({ market: m }); setCustomSymbol(m === 'crypto' ? 'BTCUSDT' : 'NIFTY 50'); }}
                    className={`relative z-10 py-2 text-[12.5px] capitalize rounded-lg transition-colors ${
                      strategy.market === m ? 'text-foreground font-semibold' : 'text-muted-foreground/80 font-medium'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] text-muted-foreground/80 font-medium">Symbol</label>
              {strategy.market === 'crypto' ? (
                <AppSelect compact searchable value={customSymbol} onChange={setCustomSymbol} options={cryptoOptions} />
              ) : (
                <AppSelect compact searchable value={customSymbol} onChange={setCustomSymbol} options={stockSelectOptions} />
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1.5">
                <label className="text-[11px] text-muted-foreground/80 font-medium flex items-center gap-1">
                  Timeframe
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <HelpCircle className="w-3 h-3 text-muted-foreground/40 cursor-help" />
                      </TooltipTrigger>
                      <TooltipContent side="top" className="max-w-[200px] text-[10px]">
                        Timeframe = candle size. Use Date Range below to control the backtest period.
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </label>
                <AppSelect compact value={customInterval} onChange={setCustomInterval}
                  options={strategy.market === 'crypto' ? cryptoIntervalOptions : stockIntervalOptions} />
              </div>
              <div className="space-y-1.5">
                <label className="text-[11px] text-muted-foreground/80 font-medium flex items-center gap-1">
                  <Calendar className="w-3 h-3 text-muted-foreground/60" />
                  Date range
                </label>
                <AppSelect compact value={customDateRange} onChange={v => setCustomDateRange(v as DateRangePreset)}
                  options={DATE_RANGE_OPTIONS} />
              </div>
            </div>
          </div>
        </section>

        {/* Indicators */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-[13px] font-semibold text-foreground tracking-tight flex items-center gap-2">
              <Layers className="w-3.5 h-3.5 text-primary" />
              Indicators
            </h3>
            <button
              onClick={() => setAddIndicatorOpen(!addIndicatorOpen)}
              className="flex items-center gap-1 text-[11px] text-primary/90 hover:text-primary px-2.5 py-1.5 rounded-lg hover:bg-primary/10 transition-colors font-medium"
            >
              <Plus className="w-3.5 h-3.5" /> Add
            </button>
          </div>
          <div
            className="rounded-2xl p-3"
            style={{
              background: 'hsl(var(--card) / 0.6)',
              border: '1px solid hsl(var(--border) / 0.3)',
            }}
          >
            {strategy.indicators.length === 0 ? (
              <p className="text-[11px] text-muted-foreground/50 italic text-center py-2">No indicators added</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {strategy.indicators.map((ind, i) => (
                  <IndicatorBadge key={i} config={ind} onRemove={() => removeIndicator(i)} />
                ))}
              </div>
            )}
            {addIndicatorOpen && (
              <div className="mt-3 pt-3 border-t border-border/20 space-y-2.5 animate-fade-in">
                <AppSelect compact value={newIndType} onChange={v => {
                  const t = v as IndicatorType;
                  setNewIndType(t); setNewIndParams({ ...DEFAULT_INDICATOR_PARAMS[t] });
                }} options={indicatorTypeOptions} />
                <div className="flex flex-wrap gap-2">
                  {Object.entries(newIndParams).map(([key, val]) => (
                    <div key={key} className="flex items-center gap-1.5">
                      <label className="text-[10px] text-muted-foreground/70 font-medium">{key}</label>
                      <input type="number" value={val}
                        onChange={e => setNewIndParams({ ...newIndParams, [key]: Number(e.target.value) })}
                        className="glass-input text-foreground text-[11px] tabular-nums px-2 py-1.5 rounded-lg w-14" />
                    </div>
                  ))}
                </div>
                <button
                  onClick={addIndicator}
                  className="w-full px-3 py-2 text-[12px] rounded-xl font-semibold min-h-[38px] text-primary-foreground"
                  style={{
                    background: 'linear-gradient(180deg, hsl(var(--primary)), hsl(var(--primary) / 0.88))',
                    boxShadow: '0 1px 0 hsl(0 0% 100% / 0.16) inset, 0 4px 12px hsl(var(--primary) / 0.18)',
                  }}
                >
                  Add {newIndType}
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Entry Conditions */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-[13px] font-semibold text-foreground tracking-tight flex items-center gap-2">
              <TrendingUp className="w-3.5 h-3.5 text-gain" />
              Entry rules
            </h3>
            <button
              onClick={() => addCondition('entry')}
              className="flex items-center gap-1 text-[11px] text-gain/90 hover:text-gain px-2.5 py-1.5 rounded-lg hover:bg-gain/10 transition-colors font-medium"
            >
              <Plus className="w-3.5 h-3.5" /> Add
            </button>
          </div>
          <div
            className="rounded-2xl p-3 space-y-2"
            style={{
              background: 'hsl(var(--card) / 0.6)',
              border: '1px solid hsl(var(--border) / 0.3)',
            }}
          >
            {strategy.entryConditions.map((c, i) => (
              <ConditionRow key={c.id} condition={c} onChange={cond => updateCondition('entry', i, cond)} onRemove={() => removeCondition('entry', i)} />
            ))}
            {strategy.entryConditions.length === 0 && (
              <p className="text-[11px] text-muted-foreground/50 italic text-center py-2">No entry conditions</p>
            )}
          </div>
        </section>

        {/* Exit Conditions */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-[13px] font-semibold text-foreground tracking-tight flex items-center gap-2">
              <TrendingDown className="w-3.5 h-3.5 text-loss" />
              Exit rules
            </h3>
            <button
              onClick={() => addCondition('exit')}
              className="flex items-center gap-1 text-[11px] text-loss/90 hover:text-loss px-2.5 py-1.5 rounded-lg hover:bg-loss/10 transition-colors font-medium"
            >
              <Plus className="w-3.5 h-3.5" /> Add
            </button>
          </div>
          <div
            className="rounded-2xl p-3 space-y-2"
            style={{
              background: 'hsl(var(--card) / 0.6)',
              border: '1px solid hsl(var(--border) / 0.3)',
            }}
          >
            {strategy.exitConditions.map((c, i) => (
              <ConditionRow key={c.id} condition={c} onChange={cond => updateCondition('exit', i, cond)} onRemove={() => removeCondition('exit', i)} />
            ))}
            {strategy.exitConditions.length === 0 && (
              <p className="text-[11px] text-muted-foreground/50 italic text-center py-2">No exit conditions</p>
            )}
          </div>
        </section>

        {/* Risk Management */}
        <section className="space-y-2.5">
          <h3 className="text-[13px] font-semibold text-foreground tracking-tight flex items-center gap-2">
            <Shield className="w-3.5 h-3.5 text-warning" />
            Risk management
          </h3>
          <div
            className="rounded-2xl p-3.5 space-y-3"
            style={{
              background: 'hsl(var(--card) / 0.7)',
              border: '1px solid hsl(var(--border) / 0.35)',
            }}
          >
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-[11px] text-muted-foreground/80 font-medium">Stop loss</label>
                <AppSelect compact value={strategy.stopLoss.type} onChange={v => updateStrategy({ stopLoss: { ...strategy.stopLoss, type: v as any } })}
                  options={slTypeOptions} />
                <input type="number" step={0.5} value={strategy.stopLoss.value}
                  onChange={e => updateStrategy({ stopLoss: { ...strategy.stopLoss, value: Number(e.target.value) } })}
                  className="w-full glass-input text-foreground text-[12px] tabular-nums px-2.5 py-2 rounded-lg" />
              </div>
              <div className="space-y-1.5">
                <label className="text-[11px] text-muted-foreground/80 font-medium">Take profit</label>
                <AppSelect compact value={strategy.takeProfit.type} onChange={v => updateStrategy({ takeProfit: { ...strategy.takeProfit, type: v as any } })}
                  options={tpTypeOptions} />
                <input type="number" step={0.5} value={strategy.takeProfit.value}
                  onChange={e => updateStrategy({ takeProfit: { ...strategy.takeProfit, value: Number(e.target.value) } })}
                  className="w-full glass-input text-foreground text-[12px] tabular-nums px-2.5 py-2 rounded-lg" />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 pt-1">
              <div className="space-y-1">
                <label className="text-[10.5px] text-muted-foreground/75 font-medium block">Capital (₹)</label>
                <input type="number" step={10000} value={strategy.initialCapital}
                  onChange={e => updateStrategy({ initialCapital: Number(e.target.value) })}
                  className="w-full glass-input text-foreground text-[11.5px] tabular-nums px-2 py-2 rounded-lg" />
              </div>
              <div className="space-y-1">
                <label className="text-[10.5px] text-muted-foreground/75 font-medium block">Size %</label>
                <input type="number" step={1} value={strategy.positionSizePct}
                  onChange={e => updateStrategy({ positionSizePct: Number(e.target.value) })}
                  className="w-full glass-input text-foreground text-[11.5px] tabular-nums px-2 py-2 rounded-lg" />
              </div>
              <div className="space-y-1">
                <label className="text-[10.5px] text-muted-foreground/75 font-medium block">Fee %</label>
                <input type="number" step={0.001} value={strategy.commissionPct * 100}
                  onChange={e => updateStrategy({ commissionPct: Number(e.target.value) / 100 })}
                  className="w-full glass-input text-foreground text-[11.5px] tabular-nums px-2 py-2 rounded-lg" />
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Sticky bottom action bar */}
      <div
        className="flex-shrink-0 flex gap-2 px-3 pt-3"
        style={{
          background: 'linear-gradient(180deg, hsl(var(--background) / 0), hsl(var(--background) / 0.92) 30%)',
          borderTop: '1px solid hsl(var(--border) / 0.3)',
          paddingBottom: isMobile
            ? 'calc(env(safe-area-inset-bottom, 0px) + 6rem)'
            : 'calc(env(safe-area-inset-bottom, 0px) + 0.75rem)',
        }}
      >
        <button
          onClick={() => gateCustomBacktest(runCustomTest)}
          disabled={customRunning || strategy.entryConditions.length === 0}
          className="flex-1 flex items-center justify-center gap-2 px-3 py-3 text-[14px] font-semibold rounded-xl text-primary-foreground min-h-[52px] transition-all active:scale-[0.985] disabled:opacity-60"
          style={{
            background: 'linear-gradient(180deg, hsl(var(--primary)), hsl(var(--primary) / 0.88))',
            boxShadow: '0 1px 0 hsl(0 0% 100% / 0.18) inset, 0 -1px 0 hsl(0 0% 0% / 0.18) inset, 0 6px 18px hsl(var(--primary) / 0.22), 0 2px 4px hsl(0 0% 0% / 0.2)',
          }}
        >
          {customRunning ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
          {customRunning ? 'Running backtest…' : 'Run Backtest'}
        </button>
        <button
          onClick={saveStrategy}
          className="px-3.5 rounded-xl text-foreground min-h-[52px] transition-colors"
          style={{
            background: 'hsl(var(--card) / 0.7)',
            border: '1px solid hsl(var(--border) / 0.4)',
          }}
          title="Save strategy"
        >
          <Save className="w-4 h-4" />
        </button>
      </div>
    </div>
  );


  return (
    <DesktopLayout>
    <div className="flex flex-col h-[100dvh] overflow-hidden">
      <div className="flex-shrink-0 md:hidden">
        <TopBar />
      </div>

      {/* Mode segmented control — premium fintech */}
      <div className="flex-shrink-0 px-3 pt-2 pb-1">
        <div
          className="relative flex p-1 rounded-2xl"
          style={{
            background: 'hsl(var(--card) / 0.6)',
            border: '1px solid hsl(var(--border) / 0.35)',
            boxShadow: 'inset 0 1px 0 hsl(var(--foreground) / 0.03), 0 1px 2px hsl(0 0% 0% / 0.25)',
          }}
        >
          <div
            className="absolute top-1 bottom-1 w-[calc(50%-4px)] rounded-xl transition-transform duration-300 ease-out"
            style={{
              transform: mode === 'preset' ? 'translateX(0)' : 'translateX(calc(100% + 8px))',
              background: 'linear-gradient(180deg, hsl(var(--primary) / 0.18), hsl(var(--primary) / 0.08))',
              border: '1px solid hsl(var(--primary) / 0.28)',
              boxShadow: '0 1px 0 hsl(var(--foreground) / 0.04) inset, 0 4px 12px hsl(var(--primary) / 0.12)',
            }}
          />
          <button
            onClick={() => setMode('preset')}
            className={`relative z-10 flex-1 flex items-center justify-center gap-2 py-2.5 text-[13px] rounded-xl min-h-[44px] transition-colors ${
              mode === 'preset' ? 'text-foreground font-semibold' : 'text-muted-foreground/80 font-medium'
            }`}
          >
            <Zap className={`w-3.5 h-3.5 ${mode === 'preset' ? 'text-primary' : ''}`} />
            Preset
          </button>
          <button
            onClick={() => setMode('custom')}
            className={`relative z-10 flex-1 flex items-center justify-center gap-2 py-2.5 text-[13px] rounded-xl min-h-[44px] transition-colors ${
              mode === 'custom' ? 'text-foreground font-semibold' : 'text-muted-foreground/80 font-medium'
            }`}
          >
            <Layers className={`w-3.5 h-3.5 ${mode === 'custom' ? 'text-primary' : ''}`} />
            Custom
          </button>
        </div>
      </div>

      {/* ==================== PRESET MODE ==================== */}
      {mode === 'preset' && (
        <div className="flex-1 flex flex-col gap-5 px-3 pt-3 pb-24 md:pb-3 overflow-y-auto scrollbar-thin">
          {/* Header — editorial hierarchy */}
          <div className="flex items-end justify-between gap-3 pt-1">
            <div className="space-y-1.5">
              <h1 className="text-[22px] leading-tight font-semibold text-foreground tracking-tight">
                Strategy Backtester
              </h1>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-[10.5px] px-2 py-0.5 rounded-md bg-warning/10 text-warning font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-warning/80" />
                  Simulation Only
                </span>
                <span className="text-[11px] text-muted-foreground/70">Historical replay</span>
              </div>
            </div>
            <button
              onClick={() => setShowExplainer(!showExplainer)}
              aria-label="What is this?"
              className="flex-shrink-0 w-9 h-9 flex items-center justify-center rounded-xl text-muted-foreground hover:text-foreground hover:bg-card/60 transition-colors"
            >
              <Info className="w-4 h-4" />
            </button>
          </div>


          {showExplainer && <BacktestExplainer onClose={() => setShowExplainer(false)} />}

          {/* Asset-Class pack is now resolved silently from the symbol — the
              UI section was removed to declutter the preset flow. Fees/slip
              defaults still flow through resolveActivePack() in runPresetTest. */}


          {/* Entry Filters — gate signals on volume, NSE session window, regime.
              Only applies to v2 (rule-engine) presets; AI Ensemble ignores them. */}
          {hasV2Strategy(selectedPreset) && (
            <div className="glass-card rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <SectionHeader icon={<Activity className="w-3.5 h-3.5 text-primary" />} title="Entry Filters" color="bg-primary/10" />
                <span className="text-[10px] text-muted-foreground/60">
                  {[filterVolume && 'Vol', filterSession && 'Session', filterRegime !== 'off' && filterRegime].filter(Boolean).join(' • ') || 'None'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => setFilterVolume(v => !v)}
                  className={`pill-chip px-3 py-2 text-[11px] rounded-xl active:scale-[0.96] font-medium transition-all text-left ${
                    filterVolume ? 'pill-chip-active text-primary-foreground' : 'glass-card text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <div className="font-bold">High Volume</div>
                  <div className="text-[9px] opacity-70">≥ 1.5× 20-bar avg</div>
                </button>
                <button
                  onClick={() => setFilterSession(v => !v)}
                  className={`pill-chip px-3 py-2 text-[11px] rounded-xl active:scale-[0.96] font-medium transition-all text-left ${
                    filterSession ? 'pill-chip-active text-primary-foreground' : 'glass-card text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <div className="font-bold">NSE Session</div>
                  <div className="text-[9px] opacity-70">Skip open/close</div>
                </button>
              </div>
              <div>
                <div className="text-[10px] text-muted-foreground/70 mb-1.5">Regime</div>
                <div className="flex gap-2">
                  {(['off', 'trending', 'ranging'] as const).map(r => (
                    <button
                      key={r}
                      onClick={() => setFilterRegime(r)}
                      className={`pill-chip flex-1 px-3 py-1.5 text-[10px] rounded-full active:scale-[0.96] font-medium capitalize transition-all ${
                        filterRegime === r ? 'pill-chip-active text-primary-foreground font-bold' : 'glass-card text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {r === 'off' ? 'Off' : r === 'trending' ? 'Trending (ADX>20)' : 'Ranging (ADX<20)'}
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-[10px] text-muted-foreground/50 leading-relaxed">
                Filters block new entries that don't meet conditions. Open positions and exits are unaffected.
              </p>
            </div>
          )}


          {/* Strategy Pattern — refined picker with detail card */}
          <section className="space-y-3">
            <header className="flex items-baseline justify-between px-1">
              <h2 className="text-[15px] font-semibold text-foreground tracking-tight">Strategy</h2>
              <span className="text-[11px] text-muted-foreground/70">{allPresets.length} patterns</span>
            </header>

            {/* Chips — premium segmented look, no inline info icons */}
            <div
              className="rounded-2xl p-3"
              style={{
                background: 'hsl(var(--card) / 0.5)',
                border: '1px solid hsl(var(--border) / 0.3)',
                boxShadow: 'inset 0 1px 0 hsl(var(--foreground) / 0.025)',
              }}
            >
              <div className="flex flex-wrap gap-1.5">
                {allPresets.map(preset => {
                  const active = selectedPreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      onClick={() => applyPreset(preset.id)}
                      className={`group relative px-3 py-2 text-[12px] rounded-xl min-h-[36px] transition-all duration-200 active:scale-[0.97] ${
                        active ? 'text-primary font-semibold' : 'text-muted-foreground/90 hover:text-foreground font-medium'
                      }`}
                      style={
                        active
                          ? {
                              background: 'linear-gradient(180deg, hsl(var(--primary) / 0.16), hsl(var(--primary) / 0.08))',
                              border: '1px solid hsl(var(--primary) / 0.3)',
                              boxShadow: '0 1px 0 hsl(var(--foreground) / 0.04) inset',
                            }
                          : {
                              background: 'hsl(var(--secondary) / 0.5)',
                              border: '1px solid transparent',
                            }
                      }
                    >
                      <span className="inline-flex items-center gap-1.5">
                        {preset.name}
                        {preset.isCustom && (
                          <span
                            role="button"
                            tabIndex={0}
                            onClick={(e) => { e.stopPropagation(); deleteCustomPreset(preset.id); }}
                            className="opacity-40 hover:opacity-100 text-loss"
                          >
                            <X className="w-3 h-3" />
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Strategy detail card — sparkline · win-rate · risk meter */}
            {(() => {
              const active = allPresets.find(p => p.id === selectedPreset);
              if (!active) return null;
              const meta = STRATEGY_META[active.id];
              const explainer = BUILTIN_PRESET_EXPLAINERS[active.id];
              return (
                <div
                  className="rounded-2xl p-4 space-y-3.5 animate-fade-in"
                  style={{
                    background: 'hsl(var(--card) / 0.7)',
                    border: '1px solid hsl(var(--border) / 0.35)',
                    boxShadow: '0 1px 0 hsl(var(--foreground) / 0.03) inset, 0 6px 20px hsl(0 0% 0% / 0.18)',
                  }}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="text-[14px] font-semibold text-foreground tracking-tight truncate">
                        {active.name}
                      </div>
                      <div className="text-[11.5px] text-muted-foreground/80 leading-relaxed">
                        {active.description}
                      </div>
                    </div>
                    {/* Mini sparkline */}
                    {meta && (
                      <svg viewBox="0 0 108 32" className="w-[88px] h-8 flex-shrink-0">
                        <defs>
                          <linearGradient id={`spark-${active.id}`} x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity="0.35" />
                            <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity="0" />
                          </linearGradient>
                        </defs>
                        <path d={`${meta.sparkline} L108,32 L0,32 Z`} fill={`url(#spark-${active.id})`} />
                        <path d={meta.sparkline} fill="none" stroke="hsl(var(--primary))" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    )}
                  </div>

                  {meta && (
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="rounded-xl px-3 py-2.5" style={{ background: 'hsl(var(--secondary) / 0.5)' }}>
                        <div className="text-[10px] text-muted-foreground/70 mb-1">Est. win rate</div>
                        <div className="text-[14px] font-semibold text-foreground tabular-nums">{meta.winRateLabel}</div>
                      </div>
                      <div className="rounded-xl px-3 py-2.5" style={{ background: 'hsl(var(--secondary) / 0.5)' }}>
                        <div className="text-[10px] text-muted-foreground/70 mb-1.5">Risk</div>
                        <div className="flex items-center gap-2">
                          <div className="flex gap-1 flex-1">
                            {[1, 2, 3].map(i => (
                              <div
                                key={i}
                                className="h-1.5 flex-1 rounded-full transition-colors"
                                style={{
                                  background: i <= meta.risk
                                    ? (meta.risk === 1 ? 'hsl(var(--gain))' : meta.risk === 2 ? 'hsl(var(--primary))' : 'hsl(var(--warning))')
                                    : 'hsl(var(--border) / 0.5)',
                                }}
                              />
                            ))}
                          </div>
                          <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${RISK_TONE[meta.risk]}`}>
                            {RISK_LABEL[meta.risk].replace(' risk', '')}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}

                  {explainer && (
                    <details className="group">
                      <summary className="cursor-pointer list-none flex items-center justify-between text-[11.5px] text-primary/90 hover:text-primary font-medium">
                        <span>How it works</span>
                        <ChevronDown className="w-3.5 h-3.5 transition-transform group-open:rotate-180" />
                      </summary>
                      <div className="mt-2.5 pt-2.5 border-t border-border/20 text-[11.5px] text-muted-foreground/85 leading-relaxed space-y-1.5">
                        <p>{explainer.about}</p>
                        <p className="text-muted-foreground/70">{explainer.works}</p>
                        <p className="text-[10.5px] text-muted-foreground/60">Best for: {explainer.bestFor}</p>
                      </div>
                    </details>
                  )}
                </div>
              );
            })()}
          </section>

          {showCreateStrategy && (
            <div
              className="rounded-2xl p-4 space-y-3 animate-fade-in"
              style={{
                background: 'hsl(var(--card) / 0.7)',
                border: '1px solid hsl(var(--border) / 0.35)',
              }}
            >
              <p className="text-[13px] font-semibold text-foreground">Save current config as strategy</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input type="text" value={newStrategyName} onChange={e => setNewStrategyName(e.target.value)}
                  placeholder="Strategy name"
                  className="glass-input text-foreground text-xs px-3 py-2.5 rounded-xl" />
                <input type="text" value={newStrategyDesc} onChange={e => setNewStrategyDesc(e.target.value)}
                  placeholder="Short description (optional)"
                  className="glass-input text-foreground text-xs px-3 py-2.5 rounded-xl" />
              </div>
              <div className="flex gap-2">
                <button onClick={saveCurrentAsPreset} disabled={!newStrategyName.trim()}
                  className="flex items-center gap-1.5 px-4 py-2 text-xs btn-gradient-primary text-primary-foreground rounded-xl disabled:opacity-50 font-bold">
                  <Save className="w-3.5 h-3.5" />Save
                </button>
                <button onClick={() => setShowCreateStrategy(false)} className="px-4 py-2 text-xs text-muted-foreground hover:text-foreground rounded-xl hover:bg-accent/30 transition-colors">Cancel</button>
              </div>
            </div>
          )}


          {/* Configuration — premium fintech inputs */}
          <section className="space-y-3">
            <header className="flex items-baseline justify-between px-1">
              <h2 className="text-[15px] font-semibold text-foreground tracking-tight">Configuration</h2>
              <span className="text-[11px] text-muted-foreground/70">Market & range</span>
            </header>

            <div
              className="rounded-2xl p-4 space-y-4"
              style={{
                background: 'hsl(var(--card) / 0.7)',
                border: '1px solid hsl(var(--border) / 0.35)',
                boxShadow: '0 1px 0 hsl(var(--foreground) / 0.03) inset, 0 6px 20px hsl(0 0% 0% / 0.18)',
              }}
            >
              {/* Asset — segmented control with sliding thumb */}
              <div className="space-y-1.5">
                <label className="text-[11px] text-muted-foreground/80 font-medium">Asset class</label>
                <div
                  className="relative grid grid-cols-2 p-1 rounded-xl"
                  style={{
                    background: 'hsl(var(--secondary) / 0.6)',
                    border: '1px solid hsl(var(--border) / 0.3)',
                  }}
                >
                  <div
                    className="absolute top-1 bottom-1 w-[calc(50%-4px)] rounded-lg transition-transform duration-300 ease-out"
                    style={{
                      transform: assetType === 'crypto' ? 'translateX(0)' : 'translateX(calc(100% + 8px))',
                      background: 'linear-gradient(180deg, hsl(var(--primary) / 0.18), hsl(var(--primary) / 0.08))',
                      border: '1px solid hsl(var(--primary) / 0.3)',
                      boxShadow: '0 1px 0 hsl(var(--foreground) / 0.04) inset',
                    }}
                  />
                  {(['crypto', 'stock'] as const).map(t => (
                    <button
                      key={t}
                      onClick={() => { setAssetType(t); setPresetSymbol(t === 'crypto' ? 'BTCUSDT' : 'NIFTY 50'); }}
                      className={`relative z-10 py-2 text-[12.5px] capitalize rounded-lg transition-colors ${
                        assetType === t ? 'text-foreground font-semibold' : 'text-muted-foreground/80 font-medium'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              {/* Symbol — full-width, visually heaviest */}
              <div className="space-y-1.5">
                <label className="text-[11px] text-muted-foreground/80 font-medium">Symbol</label>
                {assetType === 'crypto' ? (
                  <AppSelect searchable value={presetSymbol} onChange={setPresetSymbol} options={cryptoOptions} />
                ) : (
                  <AppSelect searchable value={presetSymbol} onChange={setPresetSymbol} options={stockSelectOptions} />
                )}
              </div>

              {/* Interval + Date Range — one tidy row */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1.5">
                  <label className="text-[11px] text-muted-foreground/80 font-medium flex items-center gap-1">
                    Interval
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <HelpCircle className="w-3 h-3 text-muted-foreground/40 cursor-help" />
                        </TooltipTrigger>
                        <TooltipContent side="top" className="max-w-[200px] text-[10px]">
                          Interval = candle size (e.g. 1D = each candle is 1 day). Use "Date Range" to control the backtest period.
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  </label>
                  <AppSelect value={presetInterval} onChange={setPresetInterval}
                    options={assetType === 'crypto' ? cryptoIntervalOptions : stockIntervalOptions} />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[11px] text-muted-foreground/80 font-medium flex items-center gap-1">
                    <Calendar className="w-3 h-3 text-muted-foreground/60" />
                    Date range
                  </label>
                  <AppSelect value={presetDateRange} onChange={v => setPresetDateRange(v as DateRangePreset)}
                    options={DATE_RANGE_OPTIONS} />
                </div>
              </div>

              {/* Run Backtest — premium full-width CTA */}
              <button
                onClick={() => gatePresetBacktest(runPresetTest)}
                disabled={presetRunning}
                className="w-full flex items-center justify-center gap-2 px-5 py-3.5 text-[14px] font-semibold rounded-xl text-primary-foreground transition-all min-h-[52px] active:scale-[0.985] disabled:opacity-60"
                style={{
                  background: 'linear-gradient(180deg, hsl(var(--primary)), hsl(var(--primary) / 0.88))',
                  boxShadow: '0 1px 0 hsl(0 0% 100% / 0.18) inset, 0 -1px 0 hsl(0 0% 0% / 0.18) inset, 0 6px 18px hsl(var(--primary) / 0.22), 0 2px 4px hsl(0 0% 0% / 0.2)',
                }}
              >
                {presetRunning ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                {presetRunning ? 'Running backtest…' : 'Run Backtest'}
              </button>
            </div>
          </section>

          {/* Parameters — its own grouped card */}
          <section className="space-y-3">
            <header className="flex items-baseline justify-between px-1">
              <h2 className="text-[15px] font-semibold text-foreground tracking-tight">Parameters</h2>
              <button onClick={() => setShowConfig(!showConfig)} className="text-[11.5px] text-primary/90 hover:text-primary font-medium flex items-center gap-1">
                {showConfig ? 'Less' : 'More'}
                <ChevronDown className={`w-3 h-3 transition-transform ${showConfig ? 'rotate-180' : ''}`} />
              </button>
            </header>
            <div
              className="rounded-2xl p-4"
              style={{
                background: 'hsl(var(--card) / 0.7)',
                border: '1px solid hsl(var(--border) / 0.35)',
              }}
            >
              <div className="grid grid-cols-3 gap-2.5">
                {configFields.slice(0, 3).map(({ key, label, step, mult }) => (
                  <div key={key} className="space-y-1">
                    <label className="text-[10.5px] text-muted-foreground/75 font-medium block">{label}</label>
                    <input type="number" step={step}
                      value={mult ? (presetConfig as any)[key] * mult : (presetConfig as any)[key]}
                      onChange={e => setPresetConfig({ ...presetConfig, [key]: mult ? Number(e.target.value) / mult : Number(e.target.value) })}
                      className="w-full glass-input text-foreground text-[12px] tabular-nums px-2.5 py-2 rounded-lg" />
                  </div>
                ))}
              </div>
              {showConfig && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mt-3 pt-3 border-t border-border/20 animate-fade-in">
                  {configFields.slice(3).map(({ key, label, step, mult }) => (
                    <div key={key} className="space-y-1">
                      <label className="text-[10.5px] text-muted-foreground/75 font-medium block">{label}</label>
                      <input type="number" step={step}
                        value={mult ? (presetConfig as any)[key] * mult : (presetConfig as any)[key]}
                        onChange={e => setPresetConfig({ ...presetConfig, [key]: mult ? Number(e.target.value) / mult : Number(e.target.value) })}
                        className="w-full glass-input text-foreground text-[12px] tabular-nums px-2.5 py-2 rounded-lg" />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>


          {/* Backtest period & data freshness */}
          {presetDataTimestamp && (
            <div className="flex flex-wrap items-center gap-2.5 px-4 py-2.5 rounded-2xl glass-card">
              <div className="w-2 h-2 rounded-full bg-gain animate-pulse" />
              <span className="text-[10px] text-muted-foreground font-mono">
                {presetCandleCount} candles • {new Date(presetDataTimestamp).toLocaleTimeString()}
              </span>
              {presetPeriodLabel && (
                <span className="text-[10px] font-semibold text-foreground/80 px-2 py-0.5 rounded-lg bg-primary/5 border border-primary/10">
                  📅 {presetPeriodLabel}
                </span>
              )}
              <button onClick={() => gatePresetBacktest(runPresetTest)} disabled={presetRunning}
                className="ml-auto flex items-center gap-1.5 text-[10px] text-primary hover:text-primary/80 disabled:opacity-50 font-medium">
                <RefreshCw className={`w-3 h-3 ${presetRunning ? 'animate-spin' : ''}`} /> Refresh
              </button>
            </div>
          )}

          {presetError && (
            <div className="flex items-center gap-2.5 p-3 rounded-2xl bg-loss/5 border border-loss/15">
              <AlertTriangle className="w-4 h-4 text-loss flex-shrink-0" />
              <span className="text-xs text-loss">{presetError}</span>
            </div>
          )}

          {presetResult && (
            <div className="space-y-3 animate-fade-in">
              {presetRegime && (
                <div className="glass-card rounded-2xl px-4 py-2.5 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Activity className="w-3.5 h-3.5 text-primary" />
                    <span className="text-[11px] text-muted-foreground">Detected market regime</span>
                  </div>
                  <span className={`text-[11px] font-bold px-2.5 py-1 rounded-full capitalize ${
                    presetRegime === 'trending' ? 'bg-gain/15 text-gain border border-gain/25' :
                    presetRegime === 'ranging' ? 'bg-primary/15 text-primary border border-primary/25' :
                    'bg-warning/15 text-warning border border-warning/25'
                  }`}>
                    {presetRegime}
                  </span>
                </div>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-4 gap-2">
                <GlassMetricCard label="Total Return" value={`${presetResult.totalReturnPct >= 0 ? '+' : ''}${presetResult.totalReturnPct.toFixed(2)}%`}
                  sub={`₹${presetResult.totalReturn.toFixed(0)}`} positive={presetResult.totalReturn >= 0} icon={<TrendingUp className="w-3 h-3" />} />
                <GlassMetricCard label="Sharpe Ratio" value={presetResult.sharpeRatio.toFixed(2)} positive={presetResult.sharpeRatio > 1} />
                <GlassMetricCard label="Max Drawdown" value={`-${presetResult.maxDrawdownPct.toFixed(2)}%`}
                  sub={`₹${presetResult.maxDrawdown.toFixed(0)}`} positive={presetResult.maxDrawdownPct < 15} icon={<TrendingDown className="w-3 h-3" />} />
                <GlassMetricCard label="Win Rate" value={`${(presetResult.winRate * 100).toFixed(1)}%`}
                  sub={`${presetResult.winningTrades}W / ${presetResult.losingTrades}L`} positive={presetResult.winRate > 0.5} icon={<Target className="w-3 h-3" />} />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <GlassMetricCard label="Profit Factor" value={presetResult.profitFactor === Infinity ? '∞' : presetResult.profitFactor.toFixed(2)} positive={presetResult.profitFactor > 1.5} />
                <GlassMetricCard label="Calmar Ratio" value={presetResult.calmarRatio.toFixed(2)} positive={presetResult.calmarRatio > 1} />
                <GlassMetricCard label="Avg Win" value={`₹${presetResult.avgWin.toFixed(0)}`} positive />
                <GlassMetricCard label="Avg Loss" value={`₹${presetResult.avgLoss.toFixed(0)}`} positive={false} />
              </div>
              {/* Tear Sheet — institutional risk/return metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <GlassMetricCard label="Sortino" value={presetResult.tearSheet.sortinoRatio.toFixed(2)} positive={presetResult.tearSheet.sortinoRatio > 1} />
                <GlassMetricCard label="CAGR" value={`${presetResult.tearSheet.cagr >= 0 ? '+' : ''}${presetResult.tearSheet.cagr.toFixed(1)}%`} positive={presetResult.tearSheet.cagr > 0} />
                <GlassMetricCard label="VaR 95%" value={`-${presetResult.tearSheet.varPct95.toFixed(2)}%`} sub="1-bar loss" positive={presetResult.tearSheet.varPct95 < 2} />
                <GlassMetricCard label="Exposure" value={`${presetResult.tearSheet.exposurePct.toFixed(0)}%`} sub="time in market" />
                <GlassMetricCard label="Avg R" value={presetResult.tearSheet.avgRMultiple.toFixed(2)} sub="per trade" positive={presetResult.tearSheet.avgRMultiple > 0} />
                <GlassMetricCard label="Expectancy" value={`${presetResult.tearSheet.expectancyR.toFixed(2)}R`} positive={presetResult.tearSheet.expectancyR > 0} />
                <GlassMetricCard label="Total R" value={presetResult.tearSheet.sumRMultiple.toFixed(1)} positive={presetResult.tearSheet.sumRMultiple > 0} />
                <GlassMetricCard label="Total Trades" value={presetResult.totalTrades.toString()} />
              </div>


              <Accordion type="single" collapsible defaultValue="equity">
                <AccordionItem value="equity" className="glass-card rounded-2xl overflow-hidden border-0">
                  <AccordionTrigger className="px-4 py-3 hover:no-underline">
                    <div className="flex items-center gap-2.5">
                      <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center">
                        <TrendingUp className="w-3.5 h-3.5 text-primary" />
                      </div>
                      <span className="text-xs font-bold text-foreground">Equity Curve</span>
                      <span className="text-[10px] text-muted-foreground/60 font-mono">{presetResult.totalTrades} trades</span>
                    </div>
                  </AccordionTrigger>
                  <AccordionContent className="p-0">
                    <div className="h-[300px] sm:h-[400px] lg:h-[500px]">
                      <EquityChart result={presetResult} onToggleFullscreen={() => setFullscreenChart(true)} />
                    </div>
                  </AccordionContent>
                </AccordionItem>

                <AccordionItem value="trades" className="glass-card rounded-2xl overflow-hidden border-0 mt-2">
                  <AccordionTrigger className="px-4 py-3 hover:no-underline">
                    <div className="flex items-center gap-2.5 flex-1">
                      <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center">
                        <BarChart3 className="w-3.5 h-3.5 text-primary" />
                      </div>
                      <span className="text-xs font-bold text-foreground">Trade History</span>
                      <span className="text-[10px] text-muted-foreground/60">{presetResult.trades.length} trades</span>
                      {presetResult.trades.length > 0 && (
                        <span
                          role="button"
                          tabIndex={0}
                          onClick={(e) => { e.stopPropagation(); downloadPresetCSV(); }}
                          onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); downloadPresetCSV(); } }}
                          className="ml-auto mr-2 inline-flex items-center gap-1 text-[10px] text-primary hover:text-primary/80 px-2.5 py-1 rounded-lg hover:bg-primary/10 transition-colors font-medium"
                        >
                          <Download className="w-3 h-3" /> CSV
                        </span>
                      )}
                    </div>
                  </AccordionTrigger>
                  <AccordionContent className="p-0">
                    <TradesTable
                      trades={presetResult.trades}
                      symbol={presetSymbol}
                      mode={assetType === 'crypto' ? 'crypto' : 'stocks'}
                      timeframe={presetInterval}
                      presetName={allPresets.find(p => p.id === selectedPreset)?.name || 'Preset'}
                      presetDescription={allPresets.find(p => p.id === selectedPreset)?.description}
                      config={presetConfig}
                    />
                  </AccordionContent>
                </AccordionItem>
              </Accordion>
            </div>
          )}

          {presetRunning && (
            <div className="flex flex-col items-center justify-center gap-4 py-12">
              <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center glow-primary">
                <RefreshCw className="w-7 h-7 text-primary animate-spin" />
              </div>
              <p className="text-xs text-muted-foreground font-medium">Fetching live data & running strategy...</p>
              <div className="flex gap-2.5">
                {[1,2,3,4].map(i => (
                  <div key={i} className="h-16 w-20 rounded-2xl glass-card animate-pulse" />
                ))}
              </div>
            </div>
          )}

          {!presetResult && !presetRunning && (
            <div className="flex-1 flex flex-col items-center justify-center gap-4 text-muted-foreground py-12">
              <div className="w-16 h-16 rounded-3xl glass-card flex items-center justify-center">
                <BarChart3 className="w-8 h-8 opacity-20" />
              </div>
              <p className="text-xs font-medium text-center">Configure parameters and run a backtest</p>
              <p className="text-[10px] text-muted-foreground/40 text-center px-4">Fresh live data fetched on every run</p>
            </div>
          )}
        </div>
      )}

      {/* ==================== CUSTOM MODE ==================== */}
      {mode === 'custom' && (
        <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
          {/* Mobile: collapsible strategy header */}
          {isMobile && (
            <button
              onClick={() => setSidebarOpen(!sidebarOpen)}
              className="flex items-center gap-3 px-4 py-3 mx-3 mt-2 mb-1 rounded-2xl min-h-[56px] active:scale-[0.99] transition-transform"
              style={{
                background: 'hsl(var(--card) / 0.7)',
                border: '1px solid hsl(var(--border) / 0.35)',
                boxShadow: '0 1px 0 hsl(var(--foreground) / 0.03) inset, 0 4px 12px hsl(0 0% 0% / 0.18)',
              }}
            >
              <div className="flex-1 text-left min-w-0 space-y-0.5">
                <div className="text-[10.5px] text-muted-foreground/70 font-medium">Strategy</div>
                <div className="text-[14px] font-semibold text-foreground truncate">{strategy.name}</div>
              </div>
              <div className="text-right space-y-0.5 flex-shrink-0">
                <div className="text-[10.5px] text-muted-foreground/70 font-medium">{customInterval}</div>
                <div className="text-[12px] text-foreground/85 font-medium tabular-nums truncate max-w-[110px]">{customSymbol}</div>
              </div>
              <ChevronDown className={`w-4 h-4 text-muted-foreground/60 transition-transform duration-200 ${sidebarOpen ? 'rotate-180' : ''}`} />
            </button>
          )}

          {/* Sidebar */}
          {sidebarOpen && (
            <div
              className={`${isMobile ? 'h-[calc(100dvh-260px)] min-h-[420px]' : 'w-72 lg:w-80 border-r border-border/30'} flex-shrink-0 overflow-hidden`}
              style={isMobile ? {} : { background: 'hsl(var(--background) / 0.6)' }}
            >
              {strategyPanel}
            </div>
          )}


          {!isMobile && !sidebarOpen && (
            <button onClick={() => setSidebarOpen(true)} className="w-8 flex-shrink-0 flex items-center justify-center glass-card border-r border-border/20 hover:bg-accent/30 transition-colors">
              <ChevronRight className="w-4 h-4 text-muted-foreground/50" />
            </button>
          )}

          {/* Main Content */}
          <div className="flex-1 flex flex-col overflow-auto pb-20 md:pb-0">
            {!isMobile && (
              <div className="flex items-center gap-2.5 px-4 py-2.5 border-b border-border/20 glass-card-strong">
                <button onClick={() => setSidebarOpen(!sidebarOpen)} className="p-1.5 rounded-lg hover:bg-accent/30 text-muted-foreground/50 transition-colors">
                  {sidebarOpen ? <ChevronDown className="w-4 h-4 rotate-90" /> : <ChevronRight className="w-4 h-4" />}
                </button>
                <span className="text-xs font-bold text-foreground">{strategy.name}</span>
                <span className="text-[10px] text-muted-foreground/50 font-mono">• {customSymbol} • {customInterval}</span>
                {customResult && (
                  <span className={`text-xs font-mono font-bold ml-auto ${customResult.totalReturn >= 0 ? 'text-gain' : 'text-loss'}`}>
                    {customResult.totalReturnPct >= 0 ? '+' : ''}{customResult.totalReturnPct.toFixed(2)}%
                  </span>
                )}
              </div>
            )}

            {customError && (
              <div className="flex items-center gap-2.5 p-3 m-3 rounded-2xl bg-loss/5 border border-loss/15">
                <AlertTriangle className="w-4 h-4 text-loss flex-shrink-0" />
                <span className="text-xs text-loss">{customError}</span>
              </div>
            )}

            {/* Parameter Optimizer (Phase E) — only meaningful after a baseline
                run; reuses the same candles for fair comparisons. */}
            {customResult && (
              <div className="mx-3 mt-3 glass-card rounded-2xl border border-primary/15 overflow-hidden">
                <button
                  onClick={() => setOptimizerOpen(o => !o)}
                  className="w-full flex items-center gap-2 px-3 py-2.5 hover:bg-accent/20 transition-colors min-h-[44px]"
                >
                  <Zap className="w-3.5 h-3.5 text-primary" />
                  <span className="text-xs font-bold text-foreground">Parameter Optimizer</span>
                  <span className="text-[10px] text-muted-foreground/60">
                    {optSelections.length === 0 ? 'Sweep up to 3 knobs to find robust params' : `${optSelections.length} param${optSelections.length > 1 ? 's' : ''} selected`}
                  </span>
                  {optimizerOpen ? <ChevronDown className="w-4 h-4 ml-auto text-muted-foreground/50" /> : <ChevronRight className="w-4 h-4 ml-auto text-muted-foreground/50" />}
                </button>

                {optimizerOpen && (
                  <div className="px-3 pb-3 space-y-3 border-t border-border/20 pt-3">
                    {/* Param selector chips */}
                    <div>
                      <p className="text-[10px] text-muted-foreground/60 mb-1.5">Pick parameters to sweep (max 3):</p>
                      <div className="flex flex-wrap gap-1.5">
                        {availableOptParams.map(p => {
                          const selected = optSelections.some(s => s.id === p.id);
                          const disabled = !selected && optSelections.length >= 3;
                          return (
                            <button
                              key={p.id}
                              onClick={() => toggleOptParam(p.id)}
                              disabled={disabled}
                              className={`pill-chip px-2.5 py-1 text-[10px] rounded-full font-medium transition-all ${
                                selected
                                  ? 'pill-chip-active text-primary-foreground font-bold'
                                  : 'glass-card text-muted-foreground hover:text-foreground disabled:opacity-30'
                              }`}
                              title={p.hint}
                            >
                              {p.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Range editors */}
                    {optSelections.map(sel => {
                      const def = OPTIMIZABLE_PARAMS.find(p => p.id === sel.id);
                      if (!def) return null;
                      const span = sel.max - sel.min;
                      const points = sel.step > 0 ? Math.min(32, Math.floor(span / sel.step) + 1) : 1;
                      return (
                        <div key={sel.id} className="rounded-xl bg-muted/20 p-2.5 space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-semibold text-foreground">{def.label}</span>
                            <span className="text-[9px] text-muted-foreground/60 font-mono">{points} values</span>
                          </div>
                          <div className="grid grid-cols-3 gap-1.5">
                            <label className="flex flex-col gap-0.5">
                              <span className="text-[9px] text-muted-foreground/50">Min</span>
                              <input
                                type="number"
                                value={sel.min}
                                onChange={e => updateOptSelection(sel.id, { min: Number(e.target.value) })}
                                className="glass-input text-foreground text-[10px] font-mono px-2 py-1 rounded-lg"
                              />
                            </label>
                            <label className="flex flex-col gap-0.5">
                              <span className="text-[9px] text-muted-foreground/50">Max</span>
                              <input
                                type="number"
                                value={sel.max}
                                onChange={e => updateOptSelection(sel.id, { max: Number(e.target.value) })}
                                className="glass-input text-foreground text-[10px] font-mono px-2 py-1 rounded-lg"
                              />
                            </label>
                            <label className="flex flex-col gap-0.5">
                              <span className="text-[9px] text-muted-foreground/50">Step</span>
                              <input
                                type="number"
                                value={sel.step}
                                onChange={e => updateOptSelection(sel.id, { step: Number(e.target.value) })}
                                className="glass-input text-foreground text-[10px] font-mono px-2 py-1 rounded-lg"
                              />
                            </label>
                          </div>
                        </div>
                      );
                    })}

                    {/* Total combo preview + run button */}
                    {optSelections.length > 0 && (() => {
                      const total = optSelections.reduce((acc, sel) => {
                        const points = sel.step > 0 ? Math.min(32, Math.floor((sel.max - sel.min) / sel.step) + 1) : 1;
                        return acc * Math.max(1, points);
                      }, 1);
                      return (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] text-muted-foreground/70">
                            {total} combo{total !== 1 ? 's' : ''} {total > 200 && <span className="text-warning">• will cap at 200</span>}
                          </span>
                          <button
                            onClick={runOptimizer}
                            disabled={optRunning}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl btn-gradient-primary text-primary-foreground text-[10px] font-bold disabled:opacity-50 min-h-[32px]"
                          >
                            {optRunning ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />}
                            {optRunning ? 'Running…' : 'Run Grid'}
                          </button>
                        </div>
                      );
                    })()}

                    {optError && (
                      <div className="flex items-center gap-2 p-2 rounded-xl bg-loss/5 border border-loss/15">
                        <AlertTriangle className="w-3 h-3 text-loss flex-shrink-0" />
                        <span className="text-[10px] text-loss">{optError}</span>
                      </div>
                    )}

                    {optRunning && optProgress && optProgress.total > 0 && (
                      <div className="space-y-1">
                        <div className="h-1 rounded-full bg-muted/30 overflow-hidden">
                          <div
                            className="h-full bg-primary transition-all"
                            style={{ width: `${(optProgress.done / optProgress.total) * 100}%` }}
                          />
                        </div>
                        <p className="text-[9px] text-muted-foreground/60 font-mono">
                          {optProgress.done} / {optProgress.total}
                        </p>
                      </div>
                    )}

                    {/* Leaderboard */}
                    {optOutcome && optOutcome.results.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold text-foreground">Top results (by Sharpe)</span>
                          <span className="text-[9px] text-muted-foreground/50">
                            {optOutcome.ran}/{optOutcome.totalCombos} runs{optOutcome.capped ? ' (capped)' : ''}
                          </span>
                        </div>
                        {optOutcome.baseline && (
                          <div className="text-[9px] text-muted-foreground/60 font-mono px-2">
                            Baseline: Sharpe {optOutcome.baseline.sharpeRatio.toFixed(2)} • {optOutcome.baseline.totalReturnPct.toFixed(1)}% • {optOutcome.baseline.totalTrades} trades
                          </div>
                        )}
                        <div className="overflow-x-auto rounded-xl border border-border/20">
                          <table className="w-full text-[10px]">
                            <thead className="bg-muted/30">
                              <tr>
                                <th className="text-left py-1.5 px-2 font-semibold text-muted-foreground/70">#</th>
                                <th className="text-left py-1.5 px-2 font-semibold text-muted-foreground/70">Params</th>
                                <th className="text-right py-1.5 px-2 font-semibold text-muted-foreground/70">Sharpe</th>
                                <th className="text-right py-1.5 px-2 font-semibold text-muted-foreground/70">Ret%</th>
                                <th className="text-right py-1.5 px-2 font-semibold text-muted-foreground/70 hidden sm:table-cell">DD%</th>
                                <th className="text-right py-1.5 px-2 font-semibold text-muted-foreground/70 hidden sm:table-cell">Trd</th>
                                <th className="text-right py-1.5 px-2"></th>
                              </tr>
                            </thead>
                            <tbody>
                              {optOutcome.results.slice(0, 10).map((r, i) => (
                                <tr key={i} className="border-t border-border/10 hover:bg-accent/10">
                                  <td className="py-1.5 px-2 text-muted-foreground/50 font-mono">{i + 1}</td>
                                  <td className="py-1.5 px-2 font-mono text-foreground/80">
                                    {Object.entries(r.params).map(([k, v]) => `${k.replace(/_/g, ' ')}=${v}`).join(', ')}
                                  </td>
                                  <td className={`py-1.5 px-2 text-right font-mono font-semibold ${r.sharpeRatio > 1 ? 'text-gain' : r.sharpeRatio < 0 ? 'text-loss' : 'text-foreground'}`}>
                                    {r.sharpeRatio.toFixed(2)}
                                  </td>
                                  <td className={`py-1.5 px-2 text-right font-mono ${r.totalReturnPct >= 0 ? 'text-gain' : 'text-loss'}`}>
                                    {r.totalReturnPct >= 0 ? '+' : ''}{r.totalReturnPct.toFixed(1)}
                                  </td>
                                  <td className="py-1.5 px-2 text-right font-mono text-loss hidden sm:table-cell">
                                    -{r.maxDrawdownPct.toFixed(1)}
                                  </td>
                                  <td className="py-1.5 px-2 text-right font-mono text-muted-foreground/60 hidden sm:table-cell">
                                    {r.totalTrades}
                                  </td>
                                  <td className="py-1.5 px-2 text-right">
                                    <button
                                      onClick={() => adoptOptResult(r)}
                                      className="text-[9px] text-primary hover:text-primary/80 font-semibold px-2 py-0.5 rounded-md hover:bg-primary/10"
                                    >
                                      Apply
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        <p className="text-[9px] text-muted-foreground/40 leading-relaxed px-1">
                          Tip: results with &lt; 5 trades are penalised. Cross-validate the top combo on a different date range before trusting it.
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {customResult ? (
              <div className="p-3 space-y-3 animate-fade-in">
                {customDataTimestamp && (
                  <div className="flex flex-wrap items-center gap-2.5 px-3 py-2 rounded-2xl glass-card">
                    <div className="w-2 h-2 rounded-full bg-gain animate-pulse" />
                    <span className="text-[10px] text-muted-foreground font-mono">
                      {customCandleCount} candles • {new Date(customDataTimestamp).toLocaleTimeString()}
                    </span>
                    {customPeriodLabel && (
                      <span className="text-[10px] font-semibold text-foreground/80 px-2 py-0.5 rounded-lg bg-primary/5 border border-primary/10">
                        📅 {customPeriodLabel}
                      </span>
                    )}
                    <button onClick={() => gateCustomBacktest(runCustomTest)} disabled={customRunning}
                      className="ml-auto flex items-center gap-1.5 text-[10px] text-primary hover:text-primary/80 disabled:opacity-50 font-medium">
                      <RefreshCw className={`w-3 h-3 ${customRunning ? 'animate-spin' : ''}`} /> Refresh
                    </button>
                  </div>
                )}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <GlassMetricCard label="Return" value={`${customResult.totalReturnPct >= 0 ? '+' : ''}${customResult.totalReturnPct.toFixed(2)}%`}
                    sub={`₹${customResult.totalReturn.toFixed(0)}`} positive={customResult.totalReturn >= 0} icon={<TrendingUp className="w-3 h-3" />} />
                  <GlassMetricCard label="Sharpe" value={customResult.sharpeRatio.toFixed(2)} positive={customResult.sharpeRatio > 1} />
                  <GlassMetricCard label="Max DD" value={`-${customResult.maxDrawdownPct.toFixed(2)}%`} positive={customResult.maxDrawdownPct < 15} />
                  <GlassMetricCard label="Win Rate" value={`${(customResult.winRate * 100).toFixed(1)}%`}
                    sub={`${customResult.winningTrades}W/${customResult.losingTrades}L`} positive={customResult.winRate > 0.5} />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <GlassMetricCard label="Profit Factor" value={customResult.profitFactor === Infinity ? '∞' : customResult.profitFactor.toFixed(2)} positive={customResult.profitFactor > 1.5} />
                  <GlassMetricCard label="Trades" value={customResult.totalTrades.toString()} />
                  <GlassMetricCard label="Avg Win" value={`₹${customResult.avgWin.toFixed(0)}`} positive />
                  <GlassMetricCard label="Avg Loss" value={`₹${customResult.avgLoss.toFixed(0)}`} positive={false} />
                </div>
                {/* Tear Sheet — institutional risk/return metrics */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <GlassMetricCard label="Sortino" value={customResult.tearSheet.sortinoRatio.toFixed(2)} positive={customResult.tearSheet.sortinoRatio > 1} />
                  <GlassMetricCard label="CAGR" value={`${customResult.tearSheet.cagr >= 0 ? '+' : ''}${customResult.tearSheet.cagr.toFixed(1)}%`} positive={customResult.tearSheet.cagr > 0} />
                  <GlassMetricCard label="VaR 95%" value={`-${customResult.tearSheet.varPct95.toFixed(2)}%`} sub="1-bar loss" positive={customResult.tearSheet.varPct95 < 2} />
                  <GlassMetricCard label="Exposure" value={`${customResult.tearSheet.exposurePct.toFixed(0)}%`} sub="time in market" />
                  <GlassMetricCard label="Avg R" value={customResult.tearSheet.avgRMultiple.toFixed(2)} sub="per trade" positive={customResult.tearSheet.avgRMultiple > 0} />
                  <GlassMetricCard label="Expectancy" value={`${customResult.tearSheet.expectancyR.toFixed(2)}R`} positive={customResult.tearSheet.expectancyR > 0} />
                  <GlassMetricCard label="Total R" value={customResult.tearSheet.sumRMultiple.toFixed(1)} positive={customResult.tearSheet.sumRMultiple > 0} />
                </div>


                <div className="relative">
                  <LWChart
                    data={customResult.equityCurve.map(e => ({ time: e.time, value: e.equity }))}
                    color={customResult.totalReturn >= 0 ? 'hsl(142, 71%, 45%)' : 'hsl(0, 72%, 51%)'}
                    label={`Equity — ${customResult.totalTrades} trades`}
                    height={isMobile ? '220px' : '350px'}
                  />
                  <button onClick={() => setFullscreenCustomChart('equity')}
                    className="absolute top-2.5 right-2.5 p-2 glass-card rounded-xl hover:bg-accent/50 z-10 transition-colors">
                    <Maximize2 className="w-3.5 h-3.5 text-foreground/70" />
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
                    className="absolute top-2.5 right-2.5 p-2 glass-card rounded-xl hover:bg-accent/50 z-10 transition-colors">
                    <Maximize2 className="w-3.5 h-3.5 text-foreground/70" />
                  </button>
                </div>

                <div className="glass-card rounded-2xl overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-border/20 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="w-6 h-6 rounded-lg bg-primary/10 flex items-center justify-center">
                        <BarChart3 className="w-3 h-3 text-primary" />
                      </div>
                      <h3 className="text-xs font-bold text-foreground">Trade Log</h3>
                      <span className="text-[10px] text-muted-foreground/50">{customResult.trades.length} trades</span>
                    </div>
                    <button onClick={downloadCSV} className="flex items-center gap-1.5 text-[10px] text-primary hover:text-primary/80 px-3 py-1.5 rounded-xl hover:bg-primary/10 min-h-[32px] transition-colors font-medium">
                      <Download className="w-3.5 h-3.5" /> CSV
                    </button>
                  </div>
                  <div className="overflow-auto max-h-60 scrollbar-thin">
                    <table className="w-full text-[10px]">
                      <thead className="sticky top-0 bg-card/90 backdrop-blur-sm">
                        <tr className="text-muted-foreground/60 border-b border-border/20">
                          <th className="text-left py-2 px-3 font-medium">Side</th>
                          <th className="text-right py-2 px-3 font-medium">Entry</th>
                          <th className="text-right py-2 px-3 font-medium">Exit</th>
                          <th className="text-right py-2 px-3 hidden sm:table-cell font-medium">Qty</th>
                          <th className="text-right py-2 px-3 font-medium">P&L</th>
                          <th className="text-right py-2 px-3 font-medium">%</th>
                          <th className="text-right py-2 px-3 hidden md:table-cell font-medium">Bars</th>
                          <th className="text-right py-2 px-3 hidden lg:table-cell font-medium">Reason</th>
                        </tr>
                      </thead>
                      <tbody>
                        {customResult.trades.map((t, i) => (
                          <tr key={i} className="border-b border-border/10 hover:bg-primary/5 transition-colors">
                            <td className={`py-2 px-3 font-semibold uppercase ${t.side === 'long' ? 'text-gain' : 'text-loss'}`}>
                              <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] ${t.side === 'long' ? 'bg-gain/10' : 'bg-loss/10'}`}>
                                {t.side === 'long' ? <TrendingUp className="w-2.5 h-2.5" /> : <TrendingDown className="w-2.5 h-2.5" />}
                                {t.side === 'long' ? 'Buy' : 'Sell'}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-right font-mono">
                              <div>{t.entryPrice.toFixed(2)}</div>
                              <div className="text-[9px] text-muted-foreground/60 font-sans">{formatTradeDate(t.entryTime)}</div>
                            </td>
                            <td className="py-2 px-3 text-right font-mono">
                              <div>{t.exitPrice.toFixed(2)}</div>
                              <div className="text-[9px] text-muted-foreground/60 font-sans">{formatTradeDate(t.exitTime)}</div>
                            </td>
                            <td className="py-2 px-3 text-right font-mono hidden sm:table-cell">{t.quantity.toFixed(2)}</td>
                            <td className={`py-2 px-3 text-right font-mono font-semibold ${t.pnl >= 0 ? 'text-gain' : 'text-loss'}`}>
                              {t.pnl >= 0 ? '+' : ''}{t.pnl.toFixed(0)}
                            </td>
                            <td className={`py-2 px-3 text-right font-mono ${t.pnlPct >= 0 ? 'text-gain' : 'text-loss'}`}>
                              {t.pnlPct >= 0 ? '+' : ''}{t.pnlPct.toFixed(1)}%
                            </td>
                            <td className="py-2 px-3 text-right font-mono hidden md:table-cell text-muted-foreground/50">{t.duration}</td>
                            <td className="py-2 px-3 text-right hidden lg:table-cell">
                              <span className={`text-[9px] px-2 py-0.5 rounded-full ${
                                t.exitReason === 'take_profit' ? 'bg-gain/10 text-gain' :
                                t.exitReason === 'stop_loss' ? 'bg-loss/10 text-loss' :
                                'bg-muted/50 text-muted-foreground'
                              }`}>
                                {t.exitReason.replace('_', ' ')}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-right">
                              <ExplainTradeButton
                                symbol={customSymbol}
                                mode={strategy.market === 'crypto' ? 'crypto' : 'stocks'}
                                timeframe={customInterval}
                                strategy={strategy}
                                trade={t}
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            ) : customRunning ? (
              <div className="flex-1 flex items-start justify-center px-3 pt-8 pb-6">
                <div className="w-full max-w-sm glass-card rounded-2xl border border-primary/15 p-5 flex flex-col items-center justify-center gap-3">
                <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center glow-primary flex-shrink-0">
                  <RefreshCw className="w-7 h-7 text-primary animate-spin" />
                </div>
                <p className="text-xs text-muted-foreground font-medium">Running custom strategy...</p>
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center gap-4 py-12">
                <div className="w-16 h-16 rounded-3xl glass-card flex items-center justify-center">
                  <Layers className="w-8 h-8 text-muted-foreground/20" />
                </div>
                <p className="text-xs text-muted-foreground font-medium text-center">Configure your strategy and run a backtest</p>
                <p className="text-[10px] text-muted-foreground/40 text-center">Set entry/exit rules → Run → Analyze</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
    <LowCreditsPopup open={showPresetPopup} credits={presetCredits} needed={presetCost} onWatchAd={handlePresetAd} onClose={dismissPresetPopup} />
    <CreditConfirmPopup open={showPresetConfirm} credits={presetCredits} cost={presetCost} featureName="Preset Backtest" onConfirm={handlePresetConfirm} onClose={dismissPresetConfirm} />
    <LowCreditsPopup open={showCustomPopup} credits={customCredits} needed={customCost} onWatchAd={handleCustomAd} onClose={dismissCustomPopup} />
    <CreditConfirmPopup open={showCustomConfirm} credits={customCredits} cost={customCost} featureName="Custom Backtest" onConfirm={handleCustomConfirm} onClose={dismissCustomConfirm} />
    </DesktopLayout>
  );
}
