import { useEffect, useMemo, useRef, useState } from 'react';
import { X, ShieldAlert, Search, Coins } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { STOCK_CANDIDATES } from '@/lib/recentlyViewedStocks';
import { US_STOCK_SET } from '@/data/usStockUniverse';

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
  { id: 'IN', label: 'India', example: 'RELIANCE, TCS, INFY' },
  { id: 'US', label: 'US', example: 'AAPL, MSFT, NVDA' },
  { id: 'CRYPTO', label: 'Crypto', example: 'BTC, ETH, SOL' },
];

const POPULAR_CRYPTO: { symbol: string; name: string }[] = [
  { symbol: 'BTC', name: 'Bitcoin' },
  { symbol: 'ETH', name: 'Ethereum' },
  { symbol: 'SOL', name: 'Solana' },
  { symbol: 'BNB', name: 'BNB' },
  { symbol: 'XRP', name: 'Ripple' },
  { symbol: 'ADA', name: 'Cardano' },
  { symbol: 'DOGE', name: 'Dogecoin' },
  { symbol: 'AVAX', name: 'Avalanche' },
  { symbol: 'LINK', name: 'Chainlink' },
  { symbol: 'DOT', name: 'Polkadot' },
  { symbol: 'MATIC', name: 'Polygon' },
  { symbol: 'TRX', name: 'TRON' },
  { symbol: 'LTC', name: 'Litecoin' },
  { symbol: 'TON', name: 'Toncoin' },
  { symbol: 'ATOM', name: 'Cosmos' },
  { symbol: 'NEAR', name: 'NEAR Protocol' },
  { symbol: 'ARB', name: 'Arbitrum' },
  { symbol: 'OP', name: 'Optimism' },
  { symbol: 'SHIB', name: 'Shiba Inu' },
  { symbol: 'APT', name: 'Aptos' },
];

const IN_LIST = STOCK_CANDIDATES.filter((s) => !US_STOCK_SET.has(s.symbol));
const US_LIST = STOCK_CANDIDATES.filter((s) => US_STOCK_SET.has(s.symbol));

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
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelected(null);
      const t = window.setTimeout(() => inputRef.current?.focus(), 200);
      return () => clearTimeout(t);
    }
  }, [open]);

  // Reset selection if user switches tabs
  useEffect(() => {
    setSelected(null);
    setQuery('');
  }, [market]);

  const results = useMemo(() => {
    const q = query.trim().toUpperCase();
    const source: { symbol: string; name: string }[] =
      market === 'IN' ? IN_LIST : market === 'US' ? US_LIST : POPULAR_CRYPTO;
    if (!q) return source.slice(0, 8);
    const filt = source.filter(
      (s) => s.symbol.toUpperCase().includes(q) || s.name.toUpperCase().includes(q),
    );
    return filt.slice(0, 12);
  }, [query, market]);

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

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="fixed inset-0 z-[10020] bg-black/60"
          />
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 340, damping: 32 }}
            className="fixed inset-x-0 bottom-0 z-[10021] mx-auto sm:bottom-auto sm:top-1/2 sm:left-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:max-w-md w-full sm:w-[28rem] rounded-t-2xl sm:rounded-2xl border border-border/60 bg-background shadow-2xl flex flex-col"
            style={{
              maxHeight: 'min(86dvh, 640px)',
              paddingBottom: 'env(safe-area-inset-bottom, 0px)',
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
