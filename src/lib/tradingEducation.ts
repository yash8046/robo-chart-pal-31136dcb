/** Educational content for trading terms — micro-learning system */

export interface TermEducation {
  term: string;
  definition: string;
  whyItMatters: string;
  commonMistake: string;
  proTip: string;
}

export const TRADING_TERMS: Record<string, TermEducation> = {
  rsi: {
    term: 'RSI (Relative Strength Index)',
    definition: 'Measures overbought/oversold momentum on a scale of 0–100.',
    whyItMatters: 'Above 70 → Overbought (may reverse down). Below 30 → Oversold (may reverse up). Helps identify exhaustion points in a trend.',
    commonMistake: 'Blindly buying at RSI 30 or selling at 70 without confirming with trend direction. RSI can stay overbought/oversold for extended periods in strong trends.',
    proTip: 'Combine RSI with trend analysis — RSI divergence (price makes new high but RSI doesn\'t) is a stronger signal than RSI levels alone.',
  },
  macd: {
    term: 'MACD (Moving Average Convergence Divergence)',
    definition: 'Shows the relationship between two EMAs (12 & 26 period) to identify momentum shifts.',
    whyItMatters: 'MACD crossing above signal line → Bullish momentum building. Crossing below → Bearish momentum. Histogram shows the strength of the move.',
    commonMistake: 'Using MACD in isolation during sideways/choppy markets — it generates many false crossover signals when there\'s no clear trend.',
    proTip: 'Look for MACD divergence with price — when price makes a lower low but MACD makes a higher low, it often signals a potential trend reversal.',
  },
  ema: {
    term: 'EMA (Exponential Moving Average)',
    definition: 'A weighted moving average that gives more importance to recent prices, making it faster to react than SMA.',
    whyItMatters: 'EMA 20 → Short-term trend. EMA 50 → Medium-term trend. EMA 200 → Long-term trend. Price above EMA = bullish bias; below = bearish bias.',
    commonMistake: 'Trading every EMA crossover signal. Short-term crossovers in choppy markets create "whipsaw" — repeated false signals.',
    proTip: 'Use multiple EMAs together. When 20 EMA > 50 EMA > 200 EMA and price is above all three, the trend is strongly bullish ("stacked EMAs").',
  },
  sma: {
    term: 'SMA (Simple Moving Average)',
    definition: 'Average closing price over a set period. All prices are weighted equally.',
    whyItMatters: 'SMA smooths out noise and shows the underlying trend direction. The 200-day SMA is widely watched as a bull/bear market divider.',
    commonMistake: 'Using very short SMA periods (5-10) for trend analysis — they react to noise and create too many false signals.',
    proTip: 'The "Golden Cross" (50 SMA crossing above 200 SMA) and "Death Cross" (50 crossing below 200) are widely watched institutional signals.',
  },
  bollinger: {
    term: 'Bollinger Bands',
    definition: 'Three bands plotted at ±2 standard deviations from a 20-period moving average, showing volatility.',
    whyItMatters: 'Bands squeeze → Low volatility, big move coming. Price touching upper band → Extended. Price at lower band → Compressed. Width indicates market volatility.',
    commonMistake: 'Assuming price touching the upper band always means "sell" — in strong uptrends, price can "walk the band" staying near the upper boundary.',
    proTip: 'Watch for "Bollinger Squeeze" — when bands narrow significantly, expect a volatile breakout. Combine with volume to confirm the direction.',
  },
  stochastic: {
    term: 'Stochastic Oscillator',
    definition: 'Compares closing price to the high-low range over 14 periods. Outputs %K and %D lines (0-100).',
    whyItMatters: 'Above 80 → Overbought zone. Below 20 → Oversold zone. %K crossing %D gives timing signals for potential reversals.',
    commonMistake: 'Using stochastic alone in trending markets — it stays overbought/oversold for long periods during strong trends, giving premature reversal signals.',
    proTip: 'Stochastic works best in range-bound markets. In trending markets, use it only for pullback entries in the direction of the trend.',
  },
  vwap: {
    term: 'VWAP (Volume Weighted Average Price)',
    definition: 'The average price weighted by volume — shows the "fair value" level for the day.',
    whyItMatters: 'Price above VWAP → Buyers in control. Price below → Sellers in control. Institutional traders use VWAP as a benchmark for execution quality.',
    commonMistake: 'Using VWAP on timeframes longer than intraday — VWAP resets daily and loses meaning on higher timeframes.',
    proTip: 'VWAP acts as dynamic support/resistance. Look for price retesting VWAP after a move away — it often provides a high-probability entry point.',
  },
  support: {
    term: 'Support Level',
    definition: 'A price level where buying interest historically prevents the price from falling further.',
    whyItMatters: 'Support zones attract buyers, potentially halting declines. The more times a level is tested, the more significant it becomes — until it breaks.',
    commonMistake: 'Treating support as an exact price instead of a zone. Support is typically a range, not a single number.',
    proTip: 'When support breaks, it often becomes resistance (role reversal). Watch for a retest of broken support as new resistance for confirmation.',
  },
  resistance: {
    term: 'Resistance Level',
    definition: 'A price level where selling interest historically prevents the price from rising further.',
    whyItMatters: 'Resistance zones attract sellers, potentially capping rallies. A clean breakout above resistance with volume is a strong signal.',
    commonMistake: 'Selling exactly at resistance without waiting for confirmation — breakouts above resistance can lead to rapid price moves.',
    proTip: 'Volume is key at resistance. A breakout on high volume is more reliable. Low-volume breakouts often fail and reverse back below.',
  },
  volume: {
    term: 'Volume Trend',
    definition: 'The number of shares/contracts traded in a given period, showing participation and conviction.',
    whyItMatters: 'Rising volume confirms trends. Falling volume during a move warns of potential weakness. Volume precedes price — unusual volume often signals upcoming moves.',
    commonMistake: 'Ignoring volume and only watching price. A price move without volume support is like a boat without wind — unlikely to sustain.',
    proTip: 'Look for volume spikes at key levels — high volume at support/resistance indicates strong interest and increases the significance of the level.',
  },
  momentum: {
    term: 'Momentum',
    definition: 'The rate of change in price, measuring how fast and how far price is moving.',
    whyItMatters: 'Strong momentum suggests conviction in the current move. Fading momentum warns of potential exhaustion and reversal.',
    commonMistake: 'Chasing momentum after a large move — buying after a 10% rally because "it\'s going up" often leads to buying the top.',
    proTip: 'Momentum divergence (price making new highs but momentum indicator isn\'t) is one of the most reliable reversal warnings in technical analysis.',
  },
  vol: {
    term: 'Volatility',
    definition: 'A statistical measure of the dispersion of returns — how much and how quickly price fluctuates.',
    whyItMatters: 'High volatility = larger price swings = more risk and opportunity. Low volatility often precedes big moves (the "calm before the storm").',
    commonMistake: 'Confusing volatility with direction. High volatility doesn\'t mean the price will go up or down — it means moves in either direction will be larger.',
    proTip: 'Use ATR (Average True Range) to size your stop-losses proportionally to current volatility — tighter in calm markets, wider in volatile ones.',
  },
  atr: {
    term: 'ATR (Average True Range)',
    definition: 'Measures average price range per candle, accounting for gaps. It quantifies how much an asset typically moves.',
    whyItMatters: 'ATR helps set realistic stop-losses and take-profits based on actual market movement rather than arbitrary numbers.',
    commonMistake: 'Using fixed-point stop-losses (e.g., always ₹10) regardless of the stock\'s volatility. A ₹10 stop on a ₹100 stock is very different from a ₹10 stop on a ₹2000 stock.',
    proTip: 'A common approach: set stop-loss at 1.5–2× ATR from entry. This respects the asset\'s natural "breathing room" and reduces getting stopped out by normal noise.',
  },
  adx: {
    term: 'ADX (Average Directional Index)',
    definition: 'Measures the strength of a trend (not direction) on a scale of 0–100.',
    whyItMatters: 'ADX > 25 → strong trend (use trend-following strategies). ADX < 20 → weak/no trend (use mean-reversion strategies).',
    commonMistake: 'Thinking ADX tells you which direction to trade. ADX only measures trend strength — a rising ADX means the trend is getting stronger, whether bullish or bearish.',
    proTip: 'Combine ADX with +DI/-DI: ADX > 25 with +DI > -DI = strong uptrend. ADX > 25 with -DI > +DI = strong downtrend.',
  },
};

/** Get education content for a term, case-insensitive */
export function getTermEducation(term: string): TermEducation | undefined {
  const key = term.toLowerCase().replace(/[^a-z]/g, '');
  // Try direct match first
  if (TRADING_TERMS[key]) return TRADING_TERMS[key];
  // Try partial match
  for (const [k, v] of Object.entries(TRADING_TERMS)) {
    if (key.includes(k) || k.includes(key)) return v;
  }
  return undefined;
}

/** Learning progress tracking via localStorage */
const LEARNING_KEY = 'algoinsight_learning_progress';

export interface LearningProgress {
  [term: string]: {
    taps: number;
    firstTap: number;
    lastTap: number;
  };
}

export function getLearningProgress(): LearningProgress {
  try {
    return JSON.parse(localStorage.getItem(LEARNING_KEY) || '{}');
  } catch { return {}; }
}

export function recordTermTap(term: string): LearningProgress {
  const progress = getLearningProgress();
  const key = term.toLowerCase().replace(/[^a-z]/g, '');
  const now = Date.now();
  if (!progress[key]) {
    progress[key] = { taps: 0, firstTap: now, lastTap: now };
  }
  progress[key].taps += 1;
  progress[key].lastTap = now;
  localStorage.setItem(LEARNING_KEY, JSON.stringify(progress));
  return progress;
}

export function shouldShowHint(term: string): boolean {
  const progress = getLearningProgress();
  const key = term.toLowerCase().replace(/[^a-z]/g, '');
  const entry = progress[key];
  if (!entry) return true; // Never tapped → show hint
  return entry.taps < 3; // Stop showing after 3 uses
}

export function getOverallMastery(): { term: string; label: string; taps: number; mastered: boolean }[] {
  const progress = getLearningProgress();
  return Object.keys(TRADING_TERMS).map(key => {
    const entry = progress[key];
    return {
      term: key,
      label: TRADING_TERMS[key].term,
      taps: entry?.taps || 0,
      mastered: (entry?.taps || 0) >= 5,
    };
  });
}
