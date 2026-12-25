// F&O Option Strategy Builder — mobile-first ZS-parity layout.
//
// Flow on a phone:
//   1. Hero chip  — spot ₹ · change % · ATM · IV.
//   2. Template pills — horizontal scroll row of named strategies
//      (Long Call, Bull Call Spread, Iron Condor, …).
//   3. Payoff chart — the big picture, dominating the fold.
//   4. Metrics grid — 2 columns, big numbers, color-tinted.
//   5. Legs card   — compact stacked list; each leg has Buy/Sell pill,
//      CE/PE/FUT chip, strike, lots stepper, remove.
//   6. Sticky bottom CTA — "Add to practice positions".
//
// Desktop (lg+) keeps the two-column split (legs on left, payoff on
// right) but every control is still min-h-11 and renders the same way.

import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Layers, Loader2, Minus, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Area, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import { AppSelect } from '@/components/ui/app-select';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import StrategyLibrary from '@/components/fno/StrategyLibrary';
import { cn } from '@/lib/utils';
import { findInstrument, instrumentForExpiry } from '../../../supabase/functions/_shared/options/instruments';
import { atmStrike, genStrikes } from '../../../supabase/functions/_shared/options/chain';
import { priceLeg, requiredMargin } from '../../../supabase/functions/_shared/options/ledger';
import { analyzeStrategy, buildTemplate, STRATEGY_META, type LegSpec, type PricedLeg, type StrategyTemplate } from '../../../supabase/functions/_shared/options/strategy';
import { fmtExpiry, inr, marketInputs, useFnoAccount, type FnoQuote } from '@/lib/fno/api';
import { usePricedQuote } from '@/lib/fno/contractPrices';
import { useFnoSettings } from '@/lib/fno/config';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { FnoExplainButton, FnoViewGenerator } from './FnoAiInsight';

const fmtMoney = (v: number | null) => v === null ? 'Unlimited' : inr(v, 0);

export default function OptionStrategyBuilder({
  quote: underlying,
  expiry,
  initialTemplate = 'Iron Condor',
}: {
  quote: FnoQuote;
  expiry: string;
  initialTemplate?: StrategyTemplate;
}) {
  const quoteSymbol = underlying.symbol;
  const baseInst = findInstrument(quoteSymbol);
  if (!baseInst) throw new Error('Unsupported instrument.');
  const inst = instrumentForExpiry(baseInst, expiry);
  const atm = atmStrike(underlying.spot, inst.strikeStep);
  const [template, setTemplate] = useState<StrategyTemplate | 'Custom'>(initialTemplate);
  const [legs, setLegs] = useState<LegSpec[]>(() => buildTemplate(initialTemplate, atm, inst.strikeStep));
  // Exchange prices for the legs. Until they are here the preview calculates with the model.
  const quote = usePricedQuote(underlying, legs.map(l => ({ ...l, expiry }))) ?? underlying;
  const [libraryOpen, setLibraryOpen] = useState(false);
  // Crosshair readout: the payoff point the user is hovering/dragging on the chart.
  const [active, setActive] = useState<{ price: number; expiry: number; now: number } | null>(null);
  const account = useFnoAccount();
  const { aiEnabled, tradingKill, marginPct } = useFnoSettings();
  const { awardXP, unlockAchievement } = useGamificationContext();

  // Re-centre template legs when the instrument changes.
  useEffect(() => { if (template !== 'Custom') setLegs(buildTemplate(template, atm, inst.strikeStep)); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [quote.symbol]);

  const strikes = useMemo(() => genStrikes(quote.spot, inst.strikeStep, 25), [quote.spot, inst.strikeStep]);
  const market = marketInputs(quote);
  const priced: PricedLeg[] = legs.map(l => ({ ...l, entryPrice: priceLeg(l, inst, expiry, market) }));
  const analysis = priced.length ? analyzeStrategy(priced, inst.lotSize, expiry, market) : null;
  const margin = priced.length ? requiredMargin(priced, inst.lotSize, expiry, market, marginPct) : 0;
  const hasFuture = legs.some(l => l.kind === 'future');
  const futureBlocked = hasFuture && !quote.futuresExpiries.includes(expiry);
  const rr = analysis && analysis.maxProfit !== null && analysis.maxLoss ? analysis.maxProfit / analysis.maxLoss : null;

  // Persistent "At price → P&L" readout. Defaults to spot; follows the crosshair
  // when hovered/dragged. The active price is re-mapped onto the current curve so
  // it always reflects the live legs (not a stale point after editing).
  const atSpot = analysis ? analysis.curve.reduce((b, p) => Math.abs(p.price - quote.spot) < Math.abs(b.price - quote.spot) ? p : b, analysis.curve[0]) : null;
  const readout = active && analysis
    ? analysis.curve.reduce((b, p) => Math.abs(p.price - active.price) < Math.abs(b.price - active.price) ? p : b, analysis.curve[0])
    : atSpot;
  const readoutPct = readout ? ((readout.price - quote.spot) / quote.spot) * 100 : 0;

  const pick = (name: StrategyTemplate) => { setTemplate(name); setLegs(buildTemplate(name, atm, inst.strikeStep)); setActive(null); };
  const update = (i: number, patch: Partial<LegSpec>) => { setTemplate('Custom'); setLegs(ls => ls.map((l, j) => j === i ? { ...l, ...patch } : l)); };

  // Gradient split so the payoff area is green above zero and red below.
  const values = analysis?.curve.map(p => p.expiry) ?? [0];
  const max = Math.max(...values, 0), min = Math.min(...values, 0);
  const zeroOffset = max === min ? 0.5 : max / (max - min);

  const submit = () => account.open.mutate(
    { symbol: quote.symbol, expiry, legs, strategyName: template === 'Custom' ? 'Custom strategy' : template },
    {
      onSuccess: () => {
        toast.success(`${template === 'Custom' ? 'Strategy' : template} added to practice positions`);
        awardXP('FNO_TRADE').catch(() => {});
        unlockAchievement('fno_first_trade').catch(() => {});
        if (legs.length > 1) {
          awardXP('FNO_STRATEGY_ADDED').catch(() => {});
          unlockAchievement('fno_first_strategy').catch(() => {});
        }
      },
      onError: e => toast.error(e.message),
    },
  );

  const change = quote.prevClose ? ((quote.spot - quote.prevClose) / quote.prevClose) * 100 : null;

  return (
    <div className="space-y-3 p-3 pb-24 lg:pb-3 lg:grid lg:grid-cols-[360px_minmax(0,1fr)] lg:space-y-0 lg:gap-3">
      {/* Hero chip spans full width on all breakpoints. */}
      <section className="rounded-2xl border border-border/60 bg-background/80 px-3.5 py-2.5 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.03)] lg:col-span-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <div className="flex items-baseline gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{quote.symbol}</span>
            <span className="font-mono text-lg font-bold tabular-nums text-foreground">
              {quote.spot.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            {change !== null && (
              <span className={cn('rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums', change >= 0 ? 'border-gain/50 bg-gain/10 text-gain' : 'border-loss/50 bg-loss/10 text-loss')}>
                {change >= 0 ? '+' : ''}{change.toFixed(2)}%
              </span>
            )}
          </div>
          <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
            <span>ATM <span className="font-semibold text-foreground tabular-nums">{atm}</span></span>
            <span>IV <span className="font-semibold text-foreground tabular-nums">{(quote.iv * 100).toFixed(1)}%</span></span>
            <span>Exp <span className="font-semibold text-foreground">{fmtExpiry(expiry)}</span></span>
          </div>
        </div>
      </section>

      {/* Payoff + metrics (the big picture on mobile) first. */}
      <section className="min-w-0 space-y-3 lg:order-2">
        {/* Payoff chart card. */}
        <div className="rounded-2xl border border-border/60 bg-background/80 p-3">
          {/* Best / worst / POP header — the headline numbers, like the live ticket. */}
          {analysis && (
            <div className="mb-2.5 grid grid-cols-3 gap-2 border-b border-border/40 pb-2.5">
              <HeaderStat label="Best outcome" value={fmtMoney(analysis.maxProfit)} tone="gain" />
              <HeaderStat label="Worst outcome" value={analysis.maxLoss === null ? 'Unlimited' : inr(-analysis.maxLoss, 0)} tone="loss" />
              <HeaderStat label="POP · est." value={analysis.probabilityOfProfit === null ? '—' : `${(analysis.probabilityOfProfit * 100).toFixed(1)}%`} />
            </div>
          )}
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span>Payoff vs {quote.symbol} at expiry</span>
            <span className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-2 w-3 rounded-sm bg-primary" /> Expiry
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-0.5 w-3 bg-muted-foreground" /> T+0
              </span>
            </span>
          </div>
          <div className="h-56 select-none sm:h-80">
            {analysis && (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={analysis.curve}
                  margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                  onMouseMove={s => { const pl = (s as { activePayload?: { payload?: { price: number; expiry: number; now: number } }[] }).activePayload?.[0]?.payload; if (pl) setActive({ price: pl.price, expiry: pl.expiry, now: pl.now }); }}
                  onMouseLeave={() => setActive(null)}
                >
                  <defs>
                    <linearGradient id="fno-payoff" x1="0" y1="0" x2="0" y2="1">
                      <stop offset={zeroOffset} stopColor="hsl(var(--gain))" stopOpacity={0.35} />
                      <stop offset={zeroOffset} stopColor="hsl(var(--loss))" stopOpacity={0.35} />
                    </linearGradient>
                    <linearGradient id="fno-payoff-line" x1="0" y1="0" x2="0" y2="1">
                      <stop offset={zeroOffset} stopColor="hsl(var(--gain))" />
                      <stop offset={zeroOffset} stopColor="hsl(var(--loss))" />
                    </linearGradient>
                  </defs>
                  <XAxis dataKey="price" type="number" domain={['dataMin', 'dataMax']} tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} tickFormatter={v => Math.round(v).toString()} axisLine={false} tickLine={false} />
                  <YAxis width={48} tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} tickFormatter={v => `${(v / 1000).toFixed(0)}k`} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 12, fontSize: 12 }} labelFormatter={v => `${quote.symbol} ${Number(v).toFixed(0)}`} formatter={(v: number, name) => [inr(v, 0), name === 'expiry' ? 'At expiry' : 'Today']} />
                  <ReferenceLine y={0} stroke="hsl(var(--border))" />
                  <ReferenceLine x={quote.spot} stroke="hsl(var(--primary))" strokeDasharray="4 4" label={{ value: 'Spot', fontSize: 10, fill: 'hsl(var(--primary))', position: 'top' }} />
                  <Area type="linear" dataKey="expiry" stroke="url(#fno-payoff-line)" strokeWidth={2} fill="url(#fno-payoff)" isAnimationActive={false} />
                  <Line type="monotone" dataKey="now" stroke="hsl(var(--muted-foreground))" strokeDasharray="5 4" dot={false} strokeWidth={1.5} isAnimationActive={false} />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>
          {/* Interactive readout — the P&L at the price you hover / drag to. */}
          {readout && (
            <div className="mt-2 flex items-center justify-between gap-3 rounded-xl border border-border/50 bg-card/50 px-3 py-2">
              <div className="min-w-0">
                <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">At {quote.symbol}</p>
                <p className="font-mono text-sm font-bold tabular-nums text-foreground">
                  {readout.price.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                  <span className="ml-1 text-[10px] font-medium text-muted-foreground">{readoutPct >= 0 ? '+' : ''}{readoutPct.toFixed(2)}%</span>
                </p>
              </div>
              <div className="flex shrink-0 gap-4 text-right">
                <div>
                  <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Expiry P&amp;L</p>
                  <p className={cn('font-mono text-sm font-bold tabular-nums', readout.expiry >= 0 ? 'text-gain' : 'text-loss')}>{inr(readout.expiry, 0)}</p>
                </div>
                <div>
                  <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">T+0 P&amp;L</p>
                  <p className={cn('font-mono text-sm font-bold tabular-nums', readout.now >= 0 ? 'text-gain' : 'text-loss')}>{inr(readout.now, 0)}</p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Metrics + net greeks. */}
        {analysis && (
          <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Metric label="Breakeven" value={analysis.breakevens.length ? analysis.breakevens.map(b => b.toFixed(0)).join(' / ') : '—'} />
              <Metric label={analysis.netPremium >= 0 ? 'Net credit' : 'Net debit'} value={inr(Math.abs(analysis.netPremium), 0)} tone={analysis.netPremium >= 0 ? 'gain' : 'loss'} />
              <Metric label="Margin est." value={inr(margin, 0)} />
              <Metric label="Risk : reward" value={rr === null ? '—' : `1 : ${rr.toFixed(2)}`} />
            </div>
            <div className="flex items-center justify-between rounded-xl border border-border/50 bg-card/40 px-3 py-2">
              <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Net Greeks</span>
              <span className="font-mono text-[11px] tabular-nums text-foreground/90">
                Δ {g0(analysis.greeks.delta)} · Θ {g0(analysis.greeks.theta)} · ν {g0(analysis.greeks.vega)}
              </span>
            </div>
          </>
        )}

        {aiEnabled && legs.length > 0 && !futureBlocked && (
          <FnoExplainButton
            label="Explain this strategy"
            payload={{ mode: 'strategy', symbol: quote.symbol, expiry, legs }}
            onExplained={() => { awardXP('FNO_PAYOFF_ANALYZED').catch(() => {}); unlockAchievement('fno_payoff_analyzed').catch(() => {}); }}
          />
        )}
        <p className="px-1 text-[10px] leading-snug text-muted-foreground">
          Payoff, probability and greeks are model estimates (Black-Scholes, lognormal). Observations only — not a recommendation.
        </p>
      </section>

      {/* Templates + legs (controls). */}
      <aside className="space-y-3 lg:order-1">
        <section>
          <h2 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Strategy</h2>
          <button
            type="button"
            onClick={() => setLibraryOpen(true)}
            className="flex w-full items-center gap-3 rounded-2xl border border-border/60 bg-background/80 px-3.5 py-2.5 text-left transition-colors hover:border-primary/60"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10">
              <Layers className="h-4 w-4 text-primary" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-foreground">
                {template === 'Custom' ? 'Custom strategy' : template}
              </span>
              <span className="block truncate text-[11px] text-muted-foreground">
                {template === 'Custom' ? 'Your edited legs' : STRATEGY_META[template].summary}
              </span>
            </span>
            <span className="shrink-0 text-[11px] font-semibold text-primary">Change</span>
            <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
          </button>
        </section>

        <section className="rounded-2xl border border-border/60 bg-background/80 p-3">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold">Legs · {fmtExpiry(expiry)}</h2>
            <Button
              variant="ghost"
              size="sm"
              className="min-h-11"
              disabled={legs.length >= 4}
              onClick={() => { setTemplate('Custom'); setLegs(ls => [...ls, { kind: 'option', optionType: 'CE', strike: atm, side: 'buy', lots: 1 }]); }}
            >
              <Plus className="h-4 w-4" /> Add leg
            </Button>
          </div>
          {legs.length === 0 && (
            <p className="rounded-xl border border-dashed border-border/50 bg-card/40 px-3 py-6 text-center text-[11px] text-muted-foreground">
              Pick a template or Add leg to start building.
            </p>
          )}
          <div className="space-y-2">
            {legs.map((leg, i) => (
              <div key={i} className="rounded-xl border border-border/50 bg-card/60 p-2.5 space-y-2">
                {/* Row 1: Buy/Sell segmented pill + remove button + leg price. */}
                <div className="flex items-center gap-2">
                  <div className="flex flex-1 gap-0.5 rounded-full border border-border bg-background/60 p-0.5">
                    {(['buy', 'sell'] as const).map(s => (
                      <button
                        key={s}
                        type="button"
                        aria-pressed={leg.side === s}
                        onClick={() => update(i, { side: s })}
                        className={cn(
                          'min-h-9 flex-1 rounded-full px-2 text-[11px] font-bold uppercase tracking-wider transition-colors',
                          leg.side === s
                            ? s === 'buy' ? 'bg-gain/20 text-gain' : 'bg-loss/20 text-loss'
                            : 'text-muted-foreground',
                        )}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                  <span className="font-mono text-[11px] font-semibold tabular-nums text-foreground/80">
                    @ {priced[i]?.entryPrice.toFixed(2)}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="min-h-9 min-w-9 rounded-full text-muted-foreground/70 hover:text-loss"
                    aria-label="Remove leg"
                    onClick={() => { setTemplate('Custom'); setLegs(ls => ls.filter((_, j) => j !== i)); }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
                {/* Row 2: kind + strike + lots stepper. */}
                <div className="grid grid-cols-[1fr_1.1fr_auto] items-center gap-1.5">
                  <AppSelect
                    compact
                    value={leg.kind === 'future' ? 'FUT' : leg.optionType ?? 'CE'}
                    onChange={v => update(i, v === 'FUT' ? { kind: 'future', optionType: undefined, strike: undefined } : { kind: 'option', optionType: v as 'CE' | 'PE', strike: leg.strike ?? atm })}
                    options={[{ value: 'CE', label: 'Call CE' }, { value: 'PE', label: 'Put PE' }, { value: 'FUT', label: 'Future' }]}
                  />
                  {leg.kind === 'option'
                    ? (
                      <AppSelect
                        compact
                        searchable
                        value={String(leg.strike)}
                        onChange={v => update(i, { strike: Number(v) })}
                        options={strikes.map(k => ({ value: String(k), label: k === atm ? `${k} · ATM` : String(k) }))}
                      />
                    )
                    : <span className="min-h-10 text-center text-[11px] text-muted-foreground leading-10">Spot-linked</span>}
                  <div className="flex items-center gap-0.5 rounded-full border border-border bg-background/60 px-0.5">
                    <Button variant="ghost" size="icon" className="min-h-9 min-w-9 rounded-full" aria-label="Fewer lots" onClick={() => update(i, { lots: Math.max(1, leg.lots - 1) })}>
                      <Minus className="h-3.5 w-3.5" />
                    </Button>
                    <span className="min-w-[2ch] text-center font-mono text-sm font-bold tabular-nums">{leg.lots}</span>
                    <Button variant="ghost" size="icon" className="min-h-9 min-w-9 rounded-full" aria-label="More lots" onClick={() => update(i, { lots: Math.min(50, leg.lots + 1) })}>
                      <Plus className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {aiEnabled && (
            <div className="mt-3 border-t border-border/40 pt-3">
              <FnoViewGenerator
                symbol={quote.symbol}
                expiry={expiry}
                onLegs={g => { setTemplate('Custom'); setLegs(g.legs.filter(l => l.kind === 'option' || quote.futuresExpiries.includes(expiry))); }}
              />
            </div>
          )}
        </section>
      </aside>

      {/* Sticky bottom submit — the place-order CTA stays reachable with one
          thumb on mobile. On desktop it sits inline at the end of the payoff
          section via order. */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card/95 px-3 py-2.5 shadow-[0_-2px_8px_0_rgba(0,0,0,0.3)] backdrop-blur lg:static lg:col-span-2 lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 10px)' }}>
        <div className="flex flex-wrap items-center gap-2">
          <p className="min-w-0 flex-1 text-[10.5px] leading-snug text-muted-foreground">
            {tradingKill
              ? 'New practice orders are paused by the admin.'
              : futureBlocked
              ? 'Futures legs need a monthly expiry.'
              : quote.marketOpen
              ? 'Every leg fills together at its exchange price.'
              : 'Market closed — orders open at 9:15 AM IST.'}
          </p>
          <Button
            className="min-h-11 w-full rounded-full px-5 font-semibold sm:w-auto"
            disabled={!legs.length || futureBlocked || !quote.marketOpen || tradingKill || account.open.isPending}
            onClick={submit}
          >
            {account.open.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Add to practice positions
          </Button>
        </div>
      </div>

      {/* Strategy library — swap the whole strategy from a categorised, searchable picker. */}
      <Sheet open={libraryOpen} onOpenChange={setLibraryOpen}>
        <SheetContent side="bottom" className="z-[210] flex h-[88dvh] max-h-[88dvh] flex-col rounded-t-3xl border-t border-border/40 p-0">
          <SheetHeader className="flex-row items-center justify-between border-b border-border/30 px-5 py-3">
            <SheetTitle>Strategy library</SheetTitle>
            <button
              type="button"
              onClick={() => setLibraryOpen(false)}
              aria-label="Close"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-muted/40"
            >
              <X className="h-4 w-4" />
            </button>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <StrategyLibrary
              quote={quote}
              expiry={expiry}
              selected={template === 'Custom' ? null : template}
              onSelect={name => { pick(name); setLibraryOpen(false); }}
            />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

function Metric({ label, value, tone }: { label: string; value: string; tone?: 'gain' | 'loss' }) {
  return (
    <div className="rounded-xl border border-border/50 bg-card/60 px-3 py-2.5">
      <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className={cn('mt-0.5 font-mono text-sm font-bold tabular-nums', tone === 'gain' && 'text-gain', tone === 'loss' && 'text-loss', !tone && 'text-foreground')}>
        {value}
      </p>
    </div>
  );
}

function HeaderStat({ label, value, tone }: { label: string; value: string; tone?: 'gain' | 'loss' }) {
  return (
    <div className="min-w-0">
      <p className="truncate text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className={cn('mt-0.5 truncate font-mono text-sm font-bold tabular-nums', tone === 'gain' && 'text-gain', tone === 'loss' && 'text-loss', !tone && 'text-foreground')}>
        {value}
      </p>
    </div>
  );
}

/** Compact net greek: rounds |v| < 0.5 to 0 so the greeks line stays legible. */
function g0(v: number): string {
  return (Math.abs(v) < 0.5 ? 0 : v).toFixed(0);
}
