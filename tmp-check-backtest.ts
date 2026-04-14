import { createClient } from '@supabase/supabase-js';
import { runBacktest } from './src/lib/technicalIndicators';
import { runCustomStrategy, STRATEGY_TEMPLATES } from './src/lib/strategyEngine';

const supabase = createClient(process.env.VITE_SUPABASE_URL!, process.env.VITE_SUPABASE_PUBLISHABLE_KEY!);
const { data, error } = await supabase.functions.invoke('yahoo-finance', {
  body: { symbol: '^NSEI', interval: '1d', range: '6mo', symbolIsYahoo: true },
});
if (error) throw error;
const candles = data.candles.map((c: any) => ({ time: c.time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume }));
const preset = runBacktest(candles, { initialCapital: 100000, maxRiskPerTrade: 0.02, minConfidence: 0.45, stopLossATRMultiplier: 2, takeProfitATRMultiplier: 4, commissionPct: 0.001, slippagePct: 0.001 });
const custom = runCustomStrategy(candles, STRATEGY_TEMPLATES[0]);
console.log(JSON.stringify({
  firstPresetTrade: preset.trades[0],
  firstCustomTrade: custom.trades[0],
  presetTrades: preset.totalTrades,
  customTrades: custom.totalTrades,
  presetMaxEntry: Math.max(...preset.trades.map(t => t.entryPrice), 0),
  customMaxEntry: Math.max(...custom.trades.map(t => t.entryPrice), 0)
}, null, 2));
