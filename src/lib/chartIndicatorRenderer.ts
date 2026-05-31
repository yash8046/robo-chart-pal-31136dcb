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
} from './extendedIndicators';
import type { IndicatorConfig } from '@/hooks/useChartIndicators';
import { INDICATOR_INDEX } from './indicatorLibrary';

// Per-pane scaleMargins. We stack oscillators in their own bottom pane.
const OSC_MARGINS = { top: 0.72, bottom: 0.02 };
const VOL_MARGINS = { top: 0.82, bottom: 0 }; // matches existing volume series

const mkLine = (chart: IChartApi, color: string, title: string, paneId?: string, dash = false): ISeriesApi<'Line'> => {
  const s = chart.addSeries(LineSeries, {
    color, lineWidth: 1, title,
    lineStyle: dash ? 2 : 0,
    ...(paneId ? { priceScaleId: paneId } : {}),
    lastValueVisible: true, priceLineVisible: false,
  } as any);
  if (paneId && paneId.startsWith('osc-')) {
    try { s.priceScale().applyOptions({ scaleMargins: OSC_MARGINS }); } catch {}
  }
  return s;
};

const mapData = (vals: number[], candles: OHLCV[]) =>
  vals.map((v, i) => ({ time: candles[i].time as any, value: v })).filter(d => Number.isFinite(d.value));

// Render ONE indicator and return all series created (so we can remove them later).
export function renderOneIndicator(
  chart: IChartApi,
  ind: IndicatorConfig,
  candles: OHLCV[],
): ISeriesApi<any>[] {
  const def = INDICATOR_INDEX[ind.type];
  if (!def) return [];
  const closes = candles.map(c => c.close);
  const p = ind.params || {};
  const pane = `osc-${ind.type}`; // share pane across same-type indicators
  const series: ISeriesApi<any>[] = [];
  const push = (s: ISeriesApi<any>) => { series.push(s); return s; };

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
      default:
        // Unknown indicator type — silently ignore
        break;
    }
  } catch (err) {
    console.warn('[ChartIndicator] render failed', ind.type, err);
  }
  return series;
}

// Diff active list against existing series map. Adds new, removes stale.
export function syncIndicators(
  chart: IChartApi,
  indicators: IndicatorConfig[],
  candles: OHLCV[],
  seriesMap: Map<string, ISeriesApi<any>[]>,
) {
  const activeIds = new Set(indicators.map(i => i.id));

  // Remove stale
  for (const [id, arr] of seriesMap) {
    if (!activeIds.has(id)) {
      for (const s of arr) { try { chart.removeSeries(s); } catch {} }
      seriesMap.delete(id);
    }
  }

  // Add new
  for (const ind of indicators) {
    if (seriesMap.has(ind.id)) continue;
    const arr = renderOneIndicator(chart, ind, candles);
    if (arr.length) seriesMap.set(ind.id, arr);
  }
}
