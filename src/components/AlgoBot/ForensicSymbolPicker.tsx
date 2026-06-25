import { useEffect, useMemo, useRef, useState } from 'react';
import { X, ShieldAlert, Search, Coins, Info } from 'lucide-react';

import { US_STOCK_UNIVERSE } from '@/data/usStockUniverse';
import { CRYPTO_PAIRS } from '@/stores/cryptoStore';
import { supabase } from '@/integrations/supabase/client';


export type ForensicMarket = 'IN' | 'US' | 'CRYPTO';

export interface ForensicPick {
  market: ForensicMarket;
  symbol: string;
  /** Yahoo/Binance-formatted symbol used inside the prompt */
  resolvedSymbol: string;
  /** Human label e.g. "RELIANCE (NSE)" */
  label: string;
}

const TABS: { id: ForensicMarket; label: string; example: string }[] = [
  { id: 'IN', label: 'India', example: 'RELIANCE, TCS, INFY…' },
  { id: 'US', label: 'US', example: 'AAPL, MSFT, NVDA…' },
  { id: 'CRYPTO', label: 'Crypto', example: 'BTC, ETH, SOL…' },
];

// ── Comprehensive NIFTY 200-style Indian universe (NSE) ────────────────
const IN_LIST: { symbol: string; name: string }[] = [
  // Banks & Financials
  { symbol: 'HDFCBANK', name: 'HDFC Bank' }, { symbol: 'ICICIBANK', name: 'ICICI Bank' },
  { symbol: 'SBIN', name: 'State Bank of India' }, { symbol: 'AXISBANK', name: 'Axis Bank' },
  { symbol: 'KOTAKBANK', name: 'Kotak Mahindra Bank' }, { symbol: 'INDUSINDBK', name: 'IndusInd Bank' },
  { symbol: 'BANKBARODA', name: 'Bank of Baroda' }, { symbol: 'PNB', name: 'Punjab National Bank' },
  { symbol: 'CANBK', name: 'Canara Bank' }, { symbol: 'IDFCFIRSTB', name: 'IDFC First Bank' },
  { symbol: 'FEDERALBNK', name: 'Federal Bank' }, { symbol: 'AUBANK', name: 'AU Small Finance Bank' },
  { symbol: 'BAJFINANCE', name: 'Bajaj Finance' }, { symbol: 'BAJAJFINSV', name: 'Bajaj Finserv' },
  { symbol: 'HDFCLIFE', name: 'HDFC Life Insurance' }, { symbol: 'SBILIFE', name: 'SBI Life Insurance' },
  { symbol: 'ICICIPRULI', name: 'ICICI Prudential Life' }, { symbol: 'ICICIGI', name: 'ICICI Lombard' },
  { symbol: 'LICI', name: 'Life Insurance Corp' }, { symbol: 'CHOLAFIN', name: 'Cholamandalam Fin' },
  { symbol: 'SHRIRAMFIN', name: 'Shriram Finance' }, { symbol: 'MUTHOOTFIN', name: 'Muthoot Finance' },
  { symbol: 'PFC', name: 'Power Finance Corp' }, { symbol: 'RECLTD', name: 'REC Ltd' },
  { symbol: 'HDFCAMC', name: 'HDFC AMC' },
  // IT
  { symbol: 'TCS', name: 'Tata Consultancy Services' }, { symbol: 'INFY', name: 'Infosys' },
  { symbol: 'WIPRO', name: 'Wipro' }, { symbol: 'HCLTECH', name: 'HCL Technologies' },
  { symbol: 'TECHM', name: 'Tech Mahindra' }, { symbol: 'LTIM', name: 'LTIMindtree' },
  { symbol: 'PERSISTENT', name: 'Persistent Systems' }, { symbol: 'MPHASIS', name: 'Mphasis' },
  { symbol: 'COFORGE', name: 'Coforge' }, { symbol: 'OFSS', name: 'Oracle Financial Services' },
  // Energy & Oil
  { symbol: 'RELIANCE', name: 'Reliance Industries' }, { symbol: 'ONGC', name: 'Oil & Natural Gas Corp' },
  { symbol: 'IOC', name: 'Indian Oil Corp' }, { symbol: 'BPCL', name: 'Bharat Petroleum' },
  { symbol: 'HINDPETRO', name: 'Hindustan Petroleum' }, { symbol: 'GAIL', name: 'GAIL India' },
  { symbol: 'COALINDIA', name: 'Coal India' }, { symbol: 'NTPC', name: 'NTPC' },
  { symbol: 'POWERGRID', name: 'Power Grid Corp' }, { symbol: 'ADANIPOWER', name: 'Adani Power' },
  { symbol: 'TATAPOWER', name: 'Tata Power' }, { symbol: 'JSWENERGY', name: 'JSW Energy' },
  { symbol: 'ADANIGREEN', name: 'Adani Green Energy' }, { symbol: 'NHPC', name: 'NHPC' },
  { symbol: 'SJVN', name: 'SJVN' }, { symbol: 'IGL', name: 'Indraprastha Gas' },
  { symbol: 'PETRONET', name: 'Petronet LNG' },
  // Auto
  { symbol: 'MARUTI', name: 'Maruti Suzuki' }, { symbol: 'TATAMOTORS', name: 'Tata Motors' },
  { symbol: 'M&M', name: 'Mahindra & Mahindra' }, { symbol: 'BAJAJ-AUTO', name: 'Bajaj Auto' },
  { symbol: 'HEROMOTOCO', name: 'Hero MotoCorp' }, { symbol: 'EICHERMOT', name: 'Eicher Motors' },
  { symbol: 'TVSMOTOR', name: 'TVS Motor' }, { symbol: 'ASHOKLEY', name: 'Ashok Leyland' },
  { symbol: 'BOSCHLTD', name: 'Bosch' }, { symbol: 'MOTHERSON', name: 'Samvardhana Motherson' },
  { symbol: 'BALKRISIND', name: 'Balkrishna Industries' }, { symbol: 'MRF', name: 'MRF' },
  // Pharma & Healthcare
  { symbol: 'SUNPHARMA', name: 'Sun Pharma' }, { symbol: 'DRREDDY', name: 'Dr Reddy\'s Labs' },
  { symbol: 'CIPLA', name: 'Cipla' }, { symbol: 'DIVISLAB', name: 'Divi\'s Laboratories' },
  { symbol: 'LUPIN', name: 'Lupin' }, { symbol: 'AUROPHARMA', name: 'Aurobindo Pharma' },
  { symbol: 'TORNTPHARM', name: 'Torrent Pharma' }, { symbol: 'ZYDUSLIFE', name: 'Zydus Lifesciences' },
  { symbol: 'BIOCON', name: 'Biocon' }, { symbol: 'ALKEM', name: 'Alkem Laboratories' },
  { symbol: 'APOLLOHOSP', name: 'Apollo Hospitals' }, { symbol: 'MAXHEALTH', name: 'Max Healthcare' },
  { symbol: 'FORTIS', name: 'Fortis Healthcare' },
  // FMCG & Consumer
  { symbol: 'HINDUNILVR', name: 'Hindustan Unilever' }, { symbol: 'ITC', name: 'ITC' },
  { symbol: 'NESTLEIND', name: 'Nestle India' }, { symbol: 'BRITANNIA', name: 'Britannia Industries' },
  { symbol: 'DABUR', name: 'Dabur' }, { symbol: 'MARICO', name: 'Marico' },
  { symbol: 'GODREJCP', name: 'Godrej Consumer' }, { symbol: 'COLPAL', name: 'Colgate-Palmolive' },
  { symbol: 'TATACONSUM', name: 'Tata Consumer Products' }, { symbol: 'UBL', name: 'United Breweries' },
  { symbol: 'VBL', name: 'Varun Beverages' }, { symbol: 'PGHH', name: 'P&G Hygiene' },
  { symbol: 'TITAN', name: 'Titan Company' }, { symbol: 'KALYANKJIL', name: 'Kalyan Jewellers' },
  { symbol: 'TRENT', name: 'Trent' }, { symbol: 'ABFRL', name: 'Aditya Birla Fashion' },
  { symbol: 'PAGEIND', name: 'Page Industries' }, { symbol: 'DMART', name: 'Avenue Supermarts' },
  { symbol: 'JUBLFOOD', name: 'Jubilant FoodWorks' }, { symbol: 'ZOMATO', name: 'Zomato' },
  { symbol: 'NYKAA', name: 'FSN E-Commerce (Nykaa)' }, { symbol: 'PAYTM', name: 'One 97 (Paytm)' },
  // Metals & Mining
  { symbol: 'TATASTEEL', name: 'Tata Steel' }, { symbol: 'JSWSTEEL', name: 'JSW Steel' },
  { symbol: 'HINDALCO', name: 'Hindalco' }, { symbol: 'VEDL', name: 'Vedanta' },
  { symbol: 'JINDALSTEL', name: 'Jindal Steel' }, { symbol: 'SAIL', name: 'Steel Authority of India' },
  { symbol: 'NATIONALUM', name: 'National Aluminium' }, { symbol: 'NMDC', name: 'NMDC' },
  { symbol: 'HINDZINC', name: 'Hindustan Zinc' }, { symbol: 'APLAPOLLO', name: 'APL Apollo Tubes' },
  // Cement & Construction
  { symbol: 'ULTRACEMCO', name: 'UltraTech Cement' }, { symbol: 'GRASIM', name: 'Grasim Industries' },
  { symbol: 'AMBUJACEM', name: 'Ambuja Cements' }, { symbol: 'ACC', name: 'ACC' },
  { symbol: 'SHREECEM', name: 'Shree Cement' }, { symbol: 'DALBHARAT', name: 'Dalmia Bharat' },
  { symbol: 'LT', name: 'Larsen & Toubro' }, { symbol: 'LTTS', name: 'L&T Technology Services' },
  { symbol: 'SIEMENS', name: 'Siemens' }, { symbol: 'ABB', name: 'ABB India' },
  { symbol: 'BHEL', name: 'BHEL' }, { symbol: 'CUMMINSIND', name: 'Cummins India' },
  { symbol: 'HAVELLS', name: 'Havells India' }, { symbol: 'POLYCAB', name: 'Polycab India' },
  // Telecom & Media
  { symbol: 'BHARTIARTL', name: 'Bharti Airtel' }, { symbol: 'IDEA', name: 'Vodafone Idea' },
  { symbol: 'INDUSTOWER', name: 'Indus Towers' }, { symbol: 'ZEEL', name: 'Zee Entertainment' },
  // Realty & Infra
  { symbol: 'DLF', name: 'DLF' }, { symbol: 'GODREJPROP', name: 'Godrej Properties' },
  { symbol: 'OBEROIRLTY', name: 'Oberoi Realty' }, { symbol: 'PRESTIGE', name: 'Prestige Estates' },
  { symbol: 'LODHA', name: 'Macrotech Developers' }, { symbol: 'IRCTC', name: 'IRCTC' },
  { symbol: 'IRFC', name: 'Indian Railway Finance Corp' }, { symbol: 'RVNL', name: 'Rail Vikas Nigam' },
  { symbol: 'CONCOR', name: 'Container Corp' }, { symbol: 'ADANIPORTS', name: 'Adani Ports' },
  { symbol: 'ADANIENT', name: 'Adani Enterprises' }, { symbol: 'GMRINFRA', name: 'GMR Airports' },
  // Chemicals & Others
  { symbol: 'PIDILITIND', name: 'Pidilite Industries' }, { symbol: 'SRF', name: 'SRF' },
  { symbol: 'UPL', name: 'UPL' }, { symbol: 'PIIND', name: 'PI Industries' },
  { symbol: 'AARTIIND', name: 'Aarti Industries' }, { symbol: 'DEEPAKNTR', name: 'Deepak Nitrite' },
  { symbol: 'ASIANPAINT', name: 'Asian Paints' }, { symbol: 'BERGEPAINT', name: 'Berger Paints' },
  { symbol: 'KANSAINER', name: 'Kansai Nerolac' }, { symbol: 'BEL', name: 'Bharat Electronics' },
  { symbol: 'HAL', name: 'Hindustan Aeronautics' }, { symbol: 'MAZDOCK', name: 'Mazagon Dock' },
  { symbol: 'COCHINSHIP', name: 'Cochin Shipyard' },
];

const US_LIST = US_STOCK_UNIVERSE.map((s) => ({ symbol: s.symbol, name: s.name }));

// Crypto universe — built from the same CRYPTO_PAIRS list the charts page uses,
// so every supported pair (~100) is searchable here.
const POPULAR_CRYPTO: { symbol: string; name: string }[] = CRYPTO_PAIRS.map((p) => ({
  symbol: p.baseAsset,
  name: p.label.replace('/USDT', ''),
}));


const COST = 3;

export default function ForensicSymbolPicker({
  open,
  onClose,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: (pick: ForensicPick) => void;
}) {
  const [market, setMarket] = useState<ForensicMarket>('IN');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<{ symbol: string; name: string } | null>(null);
  const [dbIn, setDbIn] = useState<{ symbol: string; name: string }[]>([]);
  const [dbUs, setDbUs] = useState<{ symbol: string; name: string }[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  // Mount/animation lifecycle — mirrors AlgoBotPanel for a buttery
  // CSS-transform open instead of framer-motion (which forced layout
  // measurements on every spring tick and was the main source of the
  // 2-3s "popup opens slowly" complaint on Android).
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(false);
  const [contentReady, setContentReady] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      setContentReady(false);
      setQuery('');
      setSelected(null);
      const r1 = requestAnimationFrame(() => {
        const r2 = requestAnimationFrame(() => setVisible(true));
        (window as any).__fsp_r2 = r2;
      });
      // Defer the heavy list paint + autofocus until after the slide-in.
      const t = window.setTimeout(() => {
        setContentReady(true);
        inputRef.current?.focus();
      }, 180);
      return () => {
        cancelAnimationFrame(r1);
        cancelAnimationFrame((window as any).__fsp_r2 || 0);
        clearTimeout(t);
      };
    } else if (mounted) {
      setVisible(false);
      const t = window.setTimeout(() => setMounted(false), 200);
      return () => clearTimeout(t);
    }
  }, [open]);


  // Lazy-load the full master stock universe (NSE + US) from the same
  // watchlist_stocks table the charts page uses, so every supported stock
  // becomes searchable here too.
  useEffect(() => {
    if (!open || (dbIn.length && dbUs.length)) return;
    let cancelled = false;
    supabase
      .from('watchlist_stocks')
      .select('symbol, name, yahoo_symbol')
      .eq('is_active', true)
      .eq('stock_type', 'stock')
      .order('symbol')
      .then(({ data }) => {
        if (cancelled || !data) return;
        const ins: { symbol: string; name: string }[] = [];
        const uss: { symbol: string; name: string }[] = [];
        for (const row of data) {
          const ys = (row.yahoo_symbol || '').toUpperCase();
          const item = { symbol: row.symbol, name: row.name || row.symbol };
          if (ys.endsWith('.NS') || ys.endsWith('.BO') || ys.startsWith('^')) ins.push(item);
          else uss.push(item);
        }
        setDbIn(ins);
        setDbUs(uss);
      });
    return () => { cancelled = true; };
  }, [open, dbIn.length, dbUs.length]);

  // Reset selection if user switches tabs
  useEffect(() => {
    setSelected(null);
    setQuery('');
  }, [market]);

  const results = useMemo(() => {
    const q = query.trim().toUpperCase();
    // Merge DB-sourced lists with hard-coded fallbacks; dedupe by symbol.
    const merge = (a: { symbol: string; name: string }[], b: { symbol: string; name: string }[]) => {
      const seen = new Set<string>();
      const out: { symbol: string; name: string }[] = [];
      for (const it of [...a, ...b]) {
        const k = it.symbol.toUpperCase();
        if (seen.has(k)) continue;
        seen.add(k);
        out.push(it);
      }
      return out;
    };
    const source: { symbol: string; name: string }[] =
      market === 'IN' ? merge(dbIn, IN_LIST)
      : market === 'US' ? merge(dbUs, US_LIST)
      : POPULAR_CRYPTO;
    if (!q) return source.slice(0, 12);
    const filt = source.filter(
      (s) => s.symbol.toUpperCase().includes(q) || s.name.toUpperCase().includes(q),
    );
    return filt.slice(0, 24);
  }, [query, market, dbIn, dbUs]);


  const trimmed = query.trim().toUpperCase().replace(/[^A-Z0-9.\-_]/g, '');
  const effectiveSymbol = selected?.symbol || trimmed;
  const effectiveName = selected?.name;
  const canConfirm = effectiveSymbol.length >= 1;

  const submit = () => {
    if (!canConfirm) return;
    const cleaned = effectiveSymbol;
    let resolved = cleaned;
    let label = effectiveName ? `${cleaned} — ${effectiveName}` : cleaned;
    if (market === 'IN') {
      resolved = cleaned.endsWith('.NS') || cleaned.endsWith('.BO') ? cleaned : `${cleaned}.NS`;
      label = effectiveName ? `${cleaned} — ${effectiveName} (NSE)` : `${cleaned} (NSE)`;
    } else if (market === 'US') {
      resolved = cleaned;
      label = effectiveName ? `${cleaned} — ${effectiveName} (US)` : `${cleaned} (US)`;
    } else {
      const base = cleaned.replace(/USDT$|USD$/, '');
      resolved = `${base}USDT`;
      label = effectiveName ? `${base} — ${effectiveName} (Crypto)` : `${base} (Crypto)`;
    }
    onConfirm({ market, symbol: cleaned, resolvedSymbol: resolved, label });
  };

  if (!mounted) return null;

  return (
    <>
      <div
        onClick={onClose}
        className="fixed inset-0 z-[10020] bg-black/60"
        style={{
          opacity: visible ? 1 : 0,
          transition: 'opacity 160ms linear',
          willChange: 'opacity',
        }}
      />
      <div
        className="fixed inset-x-0 bottom-0 z-[10021] mx-auto sm:bottom-auto sm:top-1/2 sm:left-1/2 sm:max-w-md w-full sm:w-[28rem] rounded-t-2xl sm:rounded-2xl border border-border/60 bg-background shadow-2xl flex flex-col"
        style={{
          maxHeight: 'min(86dvh, 640px)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
          // Compose desktop centering with the slide transform in one matrix
          // so we don't fight Tailwind's sm:-translate utilities.
          transform: visible
            ? 'translate3d(var(--fsp-cx, 0), var(--fsp-cy, 0), 0)'
            : 'translate3d(var(--fsp-cx, 0), calc(var(--fsp-cy, 0px) + 100%), 0)',
          opacity: visible ? 1 : 0,
          transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms linear',
          willChange: 'transform, opacity',
          contain: 'layout paint' as any,
        }}
      >

            {/* Grab handle (mobile) */}
            <div className="sm:hidden flex justify-center pt-2 pb-1">
              <div className="w-10 h-1 rounded-full bg-muted-foreground/30" />
            </div>

            {/* Header */}
            <div className="flex items-center gap-2 px-4 pt-2 pb-3 border-b border-border/50">
              <div className="w-9 h-9 rounded-full bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-4 h-4 text-amber-400" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-semibold text-foreground">Forensic Risk Audit</div>
                <div className="text-[10px] text-muted-foreground truncate">
                  Pick the asset you want audited.
                </div>
              </div>
              <div className="flex items-center gap-1 rounded-full bg-primary/10 border border-primary/30 px-2 py-1 text-[11px] text-primary shrink-0">
                <Coins className="w-3 h-3" />
                <span className="font-semibold">{COST}</span>
              </div>
              <button
                onClick={onClose}
                aria-label="Close"
                className="p-2 -mr-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* What this detects — info strip */}
            <div className="mx-4 mt-3 rounded-xl border border-amber-500/20 bg-amber-500/5 px-3 py-2.5">
              <div className="flex items-start gap-2">
                <Info className="w-3.5 h-3.5 text-amber-400 mt-[2px] shrink-0" />
                <div className="text-[11px] leading-[1.45] text-muted-foreground">
                  <span className="text-foreground font-semibold">What it scans for:</span>{' '}
                  {market === 'CRYPTO' ? (
                    <>tokenomics red flags, unlock cliffs, whale concentration, exchange inflows, audit gaps, bridge & validator risk, liquidity depth, and regulatory exposure.</>
                  ) : (
                    <>promoter pledging & governance issues, financial statement anomalies, debt & dilution risk, auditor / regulatory notices, customer concentration, and sentiment red flags.</>
                  )}{' '}
                  <span className="text-foreground/80">Observational only — never buy/sell calls.</span>
                </div>
              </div>
            </div>

            {/* Tabs */}
            <div className="px-4 pt-3">
              <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted/40 p-1">
                {TABS.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setMarket(t.id)}
                    className={`text-[12px] font-semibold py-2 rounded-lg transition-colors ${
                      market === t.id
                        ? 'bg-primary text-primary-foreground shadow-[0_0_10px_hsl(var(--primary)/0.35)]'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Search */}
            <div className="px-4 pt-3">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/70 pointer-events-none" />
                <input
                  ref={inputRef}
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setSelected(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (results.length === 1) {
                        setSelected(results[0]);
                        setQuery(results[0].symbol);
                      } else {
                        submit();
                      }
                    }
                  }}
                  placeholder={`Search ${TABS.find((t) => t.id === market)?.example}`}
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  className="w-full rounded-xl border border-border/60 bg-muted/40 pl-9 pr-3 py-3 text-sm font-medium text-foreground placeholder:text-muted-foreground/70 focus:outline-none focus:ring-2 focus:ring-primary/50 uppercase"
                />
              </div>
            </div>

            {/* Results */}
            <div className="flex-1 overflow-y-auto px-2 pt-2 pb-2 mt-1 min-h-[180px]">
              {results.length === 0 ? (
                <div className="px-4 py-6 text-center text-[11px] text-muted-foreground">
                  No matches in our list.
                  {trimmed.length >= 1 && (
                    <div className="mt-2 text-foreground">
                      Tap <span className="font-semibold">Run Audit</span> to use{' '}
                      <span className="font-mono text-primary">{trimmed}</span>.
                    </div>
                  )}
                </div>
              ) : (
                <ul className="space-y-1">
                  {results.map((r) => {
                    const isSel = selected?.symbol === r.symbol;
                    return (
                      <li key={r.symbol}>
                        <button
                          onClick={() => {
                            setSelected(r);
                            setQuery(r.symbol);
                          }}
                          className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-left transition-colors ${
                            isSel
                              ? 'bg-primary/15 border border-primary/40'
                              : 'hover:bg-muted/60 border border-transparent'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-foreground truncate">
                              {r.symbol}
                            </div>
                            <div className="text-[11px] text-muted-foreground truncate">
                              {r.name}
                            </div>
                          </div>
                          {isSel && (
                            <span className="text-[10px] font-semibold text-primary shrink-0">
                              SELECTED
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Actions */}
            <div className="px-4 pt-2 pb-4 border-t border-border/50 flex items-center gap-2">
              <button
                onClick={onClose}
                className="flex-1 h-11 rounded-xl border border-border/60 text-sm font-semibold text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={submit}
                disabled={!canConfirm}
                className="flex-[1.4] h-11 rounded-xl bg-primary text-primary-foreground text-sm font-bold shadow-[0_0_14px_hsl(var(--primary)/0.45)] active:scale-[0.98] transition-transform disabled:opacity-40 disabled:shadow-none flex items-center justify-center gap-2"
              >
                <span>Run Audit</span>
                <span className="flex items-center gap-1 text-[11px] font-semibold opacity-90">
                  <Coins className="w-3 h-3" />
                  {COST}
                </span>
              </button>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

/** Builds the prompt body with the picked symbol baked in, no "ask me" wording. */
export function buildForensicPrompt(pick: ForensicPick): string {
  const isCrypto = pick.market === 'CRYPTO';
  const assetWord = isCrypto ? 'crypto asset' : 'stock';
  const exchangeLine =
    pick.market === 'IN' ? 'Listed on NSE (India).'
    : pick.market === 'US' ? 'Listed on US exchanges (NYSE/NASDAQ).'
    : 'Traded on Binance (USDT pair).';

  if (isCrypto) {
    return `Run a forensic risk audit on the ${assetWord} **${pick.label}** (symbol: ${pick.resolvedSymbol}). ${exchangeLine}
Act as a forensic crypto risk analyst — do NOT predict price direction. Identify observable warning signs across: Tokenomics Risk (supply schedule, unlock cliffs, team/treasury allocation, inflation), Protocol & Security Risk (audits, exploits, bridge dependencies, validator concentration), On-chain Activity Risk (active addresses, whale concentration, exchange inflows/outflows, dormant supply moving), Liquidity & Market Risk (spread, depth, exchange concentration, stablecoin pairing risk), and Regulatory & Sentiment Risk (legal actions, listing/delisting, sanctions exposure, social-sentiment extremes).
Score each category 0-100 plus an Overall Red Flag Score 0-100 with risk band (Very Low 0-20, Low 20-40, Moderate 40-60, High 60-80, Extreme 80-100). Output in this exact structure: **Overall Red Flag Score: X/100**, **Risk Level**, **Top Concerns** (3 bullets), **Category Scores** (table), **Key Findings** (evidence-based bullets per category). Flag only observable risks and areas needing further investigation. End with "AI Insight — educational only, not investment advice."`;
  }

  return `Run a forensic equity risk audit on **${pick.label}** (symbol: ${pick.resolvedSymbol}). ${exchangeLine}
Act as a forensic equity risk analyst — do NOT predict price direction. Identify observable warning signs across: Promoter & Governance Risk (pledging, stake cuts, related-party transactions, auditor/independent director resignations, regulatory notices), Financial Statement Risk (revenue vs cash flow divergence, receivables/inventory bloat, margin anomalies, exceptional items, goodwill buildup), Balance Sheet Risk (debt, interest coverage, dilution, contingent liabilities, liquidity), Business Quality Risk (customer/supplier concentration, cyclical/commodity/regulatory dependence, moat, market share), and Market & Sentiment Risk (news flow, downgrades, litigation, rating actions, short-seller reports, insider selling).
Score each category 0-100 plus an Overall Red Flag Score 0-100 with risk band (Very Low 0-20, Low 20-40, Moderate 40-60, High 60-80, Extreme 80-100). Output in this exact structure: **Overall Red Flag Score: X/100**, **Risk Level**, **Top Concerns** (3 bullets), **Category Scores** (table), **Key Findings** (evidence-based bullets per category). Do not assume fraud — flag only observable risks and areas needing further investigation. End with "AI Insight — educational only, not investment advice."`;
}
