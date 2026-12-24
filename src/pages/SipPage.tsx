import { formatCompactINR as formatCompact } from '@/lib/exchangeRate';
import { useState } from 'react';
import DesktopLayout from '@/components/DesktopLayout';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Plus, TrendingUp, Zap, ArrowDownCircle, Pause, Play, Trash2, ChevronDown, ChevronUp, Calculator } from 'lucide-react';
import TopBar from '@/components/TopBar';
import { Button } from '@/components/ui/button';
import SipCreateModal from '@/components/SipCreateModal';
import SipReturnCalculator from '@/components/SipReturnCalculator';
import { useSipPlans, useSipTransactions, useToggleSipStatus, useDeleteSip, type SipPlan } from '@/hooks/useSipData';
import { displayStockSymbol } from '@/lib/displaySymbols';
import { detectSipStockMarket, formatSipExecutionLabel } from '@/lib/sipSchedule';
import { useUserRegion } from '@/hooks/useUserRegion';

const SIP_TYPE_META: Record<string, { icon: any; color: string; label: string }> = {
  fixed: { icon: TrendingUp, color: 'text-primary', label: 'Fixed' },
  smart: { icon: Zap, color: 'text-warning', label: 'Smart' },
  dip: { icon: ArrowDownCircle, color: 'text-gain', label: 'Dip' },
};

function SipCard({ plan, onToggle, onDelete, userTimeZone }: { plan: SipPlan; onToggle: () => void; onDelete: () => void; userTimeZone: string }) {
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
              <span className="text-[10px] text-muted-foreground/40 capitalize">{plan.asset_type}</span>
            </div>
          </div>
        </div>
        <div className="flex gap-1">
          <button aria-label={isActive ? 'Pause SIP' : 'Resume SIP'} onClick={onToggle} className="p-1.5 rounded-lg hover:bg-muted/50 transition-colors">
            {isActive ? <Pause className="w-3.5 h-3.5 text-warning" /> : <Play className="w-3.5 h-3.5 text-gain" />}
          </button>
          <button aria-label="Delete SIP" onClick={onDelete} className="p-1.5 rounded-lg hover:bg-muted/50 transition-colors">
            <Trash2 className="w-3.5 h-3.5 text-loss/60" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <p className="text-[10px] text-muted-foreground/40 uppercase tracking-wider">Budget/mo</p>
          <p className="font-mono text-xs font-bold text-foreground">{formatCompact(plan.monthly_budget)}</p>
        </div>
        <div>
          <p className="text-[10px] text-muted-foreground/40 uppercase tracking-wider">Next execution</p>
          <p className={`text-xs font-semibold font-mono ${isActive ? 'text-primary' : 'text-muted-foreground'}`}>
            {isActive && plan.next_run_at
              ? (() => {
                  const region = plan.asset_type === 'crypto'
                    ? 'CRYPTO'
                    : detectSipStockMarket(plan.symbol, undefined, plan.strategy?.includes('market:US') ? 'US' : 'IN');
                  // Show local time only — no parenthesised market-zone (ET/IST) suffix.
                  return formatSipExecutionLabel(new Date(plan.next_run_at), region, userTimeZone, { includeUserTime: false, primaryZone: 'user' });
                })()
              : isActive ? 'Scheduling…' : '—'}
          </p>
        </div>
        <div>
          <p className="text-[10px] text-muted-foreground/40 uppercase tracking-wider">Status</p>
          <p className={`text-xs font-semibold ${isActive ? 'text-gain' : 'text-muted-foreground'}`}>
            {isActive ? 'Active' : 'Paused'}
          </p>
        </div>
        <div>
          <p className="text-[10px] text-muted-foreground/40 uppercase tracking-wider">Started</p>
          <p className="text-xs text-muted-foreground font-mono">
            {(() => {
              const isUs = plan.asset_type !== 'crypto' && plan.strategy?.includes('market:US');
              const locale = isUs ? 'en-US' : 'en-IN';
              const [year, month, day] = String(plan.start_date).slice(0, 10).split('-').map(Number);
              if (!year || !month || !day) return '—';
              return new Date(Date.UTC(year, month - 1, day, 12)).toLocaleDateString(locale, { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
            })()}
          </p>
        </div>
      </div>

    </div>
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
        aria-expanded={expanded}
        className="flex min-h-8 w-full items-center justify-between"
      >
        <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
          Recent SIP Actions
        </p>
        {txns.length > 5 && (expanded ? <ChevronUp className="w-3.5 h-3.5 text-muted-foreground/40" /> : <ChevronDown className="w-3.5 h-3.5 text-muted-foreground/40" />)}
      </button>
      <div className="space-y-1.5">
        {shown.map(tx => (
          <div key={tx.id} className="flex items-center justify-between py-1.5 border-b border-border/10 last:border-0">
            <div className="flex items-center gap-2">
              <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                tx.action === 'buy' ? 'bg-gain/10 text-gain' : 'bg-muted/30 text-muted-foreground/60'
              }`}>
                {tx.action.toUpperCase()}
              </span>
              <div>
                <p className="text-xs font-semibold text-foreground">{displayStockSymbol(tx.symbol)}</p>
                <p className="text-[10px] text-muted-foreground/40">{tx.reason?.substring(0, 40)}</p>
              </div>
            </div>
            <div className="text-right">
              {tx.action === 'buy' && (
                <p className="text-xs font-mono font-bold text-foreground">{formatCompact(tx.total)}</p>
              )}
              <p className="text-[10px] text-muted-foreground/40">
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
  const { data: plans, isLoading, isError, refetch } = useSipPlans();
  const toggleStatus = useToggleSipStatus();
  const deleteSip = useDeleteSip();
  const { notification_timezone } = useUserRegion();
  const userTimeZone = notification_timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;

  const activePlans = plans?.filter(p => p.status === 'active') || [];
  const pausedPlans = plans?.filter(p => p.status !== 'active') || [];
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  return (
    <DesktopLayout>
    <div className="flex h-[calc(100dvh-1.75rem)] max-h-[calc(100dvh-1.75rem)] min-h-0 flex-col overflow-hidden overscroll-none">
      <div className="md:hidden"><TopBar /></div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pt-3 pb-[calc(5rem+env(safe-area-inset-bottom,0px))] space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-lg font-bold text-foreground">SIP Planner</h1>
            <p className="text-[10px] text-muted-foreground/50">Systematic Investment Plan</p>
          </div>
          <div className="flex gap-2">
            <Button aria-label={showCalc ? 'Hide return calculator' : 'Return calculator'}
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
                userTimeZone={userTimeZone}
                onToggle={() => toggleStatus.mutate({ id: p.id, status: 'paused' })}
                onDelete={() => setConfirmDeleteId(p.id)}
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
                userTimeZone={userTimeZone}
                onToggle={() => toggleStatus.mutate({ id: p.id, status: 'active' })}
                onDelete={() => setConfirmDeleteId(p.id)}
              />
            ))}
          </div>
        )}

        {/* Empty State */}
        {isError && !plans && (
          <div role="alert" className="flex flex-col items-center gap-3 py-16 text-center">
            <p className="text-sm text-muted-foreground">Your SIPs could not be loaded.</p>
            <Button variant="outline" size="sm" onClick={() => refetch()}>Try again</Button>
          </div>
        )}
        {!isLoading && !isError && !plans?.length && !showCalc && (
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


        {/* Transactions */}
        <RecentTransactions />

        {/* Disclaimer */}
        <p className="text-[10px] text-muted-foreground/30 text-center pb-2">
          Virtual money • Not financial advice • No real money involved
        </p>
      </div>

      <SipCreateModal open={createOpen} onClose={() => setCreateOpen(false)} allowSymbolInput />

      <AlertDialog open={!!confirmDeleteId} onOpenChange={(o) => !o && setConfirmDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this SIP plan?</AlertDialogTitle>
            <AlertDialogDescription>
              Deleting only stops future investments. The units already bought through this SIP stay in your portfolio — your invested money is <span className="font-semibold text-foreground">not refunded automatically</span>.
              <br /><br />
              To get cash back, go to <span className="font-semibold text-foreground">Portfolio → SIP Holdings</span> and sell those units at the current market price.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirmDeleteId) deleteSip.mutate(confirmDeleteId);
                setConfirmDeleteId(null);
              }}
            >
              Delete plan
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
    </DesktopLayout>
  );
}
