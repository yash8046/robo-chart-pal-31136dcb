// Fully static mock data for the Interactive Product Tour.
// Never touches APIs, auth, or persisted state.

export const MOCK_STOCKS = [
  { symbol: 'RELIANCE', name: 'Reliance Industries', price: 2842.55, change: 1.82, sector: 'Energy' },
  { symbol: 'TCS', name: 'Tata Consultancy Svc', price: 3915.10, change: 0.94, sector: 'IT' },
  { symbol: 'HDFCBANK', name: 'HDFC Bank', price: 1612.30, change: -0.41, sector: 'Banking' },
  { symbol: 'INFY', name: 'Infosys Ltd', price: 1748.65, change: 2.13, sector: 'IT' },
  { symbol: 'TATAMOTORS', name: 'Tata Motors', price: 982.40, change: -1.22, sector: 'Auto' },
  { symbol: 'BHARTIARTL', name: 'Bharti Airtel', price: 1530.85, change: 0.68, sector: 'Telecom' },
];

export const MOCK_FEATURED = MOCK_STOCKS[0];

export const MOCK_INDICES = [
  { name: 'NIFTY 50', value: '24,512.65', change: '+0.78%', up: true },
  { name: 'SENSEX', value: '80,148.20', change: '+0.61%', up: true },
  { name: 'BANK NIFTY', value: '52,036.10', change: '-0.22%', up: false },
];

export const MOCK_AI_ANALYSIS = {
  symbol: 'RELIANCE',
  trend: 'Bullish' as const,
  confidence: 82,
  bias: 'BULLISH BIAS',
  riskScore: 'Moderate',
  riskValue: 42,
  supports: [2780, 2725, 2660],
  resistances: [2880, 2945, 3010],
  patterns: ['Bullish Engulfing on 1H', 'Higher highs on 4H'],
  indicators: [
    { name: 'RSI (14)', value: '58', tone: 'neutral' as const },
    { name: 'MACD', value: 'Positive crossover', tone: 'bullish' as const },
    { name: 'EMA 20 / 50', value: '20 > 50', tone: 'bullish' as const },
    { name: 'Volume', value: 'Above 30D avg', tone: 'bullish' as const },
  ],
  insights: [
    'Price is trading above the 20 EMA with expanding volume, suggesting continuation of the short-term uptrend.',
    'A bullish engulfing candle on the 1H timeframe was confirmed near the 2,780 support zone.',
    'Resistance at 2,880 is the next observable hurdle; a sustained break could open room toward 2,945.',
    'AI Insight only — not investment advice. Always do your own research.',
  ],
};

export const MOCK_CHART_POINTS = Array.from({ length: 40 }, (_, i) => {
  // smooth-ish bullish curve with noise — deterministic so screen stays identical.
  const base = 100 + i * 1.6;
  const noise = Math.sin(i / 2) * 6 + Math.cos(i / 1.3) * 3;
  return Math.round((base + noise) * 100) / 100;
});

export const MOCK_PORTFOLIO = {
  totalValue: 312540,
  invested: 250000,
  pnl: 62540,
  pnlPct: 25.02,
  winRate: 68,
  positions: [
    { symbol: 'RELIANCE', qty: 12, avg: 2680, ltp: 2842.55, pnl: 1950 },
    { symbol: 'INFY', qty: 20, avg: 1610, ltp: 1748.65, pnl: 2773 },
    { symbol: 'TATAMOTORS', qty: 30, avg: 1010, ltp: 982.40, pnl: -828 },
  ],
};

export const MOCK_GROWTH = Array.from({ length: 24 }, (_, i) => {
  const v = 250 + i * 2.5 + Math.sin(i / 2.5) * 6;
  return Math.round(v * 100) / 100; // in thousands
});

export const MOCK_PLANS = [
  {
    name: 'Free',
    price: '₹0',
    period: 'forever',
    perks: ['5 AI insights / day', 'Paper trading', 'Watchlists', 'Basic charts'],
    cta: 'Current Plan',
    highlight: false,
  },
  {
    name: 'Pro',
    price: '₹299',
    period: 'per month',
    perks: ['Unlimited AI insights', 'Advanced indicators', 'Risk analytics', 'Priority support'],
    cta: 'Upgrade to Pro',
    highlight: true,
  },
  {
    name: 'Elite',
    price: '₹799',
    period: 'per month',
    perks: ['Everything in Pro', 'Strategy backtesting', 'Custom alerts', 'Early features'],
    cta: 'Go Elite',
    highlight: false,
  },
];

export const MOCK_MOVERS = {
  gainers: [
    { symbol: 'ADANIENT', price: 3120.5, change: 6.42 },
    { symbol: 'BAJFINANCE', price: 7415.0, change: 4.81 },
    { symbol: 'INFY', price: 1748.65, change: 2.13 },
  ],
  losers: [
    { symbol: 'TATAMOTORS', price: 982.40, change: -1.22 },
    { symbol: 'HDFCBANK', price: 1612.30, change: -0.41 },
    { symbol: 'ITC', price: 462.10, change: -0.35 },
  ],
};
