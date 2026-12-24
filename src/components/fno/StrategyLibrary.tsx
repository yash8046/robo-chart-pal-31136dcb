// Strategy Library — categorised picker for the F&O option strategy builder.
//
// Matches ZeroStake's "Strategy library" sheet (search + Bullish/Bearish/
// Neutral/Volatility tabs + cards) but goes further: every card draws a LIVE,
// model-accurate payoff sketch from the actual template legs priced on the
// current quote, instead of a static illustration. Reused by the mobile
// landing (FnoMobileStrategy) and by the in-builder "change strategy" sheet.

import { useMemo, useState } from 'react';
import { Check, ChevronRight, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { findInstrument, instrumentForExpiry } from '../../../supabase/functions/_shared/options/instruments';
import { atmStrike } from '../../../supabase/functions/_shared/options/chain';
import { priceLeg } from '../../../supabase/functions/_shared/options/ledger';
import {
  buildTemplate, payoffAtExpiry,
  STRATEGY_CATEGORIES, STRATEGY_CATEGORY_LABEL, STRATEGY_META, STRATEGY_TEMPLATES,
  type PricedLeg, type StrategyCategory, type StrategyTemplate,
} from '../../../supabase/functions/_shared/options/strategy';
import { marketInputs, type FnoQuote } from '@/lib/fno/api';

type TabKey = 'all' | StrategyCategory;

const CATEGORY_ACCENT: Record<StrategyCategory, string> = {
  bullish: 'text-gain',
  bearish: 'text-loss',
  neutral: 'text-primary',
  volatility: 'text-warning',
};

/** Tiny live payoff curve (green above zero, red below) built from real legs. */
function MiniPayoff({ values, id }: { values: number[]; id: string }) {
  if (values.length < 2) return <div className="h-[46px] w-[104px] shrink-0 rounded-lg bg-muted/20" />;
  const W = 104, H = 46, pad = 4;
  const maxV = Math.max(...values, 0), minV = Math.min(...values, 0);
  const range = maxV - minV || 1;
  const x = (i: number) => pad + ((W - 2 * pad) * i) / (values.length - 1);
  const y = (v: number) => pad + (H - 2 * pad) * (1 - (v - minV) / range);
  const zeroY = y(0);
  const d = values.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  const up = `u${id}`, dn = `d${id}`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-[46px] w-[104px] shrink-0" fill="none" aria-hidden>
      <defs>
        <clipPath id={up}><rect x="0" y="0" width={W} height={Math.max(0, zeroY)} /></clipPath>
        <clipPath id={dn}><rect x="0" y={zeroY} width={W} height={Math.max(0, H - zeroY)} /></clipPath>
      </defs>
      <line x1="0" y1={zeroY} x2={W} y2={zeroY} stroke="hsl(var(--border))" strokeWidth="1" strokeDasharray="2 3" />
      <path d={d} stroke="hsl(var(--gain))" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" clipPath={`url(#${up})`} />
      <path d={d} stroke="hsl(var(--loss))" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" clipPath={`url(#${dn})`} />
    </svg>
  );
}

export default function StrategyLibrary({
  quote, expiry, selected, onSelect, className,
}: {
  quote: FnoQuote;
  expiry: string;
  selected?: StrategyTemplate | null;
  onSelect: (name: StrategyTemplate) => void;
  className?: string;
}) {
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<TabKey>(selected ? STRATEGY_META[selected].category : 'all');

  const inst = useMemo(() => {
    const base = findInstrument(quote.symbol);
    return base ? instrumentForExpiry(base, expiry) : null;
  }, [quote.symbol, expiry]);
  const atm = inst ? atmStrike(quote.spot, inst.strikeStep) : 0;

  // Live payoff shapes for every template, recomputed only when the ATM /
  // instrument / expiry changes (not on every spot tick).
  const sketches = useMemo(() => {
    const out: Record<string, number[]> = {};
    if (!inst) return out;
    const market = marketInputs(quote);
    const step = inst.strikeStep;
    const lo = atm - step * 9, hi = atm + step * 9, N = 30;
    for (const name of STRATEGY_TEMPLATES) {
      try {
        const legs = buildTemplate(name, atm, step).map(l => ({ ...l, entryPrice: priceLeg(l, inst, expiry, market) })) as PricedLeg[];
        const vals: number[] = [];
        for (let i = 0; i < N; i++) {
          const S = Math.max(1, lo + ((hi - lo) * i) / (N - 1));
          vals.push(payoffAtExpiry(legs, S, 1));
        }
        out[name] = vals;
      } catch { out[name] = []; }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quote.symbol, expiry, atm, inst?.strikeStep]);

  const q = query.trim().toLowerCase();
  const visible = STRATEGY_TEMPLATES.filter(name => {
    const meta = STRATEGY_META[name];
    if (q) return name.toLowerCase().includes(q) || meta.summary.toLowerCase().includes(q);
    return tab === 'all' || meta.category === tab;
  });

  const tabs: { key: TabKey; label: string }[] = [
    { key: 'all', label: 'All' },
    ...STRATEGY_CATEGORIES.map(c => ({ key: c as TabKey, label: STRATEGY_CATEGORY_LABEL[c] })),
  ];

  return (
    <div className={cn('px-3', className)}>
      {/* Sticky search + category tabs */}
      <div className="sticky top-0 z-10 -mx-3 bg-background/95 px-3 pb-2 pt-3 backdrop-blur-sm">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input aria-label="Find a strategy"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Find a strategy"
            className="min-h-11 w-full rounded-full border border-border bg-card/60 pl-10 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
          />
        </div>
        {!q && (
          <div className="mt-2.5 flex gap-1.5 overflow-x-auto scrollbar-none">
            {tabs.map(t => (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                aria-pressed={tab === t.key}
                className={cn(
                  'min-h-9 shrink-0 rounded-full px-3.5 text-xs font-semibold transition-colors',
                  tab === t.key ? 'bg-foreground text-background' : 'bg-card/60 text-muted-foreground hover:text-foreground',
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Cards */}
      <div className="space-y-2 pb-6 pt-2">
        {visible.length === 0 && (
          <p className="px-1 py-8 text-center text-[13px] text-muted-foreground">No strategies match “{query}”.</p>
        )}
        {visible.map((name, idx) => {
          const meta = STRATEGY_META[name];
          const isSel = selected === name;
          return (
            <button
              key={name}
              type="button"
              onClick={() => onSelect(name)}
              aria-pressed={isSel}
              className={cn(
                'flex w-full items-center gap-3 rounded-2xl border p-2.5 text-left transition-all active:scale-[0.99]',
                isSel ? 'border-primary bg-primary/10' : 'border-border/50 bg-card/40 hover:bg-card/70',
              )}
            >
              <MiniPayoff values={sketches[name] ?? []} id={String(idx)} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="truncate text-sm font-semibold text-foreground">{name}</p>
                  <span className={cn('shrink-0 text-[10px] font-bold uppercase tracking-wider', CATEGORY_ACCENT[meta.category])}>
                    {STRATEGY_CATEGORY_LABEL[meta.category]}
                  </span>
                </div>
                <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-muted-foreground">{meta.summary}</p>
              </div>
              {isSel
                ? <Check className="h-5 w-5 shrink-0 text-primary" />
                : <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
