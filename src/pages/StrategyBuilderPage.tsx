import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import DesktopLayout from '@/components/DesktopLayout';
import { createChart, LineSeries, type IChartApi } from 'lightweight-charts';
import TopBar from '@/components/TopBar';
import { useRewardedAd } from '@/hooks/useRewardedAd';
import LowCreditsPopup from '@/components/LowCreditsPopup';
import CreditConfirmPopup from '@/components/CreditConfirmPopup';
import { fetchKlines } from '@/lib/binanceApi';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { type OHLCV } from '@/lib/technicalIndicators';
import { CRYPTO_PAIRS, useCryptoStore } from '@/stores/cryptoStore';
import { isIndianYahooSymbol } from '@/lib/tradePriceSafety';
import type { ChargeMarket } from '@/lib/tradingCharges';
import { supabase } from '@/integrations/supabase/client';
import {
  type StrategyDefinition, type StrategyResult, type RuleCondition,
  type IndicatorConfig, type IndicatorType, type ConditionSource, type ConditionOperator,
  type LogicNode, type LogicOp,
  DEFAULT_INDICATOR_PARAMS, STRATEGY_TEMPLATES,
  exportTradesCSV,
} from '@/lib/strategyEngine';
import { runCustomStrategyAsync } from '@/lib/backtestWorkerClient';
import ExplainTradeButton from '@/components/ExplainTradeButton';
import { type DateRangePreset, DATE_RANGE_OPTIONS, filterCandlesByRange, formatBacktestPeriod } from '@/lib/backtestDateRange';
import {
  Play, Settings, Plus, Trash2, Maximize2, Minimize2,
  Download, ChevronDown, ChevronRight, Save, Layers, Target,
  TrendingUp, TrendingDown, BarChart3, AlertTriangle, Film, Shield,
  RefreshCw, Calendar, HelpCircle, Sparkles, Cloud, CloudOff,
} from 'lucide-react';
import { useIsMobile } from '@/hooks/use-mobile';
import { AppSelect, type AppSelectOption } from '@/components/ui/app-select';
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from '@/components/ui/tooltip';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { saveCSV } from '@/lib/csvExport';
import {
  fetchCloudStrategies, upsertCloudStrategy, deleteCloudStrategy,
  readLocalStrategies, writeLocalStrategies, mergeStrategyLists,
} from '@/lib/strategyCloudSync';
import { toast } from 'sonner';

// ============ Sub-Components ============

function GlassMetricCard({ label, value, sub, positive }: { label: string; value: string; sub?: string; positive?: boolean }) {
  return (
    <div className="glass-card rounded-2xl p-3 hover:scale-[1.02] transition-transform duration-200">
      <div className="text-[10px] text-muted-foreground/70 mb-1 tracking-wide uppercase font-medium">{label}</div>
      <div className={`font-mono text-sm font-bold ${positive === undefined ? 'text-foreground' : positive ? 'text-gain' : 'text-loss'}`}>{value}</div>
      {sub && <div className="text-[9px] text-muted-foreground/60 mt-0.5 font-mono">{sub}</div>}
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
        <span className="text-xs font-bold text-foreground">{label}</span>
      </div>
      <div style={{ height }} ref={ref} className="w-full" />
    </div>
  );
}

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

function LogicToggle({ value, onChange, disabled, accent }: { value: 'AND' | 'OR'; onChange: (op: 'AND' | 'OR') => void; disabled?: boolean; accent: 'gain' | 'loss' }) {
  const activeCls = accent === 'gain' ? 'bg-gain/20 text-gain' : 'bg-loss/20 text-loss';
  return (
    <div className={`inline-flex rounded-lg border border-border/40 overflow-hidden ${disabled ? 'opacity-40 pointer-events-none' : ''}`}>
      {(['AND', 'OR'] as const).map(op => (
        <button
          key={op}
          type="button"
          onClick={() => onChange(op)}
          className={`px-2 py-0.5 text-[9px] font-bold tracking-wide transition-colors ${value === op ? activeCls : 'text-muted-foreground/60 hover:text-foreground'}`}
        >
          {op}
        </button>
      ))}
    </div>
  );
}

// ============ Logic Tree helpers & editor ============

const newCondId = () => `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
const newGroupId = () => `g_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

const makeCondLeaf = (): LogicNode => ({
  kind: 'cond',
  cond: { id: newCondId(), left: 'price', operator: '>', right: 'sma1' },
});

const flatToTree = (conds: RuleCondition[], op: LogicOp): LogicNode => ({
  kind: 'group', id: newGroupId(), op,
  children: conds.length ? conds.map(c => ({ kind: 'cond' as const, cond: c })) : [makeCondLeaf()],
});

const treeToFlat = (node: LogicNode): { conditions: RuleCondition[]; op: LogicOp } => {
  // Best-effort flatten: only top-level conds are preserved; nested groups/NOTs are lost.
  if (node.kind === 'cond') return { conditions: [node.cond], op: 'AND' };
  if (node.kind === 'not') return treeToFlat(node.child);
  return {
    op: node.op,
    conditions: node.children.filter(c => c.kind === 'cond').map(c => (c as { kind: 'cond'; cond: RuleCondition }).cond),
  };
};

function LogicTreeEditor({
  root, onChange, accent, depth = 0, path = [],
}: {
  root: LogicNode;
  onChange: (next: LogicNode | null) => void;
  accent: 'gain' | 'loss';
  depth?: number;
  path?: number[];
}) {
  if (root.kind === 'cond') {
    return (
      <ConditionRow
        condition={root.cond}
        onChange={c => onChange({ kind: 'cond', cond: c })}
        onRemove={() => onChange(null)}
      />
    );
  }
  if (root.kind === 'not') {
    // NOT wrapper — render the child inverted. Builder doesn't author these
    // today but presets/NL→strategy may produce them; preserve on edit.
    return (
      <div className="rounded-xl border border-muted-foreground/20 p-2 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[9px] font-bold text-muted-foreground font-mono">NOT</span>
          <button type="button" onClick={() => onChange(null)} className="text-muted-foreground/60 hover:text-loss p-0.5 rounded">
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
        <LogicTreeEditor
          root={root.child}
          onChange={c => onChange(c ? { ...root, child: c } : null)}
          accent={accent}
          depth={depth + 1}
          path={path}
        />
      </div>
    );
  }

  // After the cond/not guards above, root is narrowed to the group variant.
  const accentText = accent === 'gain' ? 'text-gain' : 'text-loss';
  const accentBg = accent === 'gain' ? 'bg-gain/10 border-gain/20' : 'bg-loss/10 border-loss/20';
  const updateChild = (idx: number, child: LogicNode | null) => {
    const next = [...root.children];
    if (child === null) next.splice(idx, 1); else next[idx] = child;
    onChange({ ...root, children: next });
  };
  const canNest = depth < 2; // Cap recursion at 3 levels for sane mobile UI.

  return (
    <div className={`rounded-xl border ${accentBg} ${depth === 0 ? 'p-2.5' : 'p-2'} space-y-2`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <LogicToggle
            value={root.op}
            onChange={op => onChange({ ...root, op })}
            disabled={root.children.length < 2}
            accent={accent}
          />
          {depth > 0 && (
            <span className="text-[9px] text-muted-foreground/60 font-mono">group</span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onChange({ ...root, children: [...root.children, makeCondLeaf()] })}
            className={`flex items-center gap-1 text-[10px] ${accentText} hover:opacity-80 px-1.5 py-0.5 rounded`}
          >
            <Plus className="w-3 h-3" /> Cond
          </button>
          {canNest && (
            <button
              type="button"
              onClick={() => onChange({
                ...root,
                children: [...root.children, { kind: 'group', id: newGroupId(), op: root.op === 'AND' ? 'OR' : 'AND', children: [makeCondLeaf()] }],
              })}
              className={`flex items-center gap-1 text-[10px] ${accentText} hover:opacity-80 px-1.5 py-0.5 rounded`}
            >
              <Plus className="w-3 h-3" /> Group
            </button>
          )}
          {depth > 0 && (
            <button
              type="button"
              onClick={() => onChange(null)}
              className="text-muted-foreground/60 hover:text-loss p-0.5 rounded"
              aria-label="Remove group"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      <div className="space-y-2">
        {root.children.map((child, i) => (
          <div key={child.kind === 'cond' ? child.cond.id : child.id}>
            {i > 0 && (
              <div className="flex justify-center -my-1">
                <span className={`text-[9px] font-bold ${accentText} px-2 py-0.5 rounded-full ${accentBg} border`}>
                  {root.op}
                </span>
              </div>
            )}
            <LogicTreeEditor
              root={child}
              onChange={c => updateChild(i, c)}
              accent={accent}
              depth={depth + 1}
              path={[...path, i]}
            />
          </div>
        ))}
        {root.children.length === 0 && (
          <p className="text-[10px] text-muted-foreground/40 italic text-center py-2">Empty group</p>
        )}
      </div>
    </div>
  );
}


// ============ Main Page ============



export default function StrategyBuilderPage() {
  const { gateWithAd: gateStrategy, showLowCreditsPopup, showConfirmPopup, handleConfirm, dismissConfirm, handleWatchAd, dismissPopup, credits, creditCost } = useRewardedAd('Strategy Backtest');
  const isMobile = useIsMobile();
  const { awardXP, unlockAchievement } = useGamificationContext();
  
  const [strategy, setStrategy] = useState<StrategyDefinition>({ ...STRATEGY_TEMPLATES[0] });
  const [result, setResult] = useState<StrategyResult | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(!isMobile);

  const [symbol, setSymbol] = useState('NIFTY 50');
  const [interval, setInterval_] = useState('1d');
  const [stockOptions, setStockOptions] = useState<{ symbol: string; name: string; yahoo_symbol: string }[]>([]);
  const [dateRange, setDateRange] = useState<DateRangePreset>('3m');
  const [periodLabel, setPeriodLabel] = useState('');

  const [addIndicatorOpen, setAddIndicatorOpen] = useState(false);
  const [newIndType, setNewIndType] = useState<IndicatorType>('EMA');
  const [newIndParams, setNewIndParams] = useState<Record<string, number>>({ ...DEFAULT_INDICATOR_PARAMS.EMA });

  const cryptoOptions: AppSelectOption[] = useMemo(() => CRYPTO_PAIRS.map(p => ({ value: p.symbol, label: p.label })), []);
  const stockSelectOptions: AppSelectOption[] = useMemo(() => stockOptions.map(s => ({ value: s.symbol, label: s.symbol, sublabel: s.name })), [stockOptions]);
  const indicatorTypeOptions: AppSelectOption[] = useMemo(() => (['EMA', 'SMA', 'RSI', 'MACD', 'BollingerBands', 'ATR'] as IndicatorType[]).map(t => ({ value: t, label: t })), []);
  const slTypeOptions: AppSelectOption[] = useMemo(() => [{ value: 'percentage', label: '% Based' }, { value: 'atr', label: 'ATR ×' }], []);
  const tpTypeOptions: AppSelectOption[] = useMemo(() => [{ value: 'percentage', label: '% Based' }, { value: 'rr_ratio', label: 'R:R Ratio' }], []);
  const cryptoIntervalOptions: AppSelectOption[] = useMemo(() => [{ value: '1m', label: '1m' }, { value: '5m', label: '5m' }, { value: '15m', label: '15m' }, { value: '1h', label: '1H' }, { value: '4h', label: '4H' }, { value: '1d', label: '1D' }], []);
  const stockIntervalOptions: AppSelectOption[] = useMemo(() => [{ value: '1m', label: '1m' }, { value: '5m', label: '5m' }, { value: '15m', label: '15m' }, { value: '1h', label: '1H' }, { value: '4h', label: '4H' }, { value: '1d', label: '1D' }, { value: '1w', label: '1W' }, { value: '1M', label: '1M' }, { value: '3M', label: '3M' }, { value: '6M', label: '6M' }, { value: '1Y', label: '1Y' }], []);
  const [fullscreenChart, setFullscreenChart] = useState<'equity' | 'drawdown' | null>(null);
  const [savedStrategies, setSavedStrategies] = useState<StrategyDefinition[]>(() => readLocalStrategies());
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [cloudReady, setCloudReady] = useState(false);

  // NL → Strategy state
  const [nlOpen, setNlOpen] = useState(false);
  const [nlPrompt, setNlPrompt] = useState('');
  const [nlBusy, setNlBusy] = useState(false);

  // One-shot cloud merge on mount (local mirror keeps things fast meanwhile)
  useEffect(() => {
    (async () => {
      try {
        const cloud = await fetchCloudStrategies();
        if (cloud.length > 0) {
          const merged = mergeStrategyLists(cloud, readLocalStrategies());
          setSavedStrategies(merged);
          writeLocalStrategies(merged);
        }
        setCloudReady(true);
      } catch { setCloudReady(true); }
    })();
  }, []);

  useEffect(() => {
    if (strategy.market !== 'stocks') return;
    (async () => {
      const { data } = await supabase.from('watchlist_stocks').select('symbol, name, yahoo_symbol').eq('is_active', true).order('symbol');
      if (data) setStockOptions(data);
    })();
  }, [strategy.market]);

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
    setStrategy({ ...template }); setSymbol(template.market === 'crypto' ? 'BTCUSDT' : 'NIFTY 50'); setResult(null);
  };
  const saveStrategy = async () => {
    const updated = [...savedStrategies.filter(s => s.name !== strategy.name), { ...strategy }];
    setSavedStrategies(updated);
    writeLocalStrategies(updated);
    awardXP('SAVE_STRATEGY').catch(() => {});
    unlockAchievement('used_strategy').catch(() => {});
    setCloudSyncing(true);
    const res = await upsertCloudStrategy(strategy);
    setCloudSyncing(false);
    if (res.ok) toast.success('Strategy saved & synced to cloud');
    else if (res.error === 'not_authenticated') toast.message('Saved locally — sign in to sync across devices');
    else toast.error('Saved locally — cloud sync failed');
  };
  const deleteStrategy = async (name: string) => {
    const updated = savedStrategies.filter(s => s.name !== name);
    setSavedStrategies(updated);
    writeLocalStrategies(updated);
    await deleteCloudStrategy(name);
  };

  const generateFromPrompt = async () => {
    const trimmed = nlPrompt.trim();
    if (trimmed.length < 8) { toast.error('Describe your strategy in a bit more detail.'); return; }
    setNlBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke('nl-to-strategy', {
        body: { prompt: trimmed, market: strategy.market },
      });
      if (error) throw error;
      if (data?.error) {
        if (data.error === 'INSUFFICIENT_CREDITS') toast.error('Not enough credits for AI generation.');
        else toast.error(typeof data.error === 'string' ? data.error : 'AI generation failed');
        return;
      }
      const gen = data?.strategy as StrategyDefinition | undefined;
      if (!gen) { toast.error('AI returned no strategy.'); return; }
      setStrategy({ ...gen });
      setResult(null);
      setNlOpen(false);
      setNlPrompt('');
      toast.success(`Generated "${gen.name}" — review and run`);
    } catch (e: any) {
      toast.error(e?.message || 'AI generation failed');
    } finally {
      setNlBusy(false);
    }
  };


  const runTest = async (): Promise<boolean> => {
    if (isMobile) setSidebarOpen(false);
    setRunning(true); setError(null); setResult(null);
    try {
      let allCandles: OHLCV[];
      if (strategy.market === 'crypto') {
        const raw = await fetchKlines(symbol, interval, 1000);
        allCandles = raw.map(c => ({ time: c.time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume }));
      } else {
        const tfMap: Record<string, string> = { '1m': '1m', '5m': '5m', '15m': '15m', '1h': '1H', '4h': '4H', '1d': '1D', '1w': '1W', '1M': '1M', '3M': '3M', '6M': '6M', '1Y': '1Y' };
        const tf = tfMap[interval] || '1D';
        const selectedStock = stockOptions.find(stock => stock.symbol === symbol);
        const yahooSymbol = selectedStock?.yahoo_symbol || symbol;
        const data = await fetchYahooFinanceData(yahooSymbol, tf, true, undefined, true, true);
        allCandles = data.candles.map(c => ({ time: c.time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume }));
      }
      const candles = filterCandlesByRange(allCandles, dateRange);
      setPeriodLabel(formatBacktestPeriod(candles));
      if (candles.length < 80) { setError(`Only ${candles.length} candles in selected range. Need ≥80. Try a longer date range or shorter interval.`); setRunning(false); return false; }
      const usdToInr = useCryptoStore.getState().usdToInr;
      let chargeMarket: ChargeMarket;
      let usdInrRate = 1;
      if (strategy.market === 'crypto') {
        chargeMarket = 'crypto'; usdInrRate = usdToInr;
      } else {
        const selectedStock = stockOptions.find(s => s.symbol === symbol);
        const yahooSymbol = selectedStock?.yahoo_symbol || symbol;
        if (isIndianYahooSymbol(yahooSymbol)) chargeMarket = 'in_stock';
        else { chargeMarket = 'us_stock'; usdInrRate = usdToInr; }
      }
      const stratResult = await runCustomStrategyAsync(candles, { ...strategy, chargeMarket, usdInrRate });
      setResult(stratResult);
      awardXP('BACKTEST_USED').catch(() => {});
      unlockAchievement('used_backtest').catch(() => {});
      return true;
    } catch (e: any) { setError(e.message || 'Backtest failed'); return false; }
    finally { setRunning(false); }
  };

  const downloadCSV = async () => {
    if (!result) return;
    const csv = exportTradesCSV(result.trades);
    const filename = `${strategy.name.replace(/\s+/g, '_')}_trades.csv`;
    try {
      await saveCSV(csv, filename);
      const { toast } = await import('sonner');
      toast.success('CSV saved to Documents folder', { description: filename });
      unlockAchievement('used_export').catch(() => {});
    } catch (err: any) {
      const { toast } = await import('sonner');
      toast.error('CSV export failed', { description: err?.message || 'Unknown error' });
    }
  };

  // Fullscreen chart overlay
  if (fullscreenChart && result) {
    const isEquity = fullscreenChart === 'equity';
    const data = isEquity ? result.equityCurve.map(e => ({ time: e.time, value: e.equity })) : result.drawdownCurve.map(d => ({ time: d.time, value: d.drawdown }));
    return (
      <div className="fixed inset-0 z-[100] bg-background flex flex-col">
        <div className="flex items-center justify-between px-4 py-3 border-b border-border/30 glass-card-strong">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-primary/10 flex items-center justify-center">
              <TrendingUp className="w-4 h-4 text-primary" />
            </div>
            <h3 className="text-sm font-bold text-foreground">{isEquity ? 'Equity Curve' : 'Drawdown'}</h3>
          </div>
          <button onClick={() => setFullscreenChart(null)} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-xl glass-card text-foreground hover:bg-accent/50 transition-colors">
            <Minimize2 className="w-3.5 h-3.5" /> Exit
          </button>
        </div>
        <div className="flex-1 min-h-0">
          <LWChart data={data} color={isEquity ? (result.totalReturn >= 0 ? 'hsl(142, 71%, 45%)' : 'hsl(0, 72%, 51%)') : 'hsl(0, 72%, 51%)'} label="" height="100%" />
        </div>
      </div>
    );
  }

  const strategyPanel = (
    <div className="h-full flex flex-col overflow-hidden">
      <div className="flex-1 overflow-y-auto overscroll-contain p-3 space-y-4 scrollbar-thin" style={{ WebkitOverflowScrolling: 'touch' }}>
        {/* Strategy Name */}
        <div>
          <label className="text-[10px] text-muted-foreground/70 block mb-1.5 tracking-wide uppercase font-medium">Strategy Name</label>
          <input type="text" value={strategy.name} onChange={e => updateStrategy({ name: e.target.value })}
            className="w-full glass-input text-foreground text-xs font-semibold px-3 py-2.5 rounded-xl" />
        </div>

        {/* AI Generator */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-[10px] text-muted-foreground/70 tracking-wide uppercase font-medium">Describe your strategy</label>
            <button
              onClick={() => setNlOpen(o => !o)}
              className="flex items-center gap-1 text-[10px] px-2 py-1 rounded-lg glass-card text-primary hover:bg-primary/10 font-bold transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {nlOpen ? 'Close' : 'AI Generate'}
            </button>
          </div>
          {nlOpen && (
            <div className="glass-card rounded-xl p-3 space-y-2 animate-fade-in">
              <textarea
                value={nlPrompt}
                onChange={e => setNlPrompt(e.target.value.slice(0, 800))}
                placeholder='e.g. "Go long when RSI crosses above 30 and price is above the 50 EMA. Exit when RSI > 70 or stop-loss at 2%."'
                rows={3}
                className="w-full glass-input text-foreground text-[11px] px-2.5 py-2 rounded-lg resize-none"
              />
              <div className="flex items-center justify-between text-[9px] text-muted-foreground/60">
                <span>{nlPrompt.length}/800 · costs 2 credits</span>
                <button
                  onClick={generateFromPrompt}
                  disabled={nlBusy || nlPrompt.trim().length < 8}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg btn-gradient-primary text-primary-foreground text-[10px] font-bold disabled:opacity-50 min-h-[32px]"
                >
                  {nlBusy ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                  {nlBusy ? 'Thinking…' : 'Generate'}
                </button>
              </div>
              <p className="text-[9px] text-muted-foreground/50 italic">
                AI Insight only — non-advisory. Always review the rules before running.
              </p>
            </div>
          )}
        </div>

        {/* Templates */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-[10px] text-muted-foreground/70 tracking-wide uppercase font-medium">Templates</label>
            <span className="flex items-center gap-1 text-[9px] text-muted-foreground/60">
              {cloudSyncing
                ? <><RefreshCw className="w-3 h-3 animate-spin" /> Syncing…</>
                : cloudReady
                  ? <><Cloud className="w-3 h-3 text-gain" /> Cloud synced</>
                  : <><CloudOff className="w-3 h-3" /> Local only</>}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto overscroll-contain scrollbar-thin">
            {STRATEGY_TEMPLATES.map(t => (
              <button key={t.name} onClick={() => loadTemplate(t)}
                className={`pill-chip px-3 py-1.5 text-[10px] rounded-full min-h-[30px] active:scale-95 font-medium ${
                  strategy.name === t.name
                    ? 'pill-chip-active text-primary-foreground font-bold'
                    : 'glass-card text-muted-foreground hover:text-foreground'
                }`}>
                {t.name}
              </button>
            ))}
          </div>
          {savedStrategies.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {savedStrategies.map(s => (
                <div key={s.name} className="flex items-center gap-0.5">
                  <button onClick={() => loadTemplate(s)}
                    className="pill-chip px-3 py-1.5 text-[10px] rounded-full glass-card text-foreground hover:bg-accent/50 font-medium">
                    {s.name}
                  </button>
                  <button onClick={() => deleteStrategy(s.name)} className="p-1 text-loss/40 hover:text-loss transition-colors"><Trash2 className="w-3 h-3" /></button>
                </div>
              ))}
            </div>
          )}
        </div>


        {/* Market & Asset */}
        <div className="space-y-3">
          <div>
            <label className="text-[10px] text-muted-foreground/70 block mb-1.5 tracking-wide uppercase font-medium">Market</label>
            <div className="flex gap-1.5">
              {(['crypto', 'stocks'] as const).map(m => (
                <button key={m} onClick={() => { updateStrategy({ market: m }); setSymbol(m === 'crypto' ? 'BTCUSDT' : 'NIFTY 50'); }}
                  className={`flex-1 px-3 py-2 text-[10px] rounded-xl capitalize min-h-[36px] active:scale-95 font-medium transition-all ${
                    strategy.market === m
                      ? 'btn-gradient-primary text-primary-foreground'
                      : 'glass-card text-muted-foreground hover:text-foreground'
                  }`}>
                  {m}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-[10px] text-muted-foreground/70 block mb-1.5 tracking-wide uppercase font-medium">Asset</label>
            {strategy.market === 'crypto' ? (
              <AppSelect compact searchable value={symbol} onChange={setSymbol} options={cryptoOptions} />
            ) : (
              <AppSelect compact searchable value={symbol} onChange={setSymbol} options={stockSelectOptions} />
            )}
          </div>

          <div>
            <div className="flex items-center gap-1 mb-1.5">
              <label className="text-[10px] text-muted-foreground/70 tracking-wide uppercase font-medium">Timeframe</label>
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
            </div>
            <AppSelect compact value={interval} onChange={setInterval_}
              options={strategy.market === 'crypto' ? cryptoIntervalOptions : stockIntervalOptions} />
          </div>

          <div>
            <div className="flex items-center gap-1 mb-1.5">
              <Calendar className="w-3 h-3 text-muted-foreground/50" />
              <label className="text-[10px] text-muted-foreground/70 tracking-wide uppercase font-medium">Date Range</label>
            </div>
            <AppSelect compact value={dateRange} onChange={v => setDateRange(v as DateRangePreset)}
              options={DATE_RANGE_OPTIONS} />
          </div>
        </div>

        {/* Indicators */}
        <div>
          <SectionHeader icon={<Layers className="w-3.5 h-3.5 text-primary" />} title="Indicators" color="bg-primary/10"
            action={
              <button onClick={() => setAddIndicatorOpen(!addIndicatorOpen)} className="flex items-center gap-1 text-[10px] text-primary hover:text-primary/80 px-2 py-1 rounded-lg hover:bg-primary/10 transition-colors font-medium">
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            }
          />
          <div className="flex flex-wrap gap-1.5">
            {strategy.indicators.map((ind, i) => (
              <IndicatorBadge key={i} config={ind} onRemove={() => removeIndicator(i)} />
            ))}
          </div>
          {addIndicatorOpen && (
            <div className="mt-2 p-3 glass-card rounded-xl space-y-2.5 animate-fade-in">
              <AppSelect compact value={newIndType} onChange={v => {
                const t = v as IndicatorType;
                setNewIndType(t); setNewIndParams({ ...DEFAULT_INDICATOR_PARAMS[t] });
              }} options={indicatorTypeOptions} />
              <div className="flex flex-wrap gap-2">
                {Object.entries(newIndParams).map(([key, val]) => (
                  <div key={key} className="flex items-center gap-1.5">
                    <label className="text-[9px] text-muted-foreground/70 font-medium">{key}</label>
                    <input type="number" value={val}
                      onChange={e => setNewIndParams({ ...newIndParams, [key]: Number(e.target.value) })}
                      className="glass-input text-foreground text-[10px] font-mono px-2 py-1.5 rounded-lg w-14" />
                  </div>
                ))}
              </div>
              <button onClick={addIndicator} className="w-full px-3 py-2 text-[10px] btn-gradient-primary text-primary-foreground rounded-xl font-bold min-h-[36px]">
                Add {newIndType}
              </button>
            </div>
          )}
        </div>

        {/* Entry Conditions */}
        <div>
          <SectionHeader icon={<TrendingUp className="w-3.5 h-3.5 text-gain" />} title="Entry Rules" color="bg-gain/10"
            action={
              <div className="flex items-center gap-2">
                {!strategy.entryTree && (
                  <LogicToggle
                    value={strategy.entryLogic ?? 'AND'}
                    onChange={op => updateStrategy({ entryLogic: op })}
                    disabled={strategy.entryConditions.length < 2}
                    accent="gain"
                  />
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (strategy.entryTree) {
                      const flat = treeToFlat(strategy.entryTree);
                      updateStrategy({ entryTree: undefined, entryConditions: flat.conditions, entryLogic: flat.op });
                    } else {
                      updateStrategy({ entryTree: flatToTree(strategy.entryConditions, strategy.entryLogic ?? 'AND') });
                    }
                  }}
                  className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${strategy.entryTree ? 'bg-gain/20 text-gain border-gain/40' : 'text-muted-foreground/60 border-border/40 hover:text-gain'}`}
                  title={strategy.entryTree ? 'Advanced groups ON — click to flatten' : 'Enable nested AND/OR groups'}
                >
                  ƒ(x)
                </button>
                {!strategy.entryTree && (
                  <button onClick={() => addCondition('entry')} className="flex items-center gap-1 text-[10px] text-gain hover:text-gain/80 px-2 py-1 rounded-lg hover:bg-gain/10 transition-colors font-medium">
                    <Plus className="w-3.5 h-3.5" /> Add
                  </button>
                )}
              </div>
            }
          />
          {strategy.entryTree ? (
            <LogicTreeEditor
              root={strategy.entryTree}
              accent="gain"
              onChange={next => updateStrategy({ entryTree: next ?? { kind: 'group', id: newGroupId(), op: 'AND', children: [makeCondLeaf()] } })}
            />
          ) : (
            <div className="space-y-2">
              {strategy.entryConditions.map((c, i) => (
                <div key={c.id}>
                  {i > 0 && (
                    <div className="flex justify-center -my-1">
                      <span className="text-[9px] font-bold text-gain/70 px-2 py-0.5 rounded-full bg-gain/10 border border-gain/20">
                        {strategy.entryLogic ?? 'AND'}
                      </span>
                    </div>
                  )}
                  <ConditionRow condition={c} onChange={cond => updateCondition('entry', i, cond)} onRemove={() => removeCondition('entry', i)} />
                </div>
              ))}
              {strategy.entryConditions.length === 0 && <p className="text-[10px] text-muted-foreground/40 italic text-center py-3">No entry conditions</p>}
            </div>
          )}
        </div>

        {/* Exit Conditions */}
        <div>
          <SectionHeader icon={<TrendingDown className="w-3.5 h-3.5 text-loss" />} title="Exit Rules" color="bg-loss/10"
            action={
              <div className="flex items-center gap-2">
                {!strategy.exitTree && (
                  <LogicToggle
                    value={strategy.exitLogic ?? 'AND'}
                    onChange={op => updateStrategy({ exitLogic: op })}
                    disabled={strategy.exitConditions.length < 2}
                    accent="loss"
                  />
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (strategy.exitTree) {
                      const flat = treeToFlat(strategy.exitTree);
                      updateStrategy({ exitTree: undefined, exitConditions: flat.conditions, exitLogic: flat.op });
                    } else {
                      updateStrategy({ exitTree: flatToTree(strategy.exitConditions, strategy.exitLogic ?? 'AND') });
                    }
                  }}
                  className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${strategy.exitTree ? 'bg-loss/20 text-loss border-loss/40' : 'text-muted-foreground/60 border-border/40 hover:text-loss'}`}
                  title={strategy.exitTree ? 'Advanced groups ON — click to flatten' : 'Enable nested AND/OR groups'}
                >
                  ƒ(x)
                </button>
                {!strategy.exitTree && (
                  <button onClick={() => addCondition('exit')} className="flex items-center gap-1 text-[10px] text-loss hover:text-loss/80 px-2 py-1 rounded-lg hover:bg-loss/10 transition-colors font-medium">
                    <Plus className="w-3.5 h-3.5" /> Add
                  </button>
                )}
              </div>
            }
          />
          {strategy.exitTree ? (
            <LogicTreeEditor
              root={strategy.exitTree}
              accent="loss"
              onChange={next => updateStrategy({ exitTree: next ?? { kind: 'group', id: newGroupId(), op: 'AND', children: [makeCondLeaf()] } })}
            />
          ) : (
            <div className="space-y-2">
              {strategy.exitConditions.map((c, i) => (
                <div key={c.id}>
                  {i > 0 && (
                    <div className="flex justify-center -my-1">
                      <span className="text-[9px] font-bold text-loss/70 px-2 py-0.5 rounded-full bg-loss/10 border border-loss/20">
                        {strategy.exitLogic ?? 'AND'}
                      </span>
                    </div>
                  )}
                  <ConditionRow condition={c} onChange={cond => updateCondition('exit', i, cond)} onRemove={() => removeCondition('exit', i)} />
                </div>
              ))}
              {strategy.exitConditions.length === 0 && <p className="text-[10px] text-muted-foreground/40 italic text-center py-3">No exit conditions</p>}
            </div>
          )}
        </div>


        {/* Risk Management */}
        <div>
          <SectionHeader icon={<Shield className="w-3.5 h-3.5 text-warning" />} title="Risk Management" color="bg-warning/10" />
          <div className="glass-card rounded-xl p-3 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[9px] text-muted-foreground/70 block mb-1 font-medium">Stop Loss</label>
                <AppSelect compact value={strategy.stopLoss.type} onChange={v => updateStrategy({ stopLoss: { ...strategy.stopLoss, type: v as any } })}
                  options={slTypeOptions} className="mb-1" />
                <input type="number" step={0.5} value={strategy.stopLoss.value}
                  onChange={e => updateStrategy({ stopLoss: { ...strategy.stopLoss, value: Number(e.target.value) } })}
                  className="w-full glass-input text-foreground text-[10px] font-mono px-2.5 py-1.5 rounded-lg" />
              </div>
              <div>
                <label className="text-[9px] text-muted-foreground/70 block mb-1 font-medium">Take Profit</label>
                <AppSelect compact value={strategy.takeProfit.type} onChange={v => updateStrategy({ takeProfit: { ...strategy.takeProfit, type: v as any } })}
                  options={tpTypeOptions} className="mb-1" />
                <input type="number" step={0.5} value={strategy.takeProfit.value}
                  onChange={e => updateStrategy({ takeProfit: { ...strategy.takeProfit, value: Number(e.target.value) } })}
                  className="w-full glass-input text-foreground text-[10px] font-mono px-2.5 py-1.5 rounded-lg" />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-[9px] text-muted-foreground/70 block mb-1 font-medium">Capital (₹)</label>
                <input type="number" step={10000} value={strategy.initialCapital}
                  onChange={e => updateStrategy({ initialCapital: Number(e.target.value) })}
                  className="w-full glass-input text-foreground text-[10px] font-mono px-2 py-1.5 rounded-lg" />
              </div>
              <div>
                <label className="text-[9px] text-muted-foreground/70 block mb-1 font-medium">Size %</label>
                <input type="number" step={1} value={strategy.positionSizePct}
                  onChange={e => updateStrategy({ positionSizePct: Number(e.target.value) })}
                  className="w-full glass-input text-foreground text-[10px] font-mono px-2 py-1.5 rounded-lg" />
              </div>
              <div>
                <label className="text-[9px] text-muted-foreground/70 block mb-1 font-medium">Fee %</label>
                <input type="number" step={0.001} value={strategy.commissionPct * 100}
                  onChange={e => updateStrategy({ commissionPct: Number(e.target.value) / 100 })}
                  className="w-full glass-input text-foreground text-[10px] font-mono px-2 py-1.5 rounded-lg" />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Sticky bottom action bar */}
      <div className="flex-shrink-0 flex gap-2 p-3 border-t border-border/30 glass-card-strong">
        <button onClick={() => gateStrategy(runTest)} disabled={running || (!strategy.entryTree && strategy.entryConditions.length === 0)}
          className="flex-1 flex items-center justify-center gap-2 px-3 py-3 text-xs font-bold rounded-2xl btn-gradient-primary text-primary-foreground min-h-[48px]">
          {running ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
          {running ? 'Running...' : 'Run Backtest'}
        </button>
        <button onClick={saveStrategy} className="px-3 py-3 rounded-2xl glass-card text-foreground hover:bg-accent/50 min-h-[48px] transition-colors" title="Save Strategy">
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
      <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
        {/* Mobile: Toggle bar */}
        {isMobile && !running && (
          <button 
            onClick={() => setSidebarOpen(!sidebarOpen)} 
            className="flex items-center gap-2.5 px-4 py-2.5 glass-card-strong border-b border-border/20 active:bg-accent/30 min-h-[48px] transition-colors"
          >
            <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center">
              <Settings className="w-3.5 h-3.5 text-primary" />
            </div>
            <span className="text-xs font-bold text-foreground flex-1 text-left">{strategy.name}</span>
            <span className="text-[10px] text-muted-foreground/60 font-mono">{symbol} • {interval}</span>
            <ChevronDown className={`w-4 h-4 text-muted-foreground/50 transition-transform duration-200 ${sidebarOpen ? 'rotate-180' : ''}`} />
          </button>
        )}

        {/* Sidebar */}
        {sidebarOpen && !(isMobile && running) && (
          <div className={`${isMobile ? 'max-h-[60vh] border-b border-border/20' : 'w-72 lg:w-80 border-r border-border/20'} glass-card-strong flex-shrink-0 overflow-hidden`}>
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
              <span className="text-[10px] text-muted-foreground/50 font-mono">• {symbol} • {interval}</span>
              {result && (
                <span className={`text-xs font-mono font-bold ml-auto ${result.totalReturn >= 0 ? 'text-gain' : 'text-loss'}`}>
                  {result.totalReturnPct >= 0 ? '+' : ''}{result.totalReturnPct.toFixed(2)}%
                </span>
              )}
            </div>
          )}

          {error && (
            <div className="flex items-center gap-2.5 p-3 m-3 rounded-2xl bg-loss/5 border border-loss/15">
              <AlertTriangle className="w-4 h-4 text-loss flex-shrink-0" />
              <span className="text-xs text-loss">{error}</span>
            </div>
          )}

          {result ? (
            <div className="p-3 space-y-3 animate-fade-in">
              {periodLabel && (
                <div className="flex items-center gap-2.5 px-3 py-2 rounded-2xl glass-card">
                  <div className="w-2 h-2 rounded-full bg-gain animate-pulse" />
                  <span className="text-[10px] font-semibold text-foreground/80 px-2 py-0.5 rounded-lg bg-primary/5 border border-primary/10">
                    📅 {periodLabel}
                  </span>
                  <span className="text-[10px] text-muted-foreground font-mono">{result.totalTrades} trades</span>
                </div>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <GlassMetricCard label="Return" value={`${result.totalReturnPct >= 0 ? '+' : ''}${result.totalReturnPct.toFixed(2)}%`}
                  sub={`₹${result.totalReturn.toFixed(0)}`} positive={result.totalReturn >= 0} />
                <GlassMetricCard label="Sharpe" value={result.sharpeRatio.toFixed(2)} positive={result.sharpeRatio > 1} />
                <GlassMetricCard label="Max DD" value={`-${result.maxDrawdownPct.toFixed(2)}%`} positive={result.maxDrawdownPct < 15} />
                <GlassMetricCard label="Win Rate" value={`${(result.winRate * 100).toFixed(1)}%`}
                  sub={`${result.winningTrades}W/${result.losingTrades}L`} positive={result.winRate > 0.5} />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <GlassMetricCard label="Profit Factor" value={result.profitFactor === Infinity ? '∞' : result.profitFactor.toFixed(2)} positive={result.profitFactor > 1.5} />
                <GlassMetricCard label="Trades" value={result.totalTrades.toString()} />
                <GlassMetricCard label="Avg Win" value={`₹${result.avgWin.toFixed(0)}`} positive />
                <GlassMetricCard label="Avg Loss" value={`₹${result.avgLoss.toFixed(0)}`} positive={false} />
              </div>

              {/* Equity Curve */}
              <div className="relative">
                <LWChart
                  data={result.equityCurve.map(e => ({ time: e.time, value: e.equity }))}
                  color={result.totalReturn >= 0 ? 'hsl(142, 71%, 45%)' : 'hsl(0, 72%, 51%)'}
                  label={`Equity — ${result.totalTrades} trades`}
                  height={isMobile ? '220px' : '350px'}
                />
                <button onClick={() => setFullscreenChart('equity')}
                  className="absolute top-2.5 right-2.5 p-2 glass-card rounded-xl hover:bg-accent/50 z-10 transition-colors">
                  <Maximize2 className="w-3.5 h-3.5 text-foreground/70" />
                </button>
              </div>

              {/* Drawdown */}
              <div className="relative">
                <LWChart
                  data={result.drawdownCurve.map(d => ({ time: d.time, value: d.drawdown }))}
                  color="hsl(0, 72%, 51%)"
                  label="Drawdown %"
                  height={isMobile ? '150px' : '200px'}
                />
                <button onClick={() => setFullscreenChart('drawdown')}
                  className="absolute top-2.5 right-2.5 p-2 glass-card rounded-xl hover:bg-accent/50 z-10 transition-colors">
                  <Maximize2 className="w-3.5 h-3.5 text-foreground/70" />
                </button>
              </div>

              {/* Trade Log */}
              <div className="glass-card rounded-2xl overflow-hidden">
                <div className="px-4 py-2.5 border-b border-border/20 flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-6 h-6 rounded-lg bg-primary/10 flex items-center justify-center">
                      <BarChart3 className="w-3 h-3 text-primary" />
                    </div>
                    <h3 className="text-xs font-bold text-foreground">Trade Log</h3>
                    <span className="text-[10px] text-muted-foreground/50">{result.trades.length} trades</span>
                  </div>
                  <button onClick={downloadCSV} className="flex items-center gap-1.5 text-[10px] text-primary hover:text-primary/80 px-3 py-1.5 rounded-xl hover:bg-primary/10 min-h-[32px] transition-colors font-medium">
                    <Download className="w-3.5 h-3.5" /> CSV
                  </button>
                </div>
                <div className="overflow-auto max-h-60 scrollbar-thin">
                  <table className="w-full text-[10px]">
                    <thead className="sticky top-0 bg-card/90 backdrop-blur-sm">
                      <tr className="text-muted-foreground/60 border-b border-border/20">
                        <th className="text-left py-2 px-3 font-medium">#</th>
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
                      {result.trades.map((t, i) => (
                        <tr key={i} className="border-b border-border/10 hover:bg-primary/5 transition-colors">
                          <td className="py-2 px-3 text-muted-foreground/50">{i + 1}</td>
                          <td className="py-2 px-3 text-right font-mono">{t.entryPrice.toFixed(2)}</td>
                          <td className="py-2 px-3 text-right font-mono">{t.exitPrice.toFixed(2)}</td>
                          <td className="py-2 px-3 text-right font-mono hidden sm:table-cell">{t.quantity}</td>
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
                              symbol={symbol}
                              mode={strategy.market === 'crypto' ? 'crypto' : 'stocks'}
                              timeframe={interval}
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
          ) : running ? (
            <div className="flex-1 flex items-start justify-center px-3 pt-8 pb-6">
              <div className="w-full max-w-sm glass-card rounded-2xl border border-primary/15 p-5 flex flex-col items-center justify-center gap-3">
              <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center glow-primary flex-shrink-0">
                <RefreshCw className="w-7 h-7 text-primary animate-spin" />
              </div>
              <p className="text-xs text-muted-foreground font-medium">Running strategy...</p>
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
    </div>
    <LowCreditsPopup open={showLowCreditsPopup} credits={credits} needed={creditCost} onWatchAd={handleWatchAd} onClose={dismissPopup} />
    <CreditConfirmPopup open={showConfirmPopup} credits={credits} cost={creditCost} featureName="Strategy Backtest" onConfirm={handleConfirm} onClose={dismissConfirm} />
    </DesktopLayout>
  );
}
