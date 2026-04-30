import { useState } from 'react';
import DesktopLayout from '@/components/DesktopLayout';
import { Plus, TrendingUp, Zap, ArrowDownCircle, Pause, Play, Trash2, ChevronDown, ChevronUp, Calculator } from 'lucide-react';
import TopBar from '@/components/TopBar';
import { Button } from '@/components/ui/button';
import SipCreateModal from '@/components/SipCreateModal';
import SipReturnCalculator from '@/components/SipReturnCalculator';
import { useSipPlans, useSipTransactions, useToggleSipStatus, useDeleteSip, useSellSipUnits, type SipPlan } from '@/hooks/useSipData';
import { useSipHoldingsLive } from '@/hooks/useSipLivePrices';
import { displayStockSymbol } from '@/lib/displaySymbols';

function formatCompact(n: number) {
  if (Math.abs(n) >= 1e7) return `₹${(n / 1e7).toFixed(2)}Cr`;
  if (Math.abs(n) >= 1e5) return `₹${(n / 1e5).toFixed(2)}L`;
  return `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

const SIP_TYPE_META: Record<string, { icon: any; color: string; label: string }> = {
  fixed: { icon: TrendingUp, color: 'text-primary', label: 'Fixed' },
  smart: { icon: Zap, color: 'text-warning', label: 'Smart' },
  dip: { icon: ArrowDownCircle, color: 'text-gain', label: 'Dip' },
};

function SipCard({ plan, units, onToggle, onDelete }: { plan: SipPlan; units?: number; onToggle: () => void; onDelete: () => void }) {
  const meta = SIP_TYPE_META[plan.sip_type] || SIP_TYPE_META.fixed;
  const Icon = meta.icon;
  const isActive = plan.status === 'active';

  return (
    <div className={`rounded-2xl bg-card/50 border border-border/20 p-4 space-y-3 transition-all ${!isActive ? 'opacity-50' : ''}`}>
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-2.5">
          <div className={`p-2 rounded-xl bg-muted/30`}>
            <Icon className={`w-4 h-4 ${meta.color}`} />
          </div>
          <div>
            <p className="text-sm font-bold text-foreground">{displayStockSymbol(plan.symbol)}</p>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className={`text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-muted/40 ${meta.color}`}>
                {meta.label}
              </span>
              <span className="text-[9px] text-muted-foreground/40 capitalize">{plan.asset_type}</span>
              <span className={`text-[9px] font-semibold px-1.5 py-0.5 rounded-full ${
                plan.risk_level === 'low' ? 'bg-gain/10 text-gain' :
                plan.risk_level === 'high' ? 'bg-loss/10 text-loss' :
                'bg-warning/10 text-warning'
              }`}>
                {plan.risk_level}
              </span>
            </div>
          </div>
        </div>
        <div className="flex gap-1">
          <button onClick={onToggle} className="p-1.5 rounded-lg hover:bg-muted/50 transition-colors">
            {isActive ? <Pause className="w-3.5 h-3.5 text-warning" /> : <Play className="w-3.5 h-3.5 text-gain" />}
          </button>
          <button onClick={onDelete} className="p-1.5 rounded-lg hover:bg-muted/50 transition-colors">
            <Trash2 className="w-3.5 h-3.5 text-loss/60" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-4 gap-2">
        <div>
          <p className="text-[9px] text-muted-foreground/40 uppercase tracking-wider">Budget/mo</p>
          <p className="font-mono text-xs font-bold text-foreground">{formatCompact(plan.monthly_budget)}</p>
        </div>
        <div>
          <p className="text-[9px] text-muted-foreground/40 uppercase tracking-wider">Units</p>
          <p className="font-mono text-xs font-bold text-foreground">
            {units && units > 0 ? units.toLocaleString('en-IN', { maximumFractionDigits: 4 }) : '—'}
          </p>
        </div>
        <div>
          <p className="text-[9px] text-muted-foreground/40 uppercase tracking-wider">Status</p>
          <p className={`text-xs font-semibold ${isActive ? 'text-gain' : 'text-muted-foreground'}`}>
            {isActive ? 'Active' : 'Paused'}
          </p>
        </div>
        <div>
          <p className="text-[9px] text-muted-foreground/40 uppercase tracking-wider">Started</p>
          <p className="text-xs text-muted-foreground font-mono">
            {new Date(plan.start_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
          </p>
        </div>
      </div>
    </div>
  );
}

function HoldingsSummary() {
  const { holdings, totals } = useSipHoldingsLive();
  const [view, setView] = useState<'value' | 'profit'>('value');

  if (!holdings.length) return null;

  const returnPct = totals.invested > 0 ? (totals.pnl / totals.invested) * 100 : 0;

  return (
    <div className="rounded-2xl bg-card/40 p-4 space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-[10px] uppercase tracking-wider text-muted-foreground/50 font-semibold">SIP Holdings</p>
      </div>

      {/* Aggregate */}
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-xl bg-muted/20 p-2.5 space-y-0.5">
          <p className="text-[9px] text-muted-foreground/40 uppercase">Invested</p>
          <p className="font-mono text-sm font-bold text-foreground">{formatCompact(totals.invested)}</p>
        </div>
        <div className="rounded-xl bg-muted/20 p-2.5 space-y-0.5">
          <p className="text-[9px] text-muted-foreground/40 uppercase">Current</p>
          <p className="font-mono text-sm font-bold text-foreground">{formatCompact(totals.currentValue)}</p>
        </div>
        <div className="rounded-xl bg-muted/20 p-2.5 space-y-0.5">
          <p className="text-[9px] text-muted-foreground/40 uppercase">P&L</p>
          <p className={`font-mono text-sm font-bold ${totals.pnl >= 0 ? 'text-gain' : 'text-loss'}`}>
            {totals.pnl >= 0 ? '+' : ''}{formatCompact(totals.pnl)}
          </p>
          <p className={`text-[9px] font-mono ${returnPct >= 0 ? 'text-gain/70' : 'text-loss/70'}`}>
            {returnPct >= 0 ? '+' : ''}{returnPct.toFixed(2)}%
          </p>
        </div>
      </div>

      {/* Toggle */}
      <div className="flex gap-1 bg-background/40 rounded-lg p-0.5">
        <button
          onClick={() => setView('value')}
          className={`flex-1 py-1.5 rounded-md text-[10px] font-semibold transition-all ${
            view === 'value' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground/60'
          }`}
        >
          Units & Value
        </button>
        <button
          onClick={() => setView('profit')}
          className={`flex-1 py-1.5 rounded-md text-[10px] font-semibold transition-all ${
            view === 'profit' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground/60'
          }`}
        >
          Profit / Loss
        </button>
      </div>

      <div className="space-y-1.5">
        {holdings.map(h => (
          <div key={h.id} className="flex items-center justify-between gap-2 py-1.5 border-b border-border/10 last:border-0">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-foreground">{displayStockSymbol(h.symbol)}</p>
              <p className="text-[9px] text-muted-foreground/50 font-mono">
                {h.total_qty.toFixed(4)} units · Avg ₹{h.avg_price.toFixed(2)}
              </p>
            </div>
            <div className="text-right">
              {view === 'value' ? (
                <>
                  <p className="text-xs font-mono font-bold text-foreground">{formatCompact(h.currentValue)}</p>
                  <p className="text-[9px] text-muted-foreground/50 font-mono">Inv {formatCompact(h.total_invested)}</p>
                </>
              ) : (
                <>
                  <p className={`text-xs font-mono font-bold ${h.pnl >= 0 ? 'text-gain' : 'text-loss'}`}>
                    {h.pnl >= 0 ? '+' : ''}{formatCompact(h.pnl)}
                  </p>
                  <p className={`text-[9px] font-mono ${h.pnlPct >= 0 ? 'text-gain/70' : 'text-loss/70'}`}>
                    {h.pnlPct >= 0 ? '+' : ''}{h.pnlPct.toFixed(2)}%
                  </p>
                </>
              )}
            </div>
            <SipSellInline holdingId={h.id} quantity={h.total_qty} price={h.currentPrice} />
          </div>
        ))}
      </div>
    </div>
  );
}

function SipSellInline({ holdingId, quantity, price }: { holdingId: string; quantity: number; price: number }) {
  const sellSipUnits = useSellSipUnits();
  const [confirming, setConfirming] = useState(false);

  if (!(quantity > 0)) return null;

  if (confirming) {
    return (
      <div className="flex items-center gap-1">
        <button
          onClick={() => { sellSipUnits.mutate({ holdingId, quantity, price }); setConfirming(false); }}
          disabled={sellSipUnits.isPending}
          className="px-2 py-1 rounded-lg bg-loss/15 text-[9px] font-bold text-loss active:scale-90 transition-all"
        >
          {sellSipUnits.isPending ? 'Selling…' : 'Confirm'}
        </button>
        <button
          onClick={() => setConfirming(false)}
          className="px-2 py-1 rounded-lg bg-muted/30 text-[9px] font-bold text-muted-foreground active:scale-90 transition-all"
        >
          Cancel
        </button>
      </div>
    );
  }

  return (
    <button
      onClick={() => setConfirming(true)}
      className="px-2.5 py-1.5 rounded-lg bg-loss/10 active:bg-loss/20 active:scale-90 transition-all text-[10px] font-bold text-loss/80"
    >
      Sell All
    </button>
  );
}

function RecentTransactions() {
  const { data: txns } = useSipTransactions();
  const [expanded, setExpanded] = useState(false);

  if (!txns?.length) return null;

  const shown = expanded ? txns : txns.slice(0, 5);

  return (
    <div className="rounded-2xl bg-card/40 p-4 space-y-3">
      <button
        onClick={() => setExpanded(e => !e)}
        className="w-full flex items-center justify-between"
      >
        <p className="text-[10px] uppercase tracking-wider text-muted-foreground/50 font-semibold">
          Recent SIP Actions
        </p>
        {txns.length > 5 && (expanded ? <ChevronUp className="w-3.5 h-3.5 text-muted-foreground/40" /> : <ChevronDown className="w-3.5 h-3.5 text-muted-foreground/40" />)}
      </button>
      <div className="space-y-1.5">
        {shown.map(tx => (
          <div key={tx.id} className="flex items-center justify-between py-1.5 border-b border-border/10 last:border-0">
            <div className="flex items-center gap-2">
              <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${
                tx.action === 'buy' ? 'bg-gain/10 text-gain' : 'bg-muted/30 text-muted-foreground/60'
              }`}>
                {tx.action.toUpperCase()}
              </span>
              <div>
                <p className="text-xs font-semibold text-foreground">{displayStockSymbol(tx.symbol)}</p>
                <p className="text-[9px] text-muted-foreground/40">{tx.reason?.substring(0, 40)}</p>
              </div>
            </div>
            <div className="text-right">
              {tx.action === 'buy' && (
                <p className="text-xs font-mono font-bold text-foreground">{formatCompact(tx.total)}</p>
              )}
              <p className="text-[9px] text-muted-foreground/40">
                {new Date(tx.executed_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
              </p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function SipPage() {
  const [createOpen, setCreateOpen] = useState(false);
  const [showCalc, setShowCalc] = useState(false);
  const { data: plans, isLoading } = useSipPlans();
  const { holdings: sipHoldings = [] } = useSipHoldingsLive();
  const toggleStatus = useToggleSipStatus();
  const deleteSip = useDeleteSip();

  const unitsBySymbol = sipHoldings.reduce<Record<string, number>>((acc, h) => {
    acc[`${h.asset_type}:${h.symbol}`] = (acc[`${h.asset_type}:${h.symbol}`] || 0) + h.total_qty;
    return acc;
  }, {});

  const activePlans = plans?.filter(p => p.status === 'active') || [];
  const pausedPlans = plans?.filter(p => p.status !== 'active') || [];

  return (
    <DesktopLayout>
    <div className="flex h-[calc(100dvh-1.75rem)] max-h-[calc(100dvh-1.75rem)] min-h-0 flex-col overflow-hidden overscroll-none">
      <div className="md:hidden"><TopBar /></div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pt-3 pb-[calc(5rem+env(safe-area-inset-bottom,0px))] space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-lg font-bold text-foreground">SIP Planner</h1>
            <p className="text-[10px] text-muted-foreground/50">Systematic Investment Simulation</p>
          </div>
          <div className="flex gap-2">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setShowCalc(c => !c)}
              className="h-9 w-9 rounded-xl"
            >
              <Calculator className={`w-4 h-4 ${showCalc ? 'text-primary' : 'text-muted-foreground'}`} />
            </Button>
            <Button
              onClick={() => setCreateOpen(true)}
              size="sm"
              className="h-9 rounded-xl text-xs font-bold gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" /> New SIP
            </Button>
          </div>
        </div>

        {/* Calculator */}
        {showCalc && <SipReturnCalculator />}

        {/* Active Plans */}
        {activePlans.length > 0 && (
          <div className="space-y-2">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground/50 font-semibold px-1">
              Active SIPs ({activePlans.length})
            </p>
            {activePlans.map(p => (
              <SipCard
                key={p.id}
                plan={p}
                units={unitsBySymbol[`${p.asset_type}:${p.symbol}`]}
                onToggle={() => toggleStatus.mutate({ id: p.id, status: 'paused' })}
                onDelete={() => deleteSip.mutate(p.id)}
              />
            ))}
          </div>
        )}

        {/* Paused Plans */}
        {pausedPlans.length > 0 && (
          <div className="space-y-2">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground/50 font-semibold px-1">
              Paused ({pausedPlans.length})
            </p>
            {pausedPlans.map(p => (
              <SipCard
                key={p.id}
                plan={p}
                units={unitsBySymbol[`${p.asset_type}:${p.symbol}`]}
                onToggle={() => toggleStatus.mutate({ id: p.id, status: 'active' })}
                onDelete={() => deleteSip.mutate(p.id)}
              />
            ))}
          </div>
        )}

        {/* Empty State */}
        {!isLoading && !plans?.length && !showCalc && (
          <div className="flex flex-col items-center justify-center py-16 space-y-4">
            <div className="p-4 rounded-2xl bg-primary/5">
              <TrendingUp className="w-8 h-8 text-primary/40" />
            </div>
            <div className="text-center space-y-1">
              <p className="text-sm font-semibold text-foreground/70">No SIPs yet</p>
              <p className="text-xs text-muted-foreground/50 max-w-[240px]">
                Create a Systematic Investment Plan to simulate smart, disciplined investing
              </p>
            </div>
            <Button onClick={() => setCreateOpen(true)} size="sm" className="rounded-xl text-xs font-bold gap-1.5">
              <Plus className="w-3.5 h-3.5" /> Create First SIP
            </Button>
          </div>
        )}

        {/* Holdings */}
        <HoldingsSummary />

        {/* Transactions */}
        <RecentTransactions />

        {/* Disclaimer */}
        <p className="text-[9px] text-muted-foreground/30 text-center pb-2">
          Virtual simulation only • Not financial advice • No real money involved
        </p>
      </div>

      <SipCreateModal open={createOpen} onClose={() => setCreateOpen(false)} allowSymbolInput />
    </div>
    </DesktopLayout>
  );
}
