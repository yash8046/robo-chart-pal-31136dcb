import { useEffect, useMemo, useState } from 'react';
import { Loader2, Minus, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Area, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import { AppSelect } from '@/components/ui/app-select';
import { cn } from '@/lib/utils';
import { findInstrument, instrumentForExpiry, isMonthlyExpiry } from '../../../supabase/functions/_shared/options/instruments';
import { atmStrike, genStrikes } from '../../../supabase/functions/_shared/options/chain';
import { priceLeg, requiredMargin } from '../../../supabase/functions/_shared/options/ledger';
import { analyzeStrategy, buildTemplate, STRATEGY_TEMPLATES, type LegSpec, type PricedLeg, type StrategyTemplate } from '../../../supabase/functions/_shared/options/strategy';
import { fmtExpiry, inr, marketInputs, useFnoAccount, type FnoQuote } from '@/lib/fno/api';
import { useFnoSettings } from '@/lib/fno/config';
import { useGamificationContext } from '@/contexts/GamificationContext';
import { FnoExplainButton, FnoViewGenerator } from './FnoAiInsight';

const fmtMoney = (v: number | null) => v === null ? 'Unlimited' : inr(v, 0);

export default function OptionStrategyBuilder({
  quote,
  expiry,
  initialTemplate = 'Iron Condor',
}: {
  quote: FnoQuote;
  expiry: string;
  initialTemplate?: StrategyTemplate;
}) {
  const baseInst = findInstrument(quote.symbol);
  if (!baseInst) throw new Error('Unsupported instrument.');
  const inst = instrumentForExpiry(baseInst, expiry);
  const atm = atmStrike(quote.spot, inst.strikeStep);
  const [template, setTemplate] = useState<StrategyTemplate | 'Custom'>(initialTemplate);
  const [legs, setLegs] = useState<LegSpec[]>(() => buildTemplate(initialTemplate, atm, inst.strikeStep));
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
  const futureBlocked = hasFuture && !isMonthlyExpiry(inst, expiry);
  const rr = analysis && analysis.maxProfit !== null && analysis.maxLoss ? analysis.maxProfit / analysis.maxLoss : null;

  const pick = (name: StrategyTemplate) => { setTemplate(name); setLegs(buildTemplate(name, atm, inst.strikeStep)); };
  const update = (i: number, patch: Partial<LegSpec>) => { setTemplate('Custom'); setLegs(ls => ls.map((l, j) => j === i ? { ...l, ...patch } : l)); };

  const values = analysis?.curve.map(p => p.expiry) ?? [0];
  const max = Math.max(...values, 0), min = Math.min(...values, 0);
  const zeroOffset = max === min ? 0.5 : max / (max - min);

  const submit = () => account.open.mutate({ symbol: quote.symbol, expiry, legs, strategyName: template === 'Custom' ? 'Custom strategy' : template }, {
    onSuccess: () => {
      toast.success(`${template === 'Custom' ? 'Strategy' : template} added to practice positions`);
      awardXP('FNO_TRADE').catch(() => {}); unlockAchievement('fno_first_trade').catch(() => {});
      if (legs.length > 1) { awardXP('FNO_STRATEGY_ADDED').catch(() => {}); unlockAchievement('fno_first_strategy').catch(() => {}); }
    },
    onError: e => toast.error(e.message),
  });

  const change = quote.prevClose ? ((quote.spot - quote.prevClose) / quote.prevClose) * 100 : null;

  return (
    <div className="grid gap-3 p-3 lg:grid-cols-[360px_minmax(0,1fr)]">
      <div className="glass-card flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-2xl px-4 py-2.5 lg:col-span-2">
        <div className="flex items-baseline gap-2">
          <span className="font-mono text-lg font-semibold tabular-nums">{quote.spot.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          {change !== null && <span className={cn('font-mono text-xs font-medium', change >= 0 ? 'text-gain' : 'text-loss')}>{change >= 0 ? '+' : ''}{change.toFixed(2)}%</span>}
        </div>
        <div className="flex items-center gap-3 text-[11px] text-muted-foreground"><span>ATM <span className="font-semibold text-foreground">{atm}</span></span><span>IV <span className="font-semibold text-foreground">{(quote.iv * 100).toFixed(1)}%</span></span></div>
      </div>
      <aside className="space-y-3 border-t border-border p-3">
        <div><h2 className="mb-2 text-sm font-semibold">Templates</h2><div className="flex flex-wrap gap-1.5">{STRATEGY_TEMPLATES.map(name => <Button variant="ghost" key={name} type="button" onClick={() => pick(name)} aria-pressed={template === name} className={cn('min-h-11 rounded-full border px-3 text-xs transition-colors', template === name ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground hover:text-foreground')}>{name}</Button>)}</div></div>
        <div className="space-y-2">
          <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">Legs · {fmtExpiry(expiry)}</h2><Button variant="ghost" size="sm" className="min-h-11" disabled={legs.length >= 4} onClick={() => { setTemplate('Custom'); setLegs(ls => [...ls, { kind: 'option', optionType: 'CE', strike: atm, side: 'buy', lots: 1 }]); }}><Plus />Add leg</Button></div>
          {legs.map((leg, i) => (
            <div key={i} className="space-y-2 border-b border-border py-2">
              <div className="flex gap-1">
                {(['buy', 'sell'] as const).map(s => <Button key={s} variant="outline" size="sm" aria-pressed={leg.side === s} className={cn('min-h-11 flex-1 rounded-full', leg.side === s && (s === 'buy' ? 'replay-buy' : 'replay-sell'))} onClick={() => update(i, { side: s })}>{s === 'buy' ? 'Buy' : 'Sell'}</Button>)}
                <Button variant="ghost" size="icon" className="min-h-11 min-w-11" aria-label="Remove leg" onClick={() => { setTemplate('Custom'); setLegs(ls => ls.filter((_, j) => j !== i)); }}><Trash2 /></Button>
              </div>
              <div className="grid grid-cols-2 items-center gap-1">
                <AppSelect compact value={leg.kind === 'future' ? 'FUT' : leg.optionType ?? 'CE'} onChange={v => update(i, v === 'FUT' ? { kind: 'future', optionType: undefined, strike: undefined } : { kind: 'option', optionType: v as 'CE' | 'PE', strike: leg.strike ?? atm })} options={[{ value: 'CE', label: 'Call CE' }, { value: 'PE', label: 'Put PE' }, { value: 'FUT', label: 'Future' }]} />
                {leg.kind === 'option' ? <AppSelect compact searchable value={String(leg.strike)} onChange={v => update(i, { strike: Number(v) })} options={strikes.map(k => ({ value: String(k), label: k === atm ? `${k} · ATM` : String(k) }))} /> : <span className="text-center text-xs text-muted-foreground">Spot-linked</span>}
                <div className="col-span-2 flex items-center justify-end"><Button variant="ghost" size="icon" className="min-h-11 min-w-11" aria-label="Fewer lots" onClick={() => update(i, { lots: Math.max(1, leg.lots - 1) })}><Minus /></Button><span className="w-5 text-center font-mono text-sm">{leg.lots}</span><Button variant="ghost" size="icon" className="min-h-11 min-w-11" aria-label="More lots" onClick={() => update(i, { lots: Math.min(50, leg.lots + 1) })}><Plus /></Button></div>
              </div>
              <p className="text-right font-mono text-[11px] text-muted-foreground">@ {priced[i]?.entryPrice.toFixed(2)}</p>
            </div>
          ))}
        </div>
        {aiEnabled && <div className="border-t border-border pt-3"><FnoViewGenerator symbol={quote.symbol} expiry={expiry} onLegs={g => { setTemplate('Custom'); setLegs(g.legs.filter(l => l.kind === 'option' || isMonthlyExpiry(inst, expiry))); }} /></div>}
      </aside>
      <section className="order-first min-w-0 space-y-3 lg:order-none">
        <div className="rounded-lg border-y border-border p-3">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground"><span>Payoff vs {quote.symbol} at expiry</span><span className="flex gap-3"><span><span className="mr-1 inline-block h-2 w-3 rounded bg-primary align-middle" />Expiry</span><span><span className="mr-1 inline-block h-0.5 w-3 bg-muted-foreground align-middle" />Today (T+0)</span></span></div>
          <div className="h-52 sm:h-80">
            {analysis && <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={analysis.curve} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <defs><linearGradient id="fno-payoff" x1="0" y1="0" x2="0" y2="1"><stop offset={zeroOffset} stopColor="hsl(var(--gain))" stopOpacity={0.35} /><stop offset={zeroOffset} stopColor="hsl(var(--loss))" stopOpacity={0.35} /></linearGradient><linearGradient id="fno-payoff-line" x1="0" y1="0" x2="0" y2="1"><stop offset={zeroOffset} stopColor="hsl(var(--gain))" /><stop offset={zeroOffset} stopColor="hsl(var(--loss))" /></linearGradient></defs>
                <XAxis dataKey="price" type="number" domain={['dataMin', 'dataMax']} tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} tickFormatter={v => Math.round(v).toString()} />
                <YAxis width={56} tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} tickFormatter={v => `${(v / 1000).toFixed(0)}k`} />
                <Tooltip contentStyle={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 12, fontSize: 12 }} labelFormatter={v => `${quote.symbol} ${Number(v).toFixed(0)}`} formatter={(v: number, name) => [inr(v, 0), name === 'expiry' ? 'At expiry' : 'Today']} />
                <ReferenceLine y={0} stroke="hsl(var(--border))" />
                <ReferenceLine x={quote.spot} stroke="hsl(var(--primary))" strokeDasharray="4 4" label={{ value: 'Spot', fontSize: 10, fill: 'hsl(var(--primary))', position: 'top' }} />
                <Area type="linear" dataKey="expiry" stroke="url(#fno-payoff-line)" strokeWidth={2} fill="url(#fno-payoff)" isAnimationActive={false} />
                <Line type="monotone" dataKey="now" stroke="hsl(var(--muted-foreground))" strokeDasharray="5 4" dot={false} strokeWidth={1.5} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>}
          </div>
        </div>
        {analysis && <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Metric label="Max profit" value={fmtMoney(analysis.maxProfit)} tone="gain" />
          <Metric label="Max loss" value={analysis.maxLoss === null ? 'Unlimited' : inr(-analysis.maxLoss, 0)} tone="loss" />
          <Metric label="Breakeven" value={analysis.breakevens.length ? analysis.breakevens.map(b => b.toFixed(0)).join(' / ') : '—'} />
          <Metric label={analysis.netPremium >= 0 ? 'Net credit' : 'Net debit'} value={inr(Math.abs(analysis.netPremium), 0)} />
          <Metric label="Margin (est.)" value={inr(margin, 0)} />
          <Metric label="Risk : reward" value={rr === null ? '—' : `1 : ${rr.toFixed(2)}`} />
          <Metric label="Prob. of profit" value={analysis.probabilityOfProfit === null ? '—' : `${(analysis.probabilityOfProfit * 100).toFixed(0)}%`} />
          <Metric label="Net Δ / Θ / ν" value={[analysis.greeks.delta, analysis.greeks.theta, analysis.greeks.vega].map(v => (Math.abs(v) < 0.5 ? 0 : v).toFixed(0)).join(' / ')} />
        </div>}
        <div className="sticky bottom-0 z-20 border-t border-border bg-card flex flex-wrap items-center gap-2 p-3">
          <p className="min-w-0 flex-1 text-[11px] text-muted-foreground">{tradingKill ? 'New practice orders are paused by the admin.' : futureBlocked ? 'Futures legs need a monthly expiry.' : quote.marketOpen ? 'Every leg fills together at the server model price.' : 'Market closed — you can explore payoffs now; orders open 9:15 AM IST.'}</p>
          <Button className="min-h-11 w-full rounded-lg px-4 sm:w-auto" disabled={!legs.length || futureBlocked || !quote.marketOpen || tradingKill || account.open.isPending} onClick={submit}>{account.open.isPending && <Loader2 className="animate-spin" />}Add to practice positions</Button>
        </div>
        {aiEnabled && legs.length > 0 && !futureBlocked && <FnoExplainButton label="Explain this strategy" payload={{ mode: 'strategy', symbol: quote.symbol, expiry, legs }} onExplained={() => { awardXP('FNO_PAYOFF_ANALYZED').catch(() => {}); unlockAchievement('fno_payoff_analyzed').catch(() => {}); }} />}
        <p className="text-[11px] text-muted-foreground">Payoff, probability and greeks are model estimates (Black-Scholes, lognormal). Observations only — not a recommendation.</p>
      </section>
    </div>
  );
}

function Metric({ label, value, tone }: { label: string; value: string; tone?: 'gain' | 'loss' }) {
  return <div className="rounded-lg border-y border-border p-3"><p className="text-[11px] text-muted-foreground">{label}</p><p className={cn('font-mono text-sm font-semibold tabular-nums', tone === 'gain' && 'text-gain', tone === 'loss' && 'text-loss')}>{value}</p></div>;
}
