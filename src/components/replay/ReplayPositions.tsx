import { useEffect } from 'react';
import { ArrowDown, ArrowRight, ArrowUp, CheckCircle2, Clock, Layers } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { replayStatistics, replayUnrealized } from '../../../supabase/functions/_shared/replay/engine';
import type { ReplayDataset, ReplayLedger, ReplayPosition } from '../../../supabase/functions/_shared/replay/types';

export const replayMoney = (value: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(value);
export const replayTime = (time: number) => new Date(time * 1000).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });

export default function ReplayPositions({ open, onClose, ledger, dataset, timestamp, onExit, busy }: { open: boolean; onClose: () => void; ledger: ReplayLedger; dataset: ReplayDataset; timestamp: number; onExit: (position: ReplayPosition) => void; busy: boolean }) {
  useEffect(() => {
    if (!open) return;
    document.body.classList.add('sheet-open');
    return () => document.body.classList.remove('sheet-open');
  }, [open]);
  const stats = replayStatistics(ledger);
  return <Dialog open={open} onOpenChange={value => { if (!value) onClose(); }}><DialogContent className="replay-positions-sheet replay-glass max-h-[85dvh] overflow-y-auto sm:max-w-xl" data-native-ad-blocker>
    <DialogHeader className="sticky -top-6 z-10 border-b border-border bg-card py-3"><DialogTitle>Replay Positions</DialogTitle></DialogHeader>
    <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-4">
      <div className="flex items-center gap-3 border-b border-border pb-3"><CheckCircle2 className={cn('h-6 w-6 shrink-0', stats.realized < 0 ? 'text-loss' : 'text-gain')} /><div className="min-w-0 flex-1"><p className="text-sm font-semibold">Realized P&L</p><p className="text-xs text-muted-foreground">{stats.completed} trade{stats.completed === 1 ? '' : 's'}</p></div><p className={cn('text-lg font-semibold tabular-nums', stats.realized < 0 ? 'text-loss' : 'text-gain')}>{replayMoney(stats.realized)}</p></div>
      <div className="grid grid-cols-3 gap-2 text-center"><div><p className="text-[11px] text-muted-foreground">Win rate</p><p className="text-lg font-semibold">{stats.winRate.toFixed(1)}%</p></div><div><p className="text-lg font-semibold text-gain">{stats.wins}</p><p className="text-[11px] text-muted-foreground">Wins</p></div><div><p className="text-lg font-semibold text-loss">{stats.losses}</p><p className="text-[11px] text-muted-foreground">Losses</p></div></div>
      <p className="flex items-center justify-center gap-1 text-xs text-muted-foreground"><Clock className="h-3.5 w-3.5" />Average hold {Math.round(stats.averageHoldingSeconds / 60)} min</p>
    </div>
    <h3 className="font-semibold">Open positions ({ledger.positions.length})</h3>
    {ledger.positions.length === 0 && <p className="text-sm text-muted-foreground">No open replay positions.</p>}
    {ledger.positions.map(position => {
      const pnl = replayUnrealized(position, dataset, timestamp);
      return <div key={position.id} className="space-y-3 rounded-lg border border-border p-3"><div className="flex items-center gap-2">{position.side === 'buy' ? <ArrowUp className="h-5 w-5 shrink-0 text-gain" /> : <ArrowDown className="h-5 w-5 shrink-0 text-loss" />}<div className="min-w-0"><p className="break-words text-sm font-semibold">{position.symbol}</p><p className="text-[11px] text-muted-foreground">{position.side === 'buy' ? 'Buy' : 'Sell'} · {position.lots} lot{position.lots === 1 ? '' : 's'} · {position.quantity} units</p></div></div><p className={cn('rounded-md py-2 text-center text-lg font-semibold tabular-nums', pnl !== null && pnl < 0 ? 'bg-loss/10 text-loss' : 'bg-gain/10 text-gain')}>{pnl === null ? 'Price unavailable' : replayMoney(pnl)}</p><div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground"><span>Entry {replayMoney(position.entry)}<br />{replayTime(position.entryTime)}</span><Button variant="outline" size="sm" className="min-h-11" disabled={busy || pnl === null} onClick={() => onExit(position)}>Close position</Button></div></div>;
    })}
    <h3 className="font-semibold">Closed trades ({ledger.trades.length})</h3>
    {ledger.trades.length === 0 && <p className="text-sm text-muted-foreground">No completed replay trades.</p>}
    {[...ledger.trades].reverse().map(trade => <div key={trade.id} className="space-y-3 rounded-lg border border-border p-3"><div className="flex items-center gap-2">{trade.side === 'buy' ? <ArrowUp className="h-5 w-5 text-gain" /> : <ArrowDown className="h-5 w-5 text-loss" />}<div className="min-w-0"><p className="break-words text-sm font-semibold">{trade.symbol}</p><p className="text-xs text-muted-foreground">{trade.side === 'buy' ? 'Buy' : 'Sell'} · {trade.quantity} units</p></div></div><p className={cn('rounded-md py-2 text-center text-lg font-semibold', trade.netPnl < 0 ? 'bg-loss/10 text-loss' : 'bg-gain/10 text-gain')}>{replayMoney(trade.netPnl)}</p><div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 border-y border-border py-3 text-center text-xs"><div><p className="text-muted-foreground">Entry</p><p className="font-semibold">{replayMoney(trade.entry)}</p><p className="text-[10px] text-muted-foreground">{replayTime(trade.entryTime)}</p></div><ArrowRight className="h-4 w-4 text-muted-foreground" /><div><p className="text-muted-foreground">Exit</p><p className="font-semibold">{replayMoney(trade.exit)}</p><p className="text-[10px] text-muted-foreground">{replayTime(trade.exitTime)}</p></div></div><div className="flex flex-wrap justify-center gap-3 text-[11px] text-muted-foreground"><span className="flex items-center gap-1"><Clock className="h-3 w-3" />{Math.round((trade.exitTime - trade.entryTime) / 60)} min</span><span className="flex items-center gap-1"><Layers className="h-3 w-3" />{trade.lots} lot{trade.lots === 1 ? '' : 's'}</span><span>Fees {replayMoney(trade.entryFee + trade.exitFee)}</span></div></div>)}
  </DialogContent></Dialog>;
}