import { Button } from '@/components/ui/button';
import { exactReplayBar } from '../../../supabase/functions/_shared/replay/engine';
import type { ReplayContract, ReplayDataset } from '../../../supabase/functions/_shared/replay/types';

export default function ReplayOptionChain({ dataset, contract, timestamp, onSelect }: { dataset: ReplayDataset; contract: ReplayContract; timestamp: number; onSelect: (id: string) => void }) {
  const options = dataset.contracts.filter(item => item.kind === 'options' && item.underlying === contract.underlying && item.expiry === contract.expiry);
  const strikes = [...new Set(options.map(item => Number(item.strike)))].sort((a, b) => a - b);
  // Spot per underlying = the near-expiry future for THIS underlying at the current replay bar
  // (sample futures track the underlying spot). Works for every underlying, not just NIFTY.
  const nearFuture = dataset.contracts
    .filter(item => item.kind === 'futures' && item.underlying === contract.underlying)
    .sort((a, b) => a.expiry.localeCompare(b.expiry))[0];
  const spot = nearFuture ? exactReplayBar(nearFuture, timestamp)?.close : undefined;
  const atm = spot === undefined ? undefined : strikes.reduce((best, strike) => Math.abs(strike - spot) < Math.abs(best - spot) ? strike : best, strikes[0]);
  return <div className="border-y border-border py-3">
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-semibold">Option chain</h2><span className="text-xs text-muted-foreground">Underlying reference: {spot === undefined ? 'Unavailable' : `₹${spot.toFixed(2)}`}</span></div>
    <div className="grid grid-cols-3 text-center text-xs text-muted-foreground"><span>Call premium</span><span>Strike</span><span>Put premium</span></div>
    {strikes.map(strike => <div key={strike} className={`grid grid-cols-3 items-center border-t border-border/50 text-center ${atm === strike ? 'bg-primary/10' : ''}`}>
      {(['CE', 'STRIKE', 'PE'] as const).map(type => {
        if (type === 'STRIKE') return <div key={type} className="py-2 text-sm font-medium tabular-nums">{strike}{atm === strike && <span className="block text-[10px] text-primary">ATM</span>}</div>;
        const item = options.find(option => option.strike === strike && option.optionType === type);
        const bar = item ? exactReplayBar(item, timestamp) : undefined;
        const itm = spot !== undefined && (type === 'CE' ? strike < spot : strike > spot);
        return <Button key={type} variant={item?.id === contract.id ? 'secondary' : 'ghost'} className={`h-auto min-h-11 flex-col gap-0 tabular-nums ${itm ? 'text-primary' : ''}`} disabled={!item || !bar} onClick={() => { if (item) onSelect(item.id); }} aria-label={`${strike} ${type}`}><span>{bar ? bar.close.toFixed(2) : '—'}</span>{spot !== undefined && <span className="text-[9px]">{itm ? 'ITM' : 'OTM'}</span>}</Button>;
      })}
    </div>)}
    <p className="mt-2 text-[10px] text-muted-foreground">Premiums are Black-Scholes model estimates · OI · IV · Bid / Ask: unavailable</p>
  </div>;
}