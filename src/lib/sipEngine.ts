/**
 * SIP Smart Logic Engine
 * Evaluates market conditions for smart/dip SIP execution
 */

import { calcRSI, calcSMA, calcEMA } from '@/lib/technicalIndicators';

export type SipType = 'fixed' | 'smart' | 'dip';
export type RiskLevel = 'low' | 'medium' | 'high';

export interface SipSignal {
  action: 'buy' | 'skip';
  reason: string;
  confidence: number; // 0-100
  price: number;
}

interface MarketData {
  closes: number[];
  currentPrice: number;
}

/** RSI thresholds by risk level */
const RSI_BUY_THRESHOLD: Record<RiskLevel, number> = {
  low: 35,
  medium: 45,
  high: 55,
};

const RSI_OVERBOUGHT: Record<RiskLevel, number> = {
  low: 65,
  medium: 70,
  high: 80,
};

/** Dip detection: % drop from recent high */
const DIP_THRESHOLD: Record<RiskLevel, number> = {
  low: 3,
  medium: 5,
  high: 8,
};

/**
 * Evaluate whether to execute a SIP buy for the given conditions
 */
export function evaluateSipSignal(
  data: MarketData,
  sipType: SipType,
  riskLevel: RiskLevel
): SipSignal {
  const { closes, currentPrice } = data;

  if (sipType === 'fixed') {
    return { action: 'buy', reason: 'Scheduled fixed SIP execution', confidence: 100, price: currentPrice };
  }

  if (closes.length < 30) {
    return { action: 'buy', reason: 'Insufficient data — defaulting to buy', confidence: 50, price: currentPrice };
  }

  const rsi = calcRSI(closes, 14);
  const sma20 = calcSMA(closes, 20);
  const ema50 = calcEMA(closes, 50);
  const latestRSI = rsi[rsi.length - 1];
  const latestSMA20 = sma20[sma20.length - 1];
  const latestEMA50 = ema50.length > 50 ? ema50[ema50.length - 1] : NaN;

  if (sipType === 'dip') {
    const recentHigh = Math.max(...closes.slice(-20));
    const dropPct = ((recentHigh - currentPrice) / recentHigh) * 100;
    const threshold = DIP_THRESHOLD[riskLevel];

    if (dropPct >= threshold) {
      return {
        action: 'buy',
        reason: `Price dropped ${dropPct.toFixed(1)}% from recent high (threshold: ${threshold}%)`,
        confidence: Math.min(90, 60 + dropPct * 3),
        price: currentPrice,
      };
    }
    return {
      action: 'skip',
      reason: `No significant dip detected (${dropPct.toFixed(1)}% vs ${threshold}% threshold)`,
      confidence: 40,
      price: currentPrice,
    };
  }

  // Smart SIP: multi-indicator evaluation
  let score = 50;
  const reasons: string[] = [];

  // RSI check
  if (!isNaN(latestRSI)) {
    if (latestRSI < RSI_BUY_THRESHOLD[riskLevel]) {
      score += 20;
      reasons.push(`RSI oversold (${latestRSI.toFixed(0)})`);
    } else if (latestRSI > RSI_OVERBOUGHT[riskLevel]) {
      score -= 25;
      reasons.push(`RSI overbought (${latestRSI.toFixed(0)})`);
    }
  }

  // Price vs SMA20 trend
  if (!isNaN(latestSMA20)) {
    if (currentPrice < latestSMA20 * 0.98) {
      score += 15;
      reasons.push('Price below SMA20 (value zone)');
    } else if (currentPrice > latestSMA20 * 1.05) {
      score -= 10;
      reasons.push('Price extended above SMA20');
    }
  }

  // EMA50 trend confirmation
  if (!isNaN(latestEMA50)) {
    if (currentPrice > latestEMA50) {
      score += 10;
      reasons.push('Above EMA50 (uptrend)');
    } else {
      score += 5; // Still buy in downtrend for DCA benefit
      reasons.push('Below EMA50 (accumulation zone)');
    }
  }

  const action = score >= 45 ? 'buy' : 'skip';
  return {
    action,
    reason: reasons.join(' • ') || (action === 'buy' ? 'Favorable conditions' : 'Unfavorable conditions'),
    confidence: Math.max(10, Math.min(95, score)),
    price: currentPrice,
  };
}

/**
 * SIP Return Calculator — simulate monthly investments
 */
export interface SipSimulationResult {
  totalInvested: number;
  finalValue: number;
  totalQty: number;
  avgBuyPrice: number;
  profitPct: number;
  cagr: number;
  monthlyData: { month: number; invested: number; value: number }[];
}

export function simulateSipReturns(
  monthlyAmount: number,
  months: number,
  priceHistory: number[], // monthly closes
  sipType: SipType = 'fixed',
  riskLevel: RiskLevel = 'medium'
): SipSimulationResult {
  const monthlyData: { month: number; invested: number; value: number }[] = [];
  let totalInvested = 0;
  let totalQty = 0;
  const step = Math.max(1, Math.floor(priceHistory.length / months));

  for (let i = 0; i < months && i * step < priceHistory.length; i++) {
    const idx = i * step;
    const price = priceHistory[idx];
    if (!price || price <= 0) continue;

    let buy = true;
    if (sipType !== 'fixed' && idx >= 20) {
      const slice = priceHistory.slice(Math.max(0, idx - 30), idx + 1);
      const signal = evaluateSipSignal({ closes: slice, currentPrice: price }, sipType, riskLevel);
      buy = signal.action === 'buy';
    }

    if (buy) {
      const qty = monthlyAmount / price;
      totalQty += qty;
      totalInvested += monthlyAmount;
    }

    const currentValue = totalQty * price;
    monthlyData.push({ month: i + 1, invested: totalInvested, value: currentValue });
  }

  const lastPrice = priceHistory[priceHistory.length - 1] || 0;
  const finalValue = totalQty * lastPrice;
  const avgBuyPrice = totalQty > 0 ? totalInvested / totalQty : 0;
  const profitPct = totalInvested > 0 ? ((finalValue - totalInvested) / totalInvested) * 100 : 0;
  const years = months / 12;
  const cagr = years > 0 && totalInvested > 0
    ? (Math.pow(finalValue / totalInvested, 1 / years) - 1) * 100
    : 0;

  return { totalInvested, finalValue, totalQty, avgBuyPrice, profitPct, cagr, monthlyData };
}
