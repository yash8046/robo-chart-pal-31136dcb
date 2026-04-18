import { useState } from 'react';

// Map common Indian/US stock symbols to their website domains for Clearbit logo
const SYMBOL_DOMAIN_MAP: Record<string, string> = {
  RELIANCE: 'ril.com', TCS: 'tcs.com', INFY: 'infosys.com', HDFCBANK: 'hdfcbank.com',
  ICICIBANK: 'icicibank.com', WIPRO: 'wipro.com', SBIN: 'sbi.co.in', BHARTIARTL: 'airtel.in',
  ITC: 'itcportal.com', KOTAKBANK: 'kotak.com', LT: 'larsentoubro.com', AXISBANK: 'axisbank.com',
  BAJFINANCE: 'bajajfinserv.in', MARUTI: 'marutisuzuki.com', HCLTECH: 'hcltech.com',
  SUNPHARMA: 'sunpharma.com', TITAN: 'titan.co.in', TATASTEEL: 'tatasteel.com',
  ONGC: 'ongcindia.com', NTPC: 'ntpc.co.in', POWERGRID: 'powergrid.in',
  ULTRACEMCO: 'ultratechcement.com', TATAMOTORS: 'tatamotors.com', ADANIENT: 'adani.com',
  COALINDIA: 'coalindia.in', DRREDDY: 'drreddys.com', DIVISLAB: 'divislabs.com',
  BAJAJFINSV: 'bajajfinserv.in', TECHM: 'techmahindra.com', HINDALCO: 'hindalco.com',
  AAPL: 'apple.com', MSFT: 'microsoft.com', GOOGL: 'google.com', AMZN: 'amazon.com',
  TSLA: 'tesla.com', META: 'meta.com', NVDA: 'nvidia.com', NFLX: 'netflix.com',
  JPM: 'jpmorganchase.com', V: 'visa.com', MA: 'mastercard.com', DIS: 'disney.com',
  PYPL: 'paypal.com', INTC: 'intel.com', AMD: 'amd.com', CRM: 'salesforce.com',
  ORCL: 'oracle.com', CSCO: 'cisco.com', ADBE: 'adobe.com', IBM: 'ibm.com',
  UBER: 'uber.com', SPOT: 'spotify.com', SHOP: 'shopify.com', SQ: 'squareup.com',
  COIN: 'coinbase.com', SNOW: 'snowflake.com', PLTR: 'palantir.com',
  BA: 'boeing.com', KO: 'coca-cola.com', PEP: 'pepsico.com', WMT: 'walmart.com',
  NKE: 'nike.com', SBUX: 'starbucks.com', MCD: 'mcdonalds.com',
};

function getDomain(symbol: string): string | null {
  const clean = symbol.replace('.NS', '').replace('.BO', '');
  return SYMBOL_DOMAIN_MAP[clean] || null;
}

function getInitials(symbol: string, name?: string): string {
  if (name && name.length > 1) {
    const words = name.split(/\s+/);
    if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
    return name.slice(0, 2).toUpperCase();
  }
  return symbol.replace('.NS', '').replace('.BO', '').slice(0, 2).toUpperCase();
}

const COLORS = [
  'bg-blue-500/15 text-blue-400',
  'bg-purple-500/15 text-purple-400',
  'bg-emerald-500/15 text-emerald-400',
  'bg-amber-500/15 text-amber-400',
  'bg-rose-500/15 text-rose-400',
  'bg-cyan-500/15 text-cyan-400',
  'bg-indigo-500/15 text-indigo-400',
];

function getColor(symbol: string) {
  let hash = 0;
  for (let i = 0; i < symbol.length; i++) hash = symbol.charCodeAt(i) + ((hash << 5) - hash);
  return COLORS[Math.abs(hash) % COLORS.length];
}

interface Props {
  symbol: string;
  name?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export default function StockLogo({ symbol, name, size = 'md', className = '' }: Props) {
  const [errorStage, setErrorStage] = useState(0); // 0 = google, 1 = duckduckgo, 2 = initials
  const domain = getDomain(symbol);

  const sizeClasses = {
    sm: 'w-8 h-8 text-[9px]',
    md: 'w-10 h-10 text-[11px]',
    lg: 'w-12 h-12 text-[13px]',
  }[size];

  const imgSizes = { sm: 32, md: 40, lg: 48 }[size];

  if (domain && errorStage < 2) {
    // Stage 0: Google S2 favicons (fast, reliable). Stage 1: DuckDuckGo (better niche coverage). Stage 2: initials fallback.
    const src =
      errorStage === 0
        ? `https://www.google.com/s2/favicons?domain=${domain}&sz=128`
        : `https://icons.duckduckgo.com/ip3/${domain}.ico`;
    return (
      <div className={`${sizeClasses} rounded-xl overflow-hidden bg-white/95 flex items-center justify-center flex-shrink-0 ${className}`}>
        <img
          key={src}
          src={src}
          alt={symbol}
          width={imgSizes}
          height={imgSizes}
          loading="lazy"
          className="w-full h-full object-contain p-1"
          onError={() => setErrorStage(s => s + 1)}
        />
      </div>
    );
  }

  return (
    <div className={`${sizeClasses} rounded-xl flex items-center justify-center flex-shrink-0 font-bold font-mono ${getColor(symbol)} ${className}`}>
      {getInitials(symbol, name)}
    </div>
  );
}
