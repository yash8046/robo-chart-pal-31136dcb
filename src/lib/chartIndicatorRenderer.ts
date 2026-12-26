// Library-driven chart indicator renderer.
// Used by TradingChart + CryptoChart. Renders any indicator from
// `indicatorLibrary.ts` onto a lightweight-charts IChartApi.

import { LineSeries, type IChartApi, type ISeriesApi } from 'lightweight-charts';
import type { OHLCV } from './technicalIndicators';
import {
  calcSMA, calcEMA, calcRSI, calcMACD, calcBollingerBands, calcVWAP, calcATR,
} from './technicalIndicators';
import {
  calcWMA, calcHMA, calcVWMA, calcSupertrend, calcIchimoku, calcPSAR,
  calcKeltner, calcDonchian, calcStdDev,
  calcStochRSI, calcStochastic, calcCCI, calcMomentum, calcROC, calcWilliamsR,
  calcOBV, calcAD, calcMFI, calcCMF,
  calcDMI, calcAroon, calcLinearRegression, calcElderRay, calcPivots,
  calcDEMA, calcTEMA, calcALMA, calcKAMA, calcZLEMA, calcT3, calcSMMA, calcLSMA, calcMcGinley, calcGMMA,
  calcBBPercentB, calcBBWidth, calcChandelier, calcSTARC,
  calcCamarilla, calcWoodie,
  calcTSI, calcFisher, calcAO, calcAC, calcCoppock, calcDPO, calcTRIX, calcPPO, calcUltimateOscillator, calcCMO,
  calcForceIndex, calcEMV, calcKlinger, calcPVT, calcVolumeOsc,
  calcHistoricalVolatility, calcChoppiness, calcUlcer, calcRVI, calcZScore,
  calcHalfTrend, calcSSL,
  calcMedianPrice, calcTypicalPrice, calcWeightedClose, calcTrueRange, calcNATR,
  calcVortex, calcKST, calcSTC, calcTII, calcMassIndex, calcBOP, calcConnorsRSI,
  calcSMI, calcAlligator, calcDisparity, calcKDJ, calcNVI, calcPVI, calcTwiggsMF, calcVROC,
  calcRainbow, calcFibPivots, calcDeMarkPivots,
} from './extendedIndicators';
import type { IndicatorConfig } from '@/hooks/useChartIndicators';
import { INDICATOR_INDEX } from './indicatorLibrary';
import { PACK_100 } from './indicatorPack100';
import { PACK_200 } from './indicatorPack200';
import { PACK_300 } from './indicatorPack300';
import { PACK_400 } from './indicatorPack400';
import { PACK_500 } from './indicatorPack500';

/** One line of an indicator, worked out but not drawn yet. */
export interface IndicatorPlot { title: string; color: string; width: number; style: number; /** Oscillators share the pane of their type; price lines have none. */ pane?: string; data: { time: unknown; value: number }[] }

/** Takes the place of the chart while the values are worked out, and keeps what would have been drawn. */
class PlotRecorder {
  plots: IndicatorPlot[] = [];
}
interface PlotLine { setData: (data: IndicatorPlot['data']) => void; applyOptions: (o: { lineWidth?: number; lineStyle?: number }) => void }

const mkLine = (chart: PlotRecorder, color: string, title: string, paneId?: string, dash = false): PlotLine => {
  const plot: IndicatorPlot = { title, color, width: 1, style: dash ? 2 : 0, pane: paneId, data: [] };
  chart.plots.push(plot);
  return {
    setData: data => { plot.data = data; },
    applyOptions: o => { if (o.lineWidth) plot.width = o.lineWidth; if (o.lineStyle !== undefined) plot.style = o.lineStyle; },
  };
};

const mapData = (vals: number[], candles: OHLCV[]) =>
  vals.map((v, i) => ({ time: candles[i].time as any, value: v })).filter(d => Number.isFinite(d.value));

/** Values of one indicator for these candles. Pure: the chart is not touched. */
export function indicatorPlots(ind: Pick<IndicatorConfig, 'type' | 'params' | 'color'>, candles: OHLCV[]): IndicatorPlot[] {
  const def = INDICATOR_INDEX[ind.type];
  if (!def || !candles.length) return [];
  const chart = new PlotRecorder();
  const closes = candles.map(c => c.close);
  const p = ind.params || {};
  const pane = `osc-${ind.type}`; // share pane across same-type indicators
  const push = (s: PlotLine) => s;

  try {
    switch (ind.type) {
      // ── Single-line price overlays ──
      case 'sma': {
        const s = push(mkLine(chart, ind.color, `SMA ${p.period}`));
        s.setData(mapData(calcSMA(closes, p.period || 20), candles)); break;
      }
      case 'ema': {
        const s = push(mkLine(chart, ind.color, `EMA ${p.period}`));
        s.setData(mapData(calcEMA(closes, p.period || 12), candles)); break;
      }
      case 'wma': {
        const s = push(mkLine(chart, ind.color, `WMA ${p.period}`));
        s.setData(mapData(calcWMA(closes, p.period || 20), candles)); break;
      }
      case 'hma': {
        const s = push(mkLine(chart, ind.color, `HMA ${p.period}`));
        s.setData(mapData(calcHMA(closes, p.period || 20), candles)); break;
      }
      case 'vwma': {
        const s = push(mkLine(chart, ind.color, `VWMA ${p.period}`));
        s.setData(mapData(calcVWMA(candles, p.period || 20), candles)); break;
      }
      case 'vwap': {
        const s = push(mkLine(chart, ind.color, 'VWAP'));
        s.setData(mapData(calcVWAP(candles), candles)); break;
      }
      case 'linreg': {
        const s = push(mkLine(chart, ind.color, `LinReg ${p.period}`));
        s.setData(mapData(calcLinearRegression(closes, p.period || 20), candles)); break;
      }

      // ── Bands / multi-line overlays ──
      case 'bollinger': {
        const bb = calcBollingerBands(closes, p.period || 20, p.mult || 2);
        const u = push(mkLine(chart, ind.color, 'BB U'));
        const m = push(mkLine(chart, `${ind.color}80`, 'BB M', undefined, true));
        const l = push(mkLine(chart, ind.color, 'BB L'));
        u.setData(mapData(bb.map(b => b.upper), candles));
        m.setData(mapData(bb.map(b => b.middle), candles));
        l.setData(mapData(bb.map(b => b.lower), candles));
        break;
      }
      case 'keltner': {
        const k = calcKeltner(candles, p.period || 20, p.mult || 2);
        push(mkLine(chart, ind.color, 'KC U')).setData(mapData(k.map(x => x.upper), candles));
        push(mkLine(chart, `${ind.color}80`, 'KC M', undefined, true)).setData(mapData(k.map(x => x.middle), candles));
        push(mkLine(chart, ind.color, 'KC L')).setData(mapData(k.map(x => x.lower), candles));
        break;
      }
      case 'donchian': {
        const d = calcDonchian(candles, p.period || 20);
        push(mkLine(chart, ind.color, 'DC U')).setData(mapData(d.map(x => x.upper), candles));
        push(mkLine(chart, `${ind.color}80`, 'DC M', undefined, true)).setData(mapData(d.map(x => x.middle), candles));
        push(mkLine(chart, ind.color, 'DC L')).setData(mapData(d.map(x => x.lower), candles));
        break;
      }
      case 'supertrend': {
        const st = calcSupertrend(candles, p.period || 10, p.mult || 3);
        const s = push(mkLine(chart, ind.color, 'Supertrend'));
        s.applyOptions({ lineWidth: 2 } as any);
        s.setData(mapData(st.line, candles));
        break;
      }
      case 'ichimoku': {
        const ic = calcIchimoku(candles, p.tenkan || 9, p.kijun || 26, p.senkouB || 52);
        push(mkLine(chart, '#06b6d4', 'Tenkan')).setData(mapData(ic.tenkan, candles));
        push(mkLine(chart, '#a78bfa', 'Kijun')).setData(mapData(ic.kijun, candles));
        push(mkLine(chart, '#22c55e', 'Senkou A')).setData(mapData(ic.senkouA, candles));
        push(mkLine(chart, '#ef4444', 'Senkou B')).setData(mapData(ic.senkouB, candles));
        push(mkLine(chart, '#94a3b8', 'Chikou', undefined, true)).setData(mapData(ic.chikou, candles));
        break;
      }
      case 'psar': {
        // Render PSAR as a thin discontinuous line; users see the dot trail.
        const arr = calcPSAR(candles, p.step || 0.02, p.max || 0.2);
        const s = push(mkLine(chart, ind.color, 'PSAR'));
        s.applyOptions({ lineStyle: 3, lineWidth: 2 } as any);
        s.setData(mapData(arr, candles));
        break;
      }
      case 'pivots': {
        const pv = calcPivots(candles);
        if (!pv) break;
        const cols: Record<string, string> = { P: '#94a3b8', R1: '#22c55e', R2: '#16a34a', R3: '#15803d', S1: '#ef4444', S2: '#dc2626', S3: '#b91c1c' };
        for (const [k, v] of Object.entries(pv)) {
          const s = push(mkLine(chart, cols[k] || ind.color, k));
          s.setData(candles.map(c => ({ time: c.time as any, value: v })));
        }
        break;
      }

      // ── Separate-pane oscillators ──
      case 'rsi': {
        const s = push(mkLine(chart, ind.color, `RSI ${p.period}`, pane));
        s.setData(mapData(calcRSI(closes, p.period || 14), candles));
        break;
      }
      case 'stochrsi': {
        const sr = calcStochRSI(closes, p.rsi || 14, p.stoch || 14, p.k || 3, p.d || 3);
        push(mkLine(chart, ind.color, '%K', pane)).setData(mapData(sr.k, candles));
        push(mkLine(chart, '#fb7185', '%D', pane)).setData(mapData(sr.d, candles));
        break;
      }
      case 'macd': {
        const m = calcMACD(closes);
        push(mkLine(chart, '#22c55e', 'MACD', pane)).setData(mapData(m.map(x => x.macd), candles));
        push(mkLine(chart, '#ef4444', 'Signal', pane)).setData(mapData(m.map(x => x.signal), candles));
        break;
      }
      case 'stoch': {
        const st = calcStochastic(candles, p.period || 14, p.k || 3, p.d || 3);
        push(mkLine(chart, ind.color, '%K', pane)).setData(mapData(st.k, candles));
        push(mkLine(chart, '#fb7185', '%D', pane)).setData(mapData(st.d, candles));
        break;
      }
      case 'cci': {
        push(mkLine(chart, ind.color, `CCI ${p.period}`, pane)).setData(mapData(calcCCI(candles, p.period || 20), candles));
        break;
      }
      case 'momentum': {
        push(mkLine(chart, ind.color, `MOM ${p.period}`, pane)).setData(mapData(calcMomentum(closes, p.period || 10), candles));
        break;
      }
      case 'roc': {
        push(mkLine(chart, ind.color, `ROC ${p.period}`, pane)).setData(mapData(calcROC(closes, p.period || 12), candles));
        break;
      }
      case 'willr': {
        push(mkLine(chart, ind.color, `%R ${p.period}`, pane)).setData(mapData(calcWilliamsR(candles, p.period || 14), candles));
        break;
      }
      case 'obv': {
        push(mkLine(chart, ind.color, 'OBV', pane)).setData(mapData(calcOBV(candles), candles));
        break;
      }
      case 'ad': {
        push(mkLine(chart, ind.color, 'A/D', pane)).setData(mapData(calcAD(candles), candles));
        break;
      }
      case 'mfi': {
        push(mkLine(chart, ind.color, `MFI ${p.period}`, pane)).setData(mapData(calcMFI(candles, p.period || 14), candles));
        break;
      }
      case 'cmf': {
        push(mkLine(chart, ind.color, `CMF ${p.period}`, pane)).setData(mapData(calcCMF(candles, p.period || 20), candles));
        break;
      }
      case 'atr': {
        push(mkLine(chart, ind.color, `ATR ${p.period}`, pane)).setData(mapData(calcATR(candles, p.period || 14), candles));
        break;
      }
      case 'stddev': {
        push(mkLine(chart, ind.color, `σ ${p.period}`, pane)).setData(mapData(calcStdDev(closes, p.period || 20), candles));
        break;
      }
      case 'adx': {
        const d = calcDMI(candles, p.period || 14);
        push(mkLine(chart, ind.color, `ADX ${p.period}`, pane)).setData(mapData(d.adx, candles));
        push(mkLine(chart, '#22c55e', '+DI', pane)).setData(mapData(d.plusDI, candles));
        push(mkLine(chart, '#ef4444', '-DI', pane)).setData(mapData(d.minusDI, candles));
        break;
      }
      case 'aroon': {
        const a = calcAroon(candles, p.period || 14);
        push(mkLine(chart, '#22d3ee', 'Aroon Up', pane)).setData(mapData(a.up, candles));
        push(mkLine(chart, '#f43f5e', 'Aroon Down', pane)).setData(mapData(a.down, candles));
        break;
      }
      case 'elderray': {
        const e = calcElderRay(candles, p.period || 13);
        push(mkLine(chart, '#22c55e', 'Bull', pane)).setData(mapData(e.bull, candles));
        push(mkLine(chart, '#ef4444', 'Bear', pane)).setData(mapData(e.bear, candles));
        break;
      }

      // ── v2: Additional MAs (price overlay) ──
      case 'dema': push(mkLine(chart, ind.color, `DEMA ${p.period}`)).setData(mapData(calcDEMA(closes, p.period || 20), candles)); break;
      case 'tema': push(mkLine(chart, ind.color, `TEMA ${p.period}`)).setData(mapData(calcTEMA(closes, p.period || 20), candles)); break;
      case 'alma': push(mkLine(chart, ind.color, `ALMA ${p.period}`)).setData(mapData(calcALMA(closes, p.period || 21, p.offset ?? 0.85, p.sigma || 6), candles)); break;
      case 'kama': push(mkLine(chart, ind.color, `KAMA ${p.period}`)).setData(mapData(calcKAMA(closes, p.period || 10, p.fast || 2, p.slow || 30), candles)); break;
      case 'zlema': push(mkLine(chart, ind.color, `ZLEMA ${p.period}`)).setData(mapData(calcZLEMA(closes, p.period || 20), candles)); break;
      case 't3': push(mkLine(chart, ind.color, `T3 ${p.period}`)).setData(mapData(calcT3(closes, p.period || 5, p.factor ?? 0.7), candles)); break;
      case 'smma': push(mkLine(chart, ind.color, `SMMA ${p.period}`)).setData(mapData(calcSMMA(closes, p.period || 14), candles)); break;
      case 'lsma': push(mkLine(chart, ind.color, `LSMA ${p.period}`)).setData(mapData(calcLSMA(closes, p.period || 25, p.offset || 0), candles)); break;
      case 'mcginley': push(mkLine(chart, ind.color, `McG ${p.period}`)).setData(mapData(calcMcGinley(closes, p.period || 14), candles)); break;
      case 'gmma': {
        const g = calcGMMA(closes);
        const sCols = ['#22c55e', '#16a34a', '#15803d', '#166534', '#14532d', '#052e16'];
        const lCols = ['#ef4444', '#dc2626', '#b91c1c', '#991b1b', '#7f1d1d', '#450a0a'];
        g.short.forEach((arr, k) => push(mkLine(chart, sCols[k], `S${k + 1}`)).setData(mapData(arr, candles)));
        g.long.forEach((arr, k) => push(mkLine(chart, lCols[k], `L${k + 1}`)).setData(mapData(arr, candles)));
        break;
      }
      case 'halftrend': {
        const s = push(mkLine(chart, ind.color, 'HalfTrend'));
        s.applyOptions({ lineWidth: 2 } as any);
        s.setData(mapData(calcHalfTrend(candles, p.amp || 2), candles));
        break;
      }
      case 'ssl': {
        const ssl = calcSSL(candles, p.period || 10);
        push(mkLine(chart, '#22c55e', 'SSL Up')).setData(mapData(ssl.up, candles));
        push(mkLine(chart, '#ef4444', 'SSL Dn')).setData(mapData(ssl.down, candles));
        break;
      }

      // ── v2: Bands / Volatility overlays ──
      case 'chandelier': {
        const ce = calcChandelier(candles, p.period || 22, p.mult || 3);
        push(mkLine(chart, '#22c55e', 'CE Long')).setData(mapData(ce.long, candles));
        push(mkLine(chart, '#ef4444', 'CE Short')).setData(mapData(ce.short, candles));
        break;
      }
      case 'starc': {
        const st = calcSTARC(candles, p.period || 15, p.mult || 2);
        push(mkLine(chart, ind.color, 'STARC U')).setData(mapData(st.map(x => x.upper), candles));
        push(mkLine(chart, `${ind.color}80`, 'STARC M', undefined, true)).setData(mapData(st.map(x => x.middle), candles));
        push(mkLine(chart, ind.color, 'STARC L')).setData(mapData(st.map(x => x.lower), candles));
        break;
      }

      // ── v2: Pivots ──
      case 'camarilla': {
        const cp = calcCamarilla(candles);
        if (!cp) break;
        const cols: Record<string, string> = { P: '#94a3b8', R1: '#86efac', R2: '#4ade80', R3: '#22c55e', R4: '#16a34a', S1: '#fca5a5', S2: '#f87171', S3: '#ef4444', S4: '#dc2626' };
        for (const [k, v] of Object.entries(cp)) {
          push(mkLine(chart, cols[k] || ind.color, k)).setData(candles.map(c => ({ time: c.time as any, value: v as number })));
        }
        break;
      }
      case 'woodie': {
        const wp = calcWoodie(candles);
        if (!wp) break;
        const cols: Record<string, string> = { P: '#94a3b8', R1: '#22c55e', R2: '#16a34a', S1: '#ef4444', S2: '#dc2626' };
        for (const [k, v] of Object.entries(wp)) {
          push(mkLine(chart, cols[k] || ind.color, k)).setData(candles.map(c => ({ time: c.time as any, value: v as number })));
        }
        break;
      }

      // ── v2: Oscillators (separate pane) ──
      case 'bb_pctb': push(mkLine(chart, ind.color, '%B', pane)).setData(mapData(calcBBPercentB(closes, p.period || 20, p.mult || 2), candles)); break;
      case 'bb_width': push(mkLine(chart, ind.color, 'BBW', pane)).setData(mapData(calcBBWidth(closes, p.period || 20, p.mult || 2), candles)); break;
      case 'hv': push(mkLine(chart, ind.color, `HV ${p.period}`, pane)).setData(mapData(calcHistoricalVolatility(closes, p.period || 20), candles)); break;
      case 'choppiness': push(mkLine(chart, ind.color, `CHOP ${p.period}`, pane)).setData(mapData(calcChoppiness(candles, p.period || 14), candles)); break;
      case 'ulcer': push(mkLine(chart, ind.color, `UI ${p.period}`, pane)).setData(mapData(calcUlcer(closes, p.period || 14), candles)); break;
      case 'rvi': push(mkLine(chart, ind.color, `RVI ${p.period}`, pane)).setData(mapData(calcRVI(candles, p.period || 10), candles)); break;
      case 'tsi': {
        const t = calcTSI(closes, p.long || 25, p.short || 13);
        push(mkLine(chart, ind.color, 'TSI', pane)).setData(mapData(t, candles));
        break;
      }
      case 'fisher': push(mkLine(chart, ind.color, `Fisher ${p.period}`, pane)).setData(mapData(calcFisher(candles, p.period || 9), candles)); break;
      case 'ao': push(mkLine(chart, ind.color, 'AO', pane)).setData(mapData(calcAO(candles), candles)); break;
      case 'ac': push(mkLine(chart, ind.color, 'AC', pane)).setData(mapData(calcAC(candles), candles)); break;
      case 'coppock': push(mkLine(chart, ind.color, 'Coppock', pane)).setData(mapData(calcCoppock(closes, p.roc1 || 14, p.roc2 || 11, p.wma || 10), candles)); break;
      case 'dpo': push(mkLine(chart, ind.color, `DPO ${p.period}`, pane)).setData(mapData(calcDPO(closes, p.period || 20), candles)); break;
      case 'trix': push(mkLine(chart, ind.color, `TRIX ${p.period}`, pane)).setData(mapData(calcTRIX(closes, p.period || 15), candles)); break;
      case 'ppo': {
        const pp = calcPPO(closes, p.fast || 12, p.slow || 26, p.signal || 9);
        push(mkLine(chart, ind.color, 'PPO', pane)).setData(mapData(pp.ppo, candles));
        push(mkLine(chart, '#fb7185', 'Signal', pane)).setData(mapData(pp.signal, candles));
        break;
      }
      case 'ultosc': push(mkLine(chart, ind.color, 'UO', pane)).setData(mapData(calcUltimateOscillator(candles, p.p1 || 7, p.p2 || 14, p.p3 || 28), candles)); break;
      case 'cmo': push(mkLine(chart, ind.color, `CMO ${p.period}`, pane)).setData(mapData(calcCMO(closes, p.period || 14), candles)); break;
      case 'force': push(mkLine(chart, ind.color, `Force ${p.period}`, pane)).setData(mapData(calcForceIndex(candles, p.period || 13), candles)); break;
      case 'emv': push(mkLine(chart, ind.color, `EMV ${p.period}`, pane)).setData(mapData(calcEMV(candles, p.period || 14), candles)); break;
      case 'klinger': {
        const kv = calcKlinger(candles, p.fast || 34, p.slow || 55, p.signal || 13);
        push(mkLine(chart, ind.color, 'KVO', pane)).setData(mapData(kv.kvo, candles));
        push(mkLine(chart, '#fb7185', 'Signal', pane)).setData(mapData(kv.signal, candles));
        break;
      }
      case 'pvt': push(mkLine(chart, ind.color, 'PVT', pane)).setData(mapData(calcPVT(candles), candles)); break;
      case 'vosc': push(mkLine(chart, ind.color, 'VolOsc', pane)).setData(mapData(calcVolumeOsc(candles, p.fast || 5, p.slow || 10), candles)); break;
      case 'zscore': push(mkLine(chart, ind.color, `Z ${p.period}`, pane)).setData(mapData(calcZScore(closes, p.period || 20), candles)); break;

      // ── v3: Price transforms (overlay) ──
      case 'median': push(mkLine(chart, ind.color, 'Median')).setData(mapData(calcMedianPrice(candles), candles)); break;
      case 'typical': push(mkLine(chart, ind.color, 'Typical')).setData(mapData(calcTypicalPrice(candles), candles)); break;
      case 'wclose': push(mkLine(chart, ind.color, 'WClose')).setData(mapData(calcWeightedClose(candles), candles)); break;

      // ── v3: Trend ──
      case 'alligator': {
        const a = calcAlligator(candles);
        push(mkLine(chart, '#3b82f6', 'Jaw')).setData(mapData(a.jaw, candles));
        push(mkLine(chart, '#ef4444', 'Teeth')).setData(mapData(a.teeth, candles));
        push(mkLine(chart, '#22c55e', 'Lips')).setData(mapData(a.lips, candles));
        break;
      }
      case 'rainbow': {
        const r = calcRainbow(closes);
        const cols = ['#ef4444', '#f97316', '#f59e0b', '#eab308', '#84cc16', '#22c55e', '#14b8a6', '#06b6d4', '#3b82f6', '#a855f7'];
        r.forEach((arr, k) => push(mkLine(chart, cols[k], `R${k + 1}`)).setData(mapData(arr, candles)));
        break;
      }

      // ── v3: Volatility (separate pane) ──
      case 'mass': push(mkLine(chart, ind.color, `MI ${p.period}`, pane)).setData(mapData(calcMassIndex(candles, p.period || 25), candles)); break;
      case 'natr': push(mkLine(chart, ind.color, `NATR ${p.period}`, pane)).setData(mapData(calcNATR(candles, p.period || 14), candles)); break;
      case 'tr': push(mkLine(chart, ind.color, 'TR', pane)).setData(mapData(calcTrueRange(candles), candles)); break;

      // ── v3: Momentum ──
      case 'vortex': {
        const v = calcVortex(candles, p.period || 14);
        push(mkLine(chart, '#22c55e', '+VI', pane)).setData(mapData(v.plus, candles));
        push(mkLine(chart, '#ef4444', '-VI', pane)).setData(mapData(v.minus, candles));
        break;
      }
      case 'kst': {
        const k = calcKST(closes);
        push(mkLine(chart, ind.color, 'KST', pane)).setData(mapData(k.kst, candles));
        push(mkLine(chart, '#fb7185', 'Signal', pane)).setData(mapData(k.signal, candles));
        break;
      }
      case 'stc': push(mkLine(chart, ind.color, 'STC', pane)).setData(mapData(calcSTC(closes, p.fast || 23, p.slow || 50, p.cycle || 10), candles)); break;
      case 'tii': push(mkLine(chart, ind.color, `TII ${p.period}`, pane)).setData(mapData(calcTII(closes, p.period || 30), candles)); break;
      case 'bop': push(mkLine(chart, ind.color, 'BOP', pane)).setData(mapData(calcBOP(candles), candles)); break;
      case 'crsi': push(mkLine(chart, ind.color, 'CRSI', pane)).setData(mapData(calcConnorsRSI(closes), candles)); break;
      case 'smi': push(mkLine(chart, ind.color, 'SMI', pane)).setData(mapData(calcSMI(candles, p.period || 10, p.smooth1 || 3, p.smooth2 || 3), candles)); break;
      case 'disparity': push(mkLine(chart, ind.color, `DI ${p.period}`, pane)).setData(mapData(calcDisparity(closes, p.period || 14), candles)); break;
      case 'kdj': {
        const k = calcKDJ(candles, p.period || 9, p.k || 3, p.d || 3);
        push(mkLine(chart, '#f97316', '%K', pane)).setData(mapData(k.k, candles));
        push(mkLine(chart, '#fb7185', '%D', pane)).setData(mapData(k.d, candles));
        push(mkLine(chart, '#22d3ee', '%J', pane)).setData(mapData(k.j, candles));
        break;
      }

      // ── v3: Volume ──
      case 'nvi': push(mkLine(chart, ind.color, 'NVI', pane)).setData(mapData(calcNVI(candles), candles)); break;
      case 'pvi': push(mkLine(chart, ind.color, 'PVI', pane)).setData(mapData(calcPVI(candles), candles)); break;
      case 'twiggs': push(mkLine(chart, ind.color, `TMF ${p.period}`, pane)).setData(mapData(calcTwiggsMF(candles, p.period || 21), candles)); break;
      case 'vroc': push(mkLine(chart, ind.color, `VROC ${p.period}`, pane)).setData(mapData(calcVROC(candles, p.period || 14), candles)); break;

      // ── v3: Pivots ──
      case 'fibpivot': {
        const fp = calcFibPivots(candles);
        if (!fp) break;
        const cols: Record<string, string> = { P: '#94a3b8', R1: '#86efac', R2: '#4ade80', R3: '#22c55e', S1: '#fca5a5', S2: '#f87171', S3: '#ef4444' };
        for (const [k, v] of Object.entries(fp)) {
          push(mkLine(chart, cols[k] || ind.color, k)).setData(candles.map(c => ({ time: c.time as any, value: v as number })));
        }
        break;
      }
      case 'demarkpivot': {
        const dp = calcDeMarkPivots(candles);
        if (!dp) break;
        const cols: Record<string, string> = { P: '#94a3b8', R1: '#22c55e', S1: '#ef4444' };
        for (const [k, v] of Object.entries(dp)) {
          push(mkLine(chart, cols[k] || ind.color, k)).setData(candles.map(c => ({ time: c.time as any, value: v as number })));
        }
        break;
      }


      default: {
        // Generic registries: expansion packs of additional indicators.
        const packEntry = PACK_100[ind.type] || PACK_200[ind.type] || PACK_300[ind.type] || PACK_400[ind.type] || PACK_500[ind.type];
        if (packEntry) {
          const lines = packEntry.render(candles, p, ind.color);
          for (const ln of lines) {
            const paneId = ln.pane === 'osc' ? `osc-${ind.type}` : undefined;
            const s = push(mkLine(chart, ln.color, ln.title, paneId, ln.dash));
            s.setData(mapData(ln.values, candles));
          }
        }
        break;
      }
    }
  } catch (err) {
    console.warn('[ChartIndicator] values failed', ind.type, err);
  }
  return chart.plots;
}

/** What stands on a chart for one indicator. */
interface DrawnIndicator { key: string; lines: { series: ISeriesApi<'Line'>; last: IndicatorPlot['data'] }[] }
export type IndicatorSeriesMap = Map<string, DrawnIndicator>;

/**
 * The loaded candles with what the live price did to them since: the open candle ends at the price of now,
 * and candles that began after loading are there too. The line has to end where the last candle ends.
 */
export function withLiveCandles(bars: OHLCV[], shown: readonly { time: unknown; open: number; high: number; low: number; close: number }[]): OHLCV[] {
  const last = bars[bars.length - 1];
  if (!last) return bars;
  let from = shown.length;
  while (from > 0 && Number(shown[from - 1].time) >= Number(last.time)) from--;
  const live = shown.slice(from);
  if (!live.length || (live.length === 1 && live[0].close === last.close)) return bars;
  return [...bars.slice(0, -1), ...live.map((b, i) => ({ time: Number(b.time), open: b.open, high: b.high, low: b.low, close: b.close, volume: i === 0 ? last.volume : 0 }))];
}

/** Levels traders read an oscillator by. */
const GUIDES: Record<string, number[]> = { rsi: [70, 30], stochrsi: [80, 20], stoch: [80, 20], kdj: [80, 20], mfi: [80, 20], cci: [100, -100], willr: [-20, -80], macd: [0], cmf: [0], momentum: [0], roc: [0] };
/** Part of the chart height for each oscillator; the candles stay the largest part on a phone. */
const PANE_SHARE = 0.26;

/** The pane of this oscillator type, a new one below the others when it has none yet. */
function paneFor(chart: IChartApi, drawn: IndicatorSeriesMap, type: string): number {
  for (const [, d] of drawn) if (d.key.startsWith(`${type}|`) && d.lines[0]) return d.lines[0].series.getPane().paneIndex();
  return chart.panes().length;
}

function draw(chart: IChartApi, drawn: IndicatorSeriesMap, ind: IndicatorConfig, key: string, plots: IndicatorPlot[]): DrawnIndicator {
  const type = ind.type, own = plots.some(p => p.pane), pane = own ? paneFor(chart, drawn, type) : 0, fresh = own && pane === chart.panes().length;
  const lines = plots.map((plot, i) => {
    const series = chart.addSeries(LineSeries, {
      color: plot.color, title: plot.title, lineWidth: plot.width as 1, lineStyle: plot.style,
      lastValueVisible: true, priceLineVisible: false, crosshairMarkerVisible: false,
    }, plot.pane ? pane : 0);
    series.setData(plot.data as never);
    if (fresh && i === 0) for (const price of GUIDES[type] ?? []) series.createPriceLine({ price, color: 'rgba(148,163,184,0.45)', lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: '' });
    return { series, last: plot.data };
  });
  if (fresh) {
    // The library's own divider is nearly white, also on the dark chart.
    chart.applyOptions({ layout: { panes: { separatorColor: 'rgba(148,163,184,0.28)', separatorHoverColor: 'rgba(148,163,184,0.18)' } } });
    chart.panes()[pane]?.setStretchFactor(PANE_SHARE);
    chart.panes()[0]?.setStretchFactor(1);
  }
  return { key, lines };
}

const sameStart = (a: IndicatorPlot['data'], b: IndicatorPlot['data']) => a.length > 1 && b.length >= a.length && a[0].time === b[0].time && a[a.length - 1].time === b[a.length - 1].time && a[a.length - 2].value === b[a.length - 2].value;

/**
 * Brings the chart in line with the chosen indicators and the candles of this moment. A changed length,
 * another timeframe and every new candle count; before, an indicator was worked out once and never again.
 * When only the end is new, only the end is sent to the chart, which is what a phone feels on every tick.
 */
export function syncIndicators(chart: IChartApi, indicators: IndicatorConfig[], candles: OHLCV[], drawn: IndicatorSeriesMap) {
  const active = new Set(indicators.map(i => i.id));
  const drop = (id: string) => {
    for (const { series } of drawn.get(id)?.lines ?? []) { try { chart.removeSeries(series); } catch { /* gone with the chart */ } }
    drawn.delete(id);
  };
  for (const id of [...drawn.keys()]) if (!active.has(id)) drop(id);

  for (const ind of indicators) {
    const key = `${ind.type}|${JSON.stringify(ind.params)}|${ind.color}`;
    const plots = indicatorPlots(ind, candles), old = drawn.get(ind.id);
    if (old && (old.key !== key || old.lines.length !== plots.length)) drop(ind.id);
    const now = drawn.get(ind.id);
    if (!now) { if (plots.length) drawn.set(ind.id, draw(chart, drawn, ind, key, plots)); continue; }
    plots.forEach((plot, i) => {
      const line = now.lines[i];
      if (sameStart(line.last, plot.data)) for (const point of plot.data.slice(line.last.length - 1)) line.series.update(point as never);
      else line.series.setData(plot.data as never);
      line.last = plot.data;
    });
  }
}
