import { useEffect } from 'react';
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
    <DialogHeader><DialogTitle>Replay Positions</DialogTitle></DialogHeader>
    <div className="grid grid-cols-2 gap-4 border-b border-border pb-4 sm:grid-cols-3">
      {[['Realized P&L', replayMoney(stats.realized)], ['Completed trades', stats.completed], ['Win rate', `${stats.winRate.toFixed(1)}%`], ['Wins / Losses', `${stats.wins} / ${stats.losses}`], ['Average hold', `${Math.round(stats.averageHoldingSeconds / 60)} min`], ['Available cash', replayMoney(ledger.cash)]].map(([title, value]) => <div key={title}><div className="text-xs text-muted-foreground">{title}</div><div className="font-semibold tabular-nums">{value}</div></div>)}
    </div>
    <h3 className="font-semibold">Open positions ({ledger.positions.length})</h3>
    {ledger.positions.length === 0 && <p className="text-sm text-muted-foreground">No open replay positions.</p>}
    {ledger.positions.map(position => {
      const pnl = replayUnrealized(position, dataset, timestamp);
      return <div key={position.id} className="space-y-2 rounded-lg border border-border p-3"><div className="break-words text-sm font-medium">{position.symbol}</div><div className="flex flex-wrap items-center justify-between gap-2 text-sm"><span>{position.side === 'buy' ? 'Buy' : 'Sell'} · {position.lots} lots · {position.quantity} units</span><span className={pnl !== null && pnl < 0 ? 'text-loss' : 'text-gain'}>{pnl === null ? 'Price unavailable' : replayMoney(pnl)}</span></div><div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground"><span>Entry {replayMoney(position.entry)} · {replayTime(position.entryTime)}</span><Button variant="outline" size="sm" className="min-h-11" disabled={busy || pnl === null} onClick={() => onExit(position)}>Close position</Button></div></div>;
    })}
    <h3 className="font-semibold">Closed trades ({ledger.trades.length})</h3>
    {ledger.trades.length === 0 && <p className="text-sm text-muted-foreground">No completed replay trades.</p>}
    {[...ledger.trades].reverse().map(trade => <div key={trade.id} className="space-y-2 rounded-lg border border-border p-3"><div className="flex flex-wrap justify-between gap-2"><span className="text-sm font-medium">{trade.symbol}</span><span className={trade.netPnl < 0 ? 'text-loss' : 'text-gain'}>{replayMoney(trade.netPnl)}</span></div><div className="text-xs text-muted-foreground">{trade.side === 'buy' ? 'Buy' : 'Sell'} · {trade.lots} lots · {trade.quantity} units · {(trade.exit - trade.entry).toFixed(2)} points</div><div className="grid grid-cols-2 gap-2 text-xs"><span>Entry {replayMoney(trade.entry)}<br />{replayTime(trade.entryTime)}</span><span>Exit {replayMoney(trade.exit)}<br />{replayTime(trade.exitTime)}</span></div><div className="text-xs text-muted-foreground">Hold {(trade.exitTime - trade.entryTime) / 60} min · Fees {replayMoney(trade.entryFee + trade.exitFee)}</div></div>)}
  </DialogContent></Dialog>;
}