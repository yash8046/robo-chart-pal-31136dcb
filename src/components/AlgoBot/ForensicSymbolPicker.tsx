import { useEffect, useRef, useState } from 'react';
import { X, ShieldAlert } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

export type ForensicMarket = 'IN' | 'US' | 'CRYPTO';

export interface ForensicPick {
  market: ForensicMarket;
  symbol: string;
  /** Yahoo/Binance-formatted symbol used inside the prompt */
  resolvedSymbol: string;
  /** Human label e.g. "RELIANCE (NSE)" */
  label: string;
}

const TABS: { id: ForensicMarket; label: string; hint: string; example: string }[] = [
  { id: 'IN', label: 'India', hint: 'NSE-listed equity', example: 'e.g. RELIANCE, TCS, INFY' },
  { id: 'US', label: 'US', hint: 'NYSE / NASDAQ', example: 'e.g. AAPL, MSFT, NVDA' },
  { id: 'CRYPTO', label: 'Crypto', hint: 'Binance USDT pair', example: 'e.g. BTC, ETH, SOL' },
];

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
  const [symbol, setSymbol] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setSymbol('');
      // small delay so the entrance animation finishes before focus
      const t = window.setTimeout(() => inputRef.current?.focus(), 150);
      return () => clearTimeout(t);
    }
  }, [open]);

  const trimmed = symbol.trim().toUpperCase();
  const canConfirm = trimmed.length >= 1;

  const submit = () => {
    if (!canConfirm) return;
    const cleaned = trimmed.replace(/[^A-Z0-9.\-_]/g, '');
    let resolved = cleaned;
    let label = cleaned;
    if (market === 'IN') {
      resolved = cleaned.endsWith('.NS') || cleaned.endsWith('.BO') ? cleaned : `${cleaned}.NS`;
      label = `${cleaned} (NSE)`;
    } else if (market === 'US') {
      resolved = cleaned;
      label = `${cleaned} (US)`;
    } else {
      const base = cleaned.replace(/USDT$|USD$/, '');
      resolved = `${base}USDT`;
      label = `${base} (Crypto)`;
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
            className="fixed inset-0 z-[10020] bg-black/55"
          />
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 320, damping: 28 }}
            className="fixed left-1/2 top-1/2 z-[10021] w-[calc(100vw-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-border/60 bg-background shadow-2xl"
            style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
          >
            <div className="flex items-center gap-2 px-4 pt-4 pb-2">
              <div className="w-8 h-8 rounded-full bg-amber-500/15 border border-amber-500/30 flex items-center justify-center">
                <ShieldAlert className="w-4 h-4 text-amber-400" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-semibold text-foreground">Forensic Risk Audit</div>
                <div className="text-[10px] text-muted-foreground">Pick the asset you want audited.</div>
              </div>
              <button
                onClick={onClose}
                aria-label="Close"
                className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-4">
              <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted/40 p-1">
                {TABS.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setMarket(t.id)}
                    className={`text-[11px] font-semibold py-2 rounded-lg transition-colors ${
                      market === t.id
                        ? 'bg-primary text-primary-foreground shadow-[0_0_10px_hsl(var(--primary)/0.35)]'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <div className="mt-1 text-[10px] text-muted-foreground px-1">
                {TABS.find((t) => t.id === market)?.hint}
              </div>
            </div>

            <div className="px-4 pt-3 pb-4">
              <label className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Ticker
              </label>
              <input
                ref={inputRef}
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    submit();
                  }
                }}
                placeholder={TABS.find((t) => t.id === market)?.example}
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                className="mt-1 w-full rounded-xl border border-border/60 bg-muted/40 px-3 py-2.5 text-sm font-medium text-foreground tracking-wide placeholder:text-muted-foreground/70 focus:outline-none focus:ring-2 focus:ring-primary/50 uppercase"
              />
              <div className="flex items-center gap-2 mt-4">
                <button
                  onClick={onClose}
                  className="flex-1 h-10 rounded-xl border border-border/60 text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={submit}
                  disabled={!canConfirm}
                  className="flex-1 h-10 rounded-xl bg-primary text-primary-foreground text-xs font-bold shadow-[0_0_14px_hsl(var(--primary)/0.45)] active:scale-[0.98] transition-transform disabled:opacity-40 disabled:shadow-none"
                >
                  Run Audit
                </button>
              </div>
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
