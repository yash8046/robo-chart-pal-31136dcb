const INDEX_DISPLAY_NAMES: Record<string, string> = {
  '^NSEI': 'NIFTY 50',
  NSEI: 'NIFTY 50',
  'NIFTY 50': 'NIFTY 50',
  NIFTY_50: 'NIFTY 50',
  '^BSESN': 'SENSEX',
  BSESN: 'SENSEX',
  SENSEX: 'SENSEX',
  '^NSEBANK': 'BANK NIFTY',
  NSEBANK: 'BANK NIFTY',
  BANKNIFTY: 'BANK NIFTY',
  'BANK NIFTY': 'BANK NIFTY',
  'GC=F': 'GOLD XAU USD',
  'GOLD': 'GOLD XAU USD',
  'SI=F': 'SILVER /g',
  'PA=F': 'PALLADIUM /g',
  'PL=F': 'PLATINUM /g',
};

export function displayStockSymbol(symbol?: string, fallback?: string) {
  if (!symbol) return fallback || '';
  const cleaned = symbol.replace(/\.NS$|\.BO$/i, '').toUpperCase();
  return INDEX_DISPLAY_NAMES[symbol] || INDEX_DISPLAY_NAMES[cleaned] || fallback || symbol;
}

/** Name with its exchange ending for chart headers: "TCS" -> "TCS.NS"; names that already have one, indices and US tickers stay as they are. */
export function chartStockLabel(symbol: string, region: string) {
  const name = displayStockSymbol(symbol);
  return name !== symbol || region === 'US' || /\.(NS|BO)$/i.test(symbol) ? name : `${symbol}.NS`;
}
