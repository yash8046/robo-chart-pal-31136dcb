// The F&O search: field and result list. Explore opens a result; the basket adds it with B or S.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Search, Star, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { ContractLogo } from '@/components/fno/ContractLogo';
import { fmtExpiry } from '@/lib/fno/api';
import { daysToExpiry, type FnoContractItem } from '@/lib/fno/explore';
import type { FnoSearchItem } from '@/lib/fno/contractSearch';
import { useFnoSearch } from '@/hooks/useFnoSearch';
import { useWatchlist } from '@/hooks/useWatchlist';
import type { FnoInstrument } from '../../../supabase/functions/_shared/options/instruments';

const KIND: Record<FnoInstrument['kind'], string> = { index: 'Index', stock: 'Stock', commodity: 'Commodity' };

export function searchItemName(i: Pick<FnoSearchItem, 'symbol' | 'type' | 'strike' | 'expiry' | 'instrument'>): string {
  if (i.type === 'IDX') return i.instrument.name;
  const date = i.expiry ? fmtExpiry(i.expiry) : '';
  return i.type === 'FUT' ? `${i.symbol} ${date} Fut` : `${i.symbol} ${date} ${i.strike} ${i.type === 'CE' ? 'Call' : 'Put'}`;
}
function detail(i: FnoSearchItem): string {
  if (i.type === 'IDX') return `${i.symbol} · ${KIND[i.instrument.kind]}`;
  const days = i.expiry ? daysToExpiry(i.expiry) : 0;
  return `${i.instrument.exchange} ${i.type === 'FUT' ? 'future' : 'option'} · ${days <= 0 ? 'expires today' : days === 1 ? '1 day left' : `${days} days left`}`;
}
/** The price is there when the row came from the chain; otherwise the sheet that opens reads it. */
export const asContract = ({ key, symbol, type, strike, expiry, contractId, ltp = 0, changePct = null }: FnoSearchItem): FnoContractItem => ({ key, symbol, type, strike, expiry, contractId, ltp, changePct });

export function FnoSearchList({ query, instruments, onPick, action, only, quiet }: {
  query: string; instruments: readonly FnoInstrument[];
  /** Left out where only the buttons of a row act. */
  onPick?: (item: FnoSearchItem) => void;
  action: (item: FnoSearchItem) => ReactNode;
  /** Hides rows that cannot be used here, e.g. an index in a basket. */
  only?: (item: FnoSearchItem) => boolean;
  /** Something else was found above, so an empty list needs no message. */
  quiet?: boolean;
}) {
  const { items, loading, failed, retry } = useFnoSearch(query, instruments);
  const shown = only ? items.filter(only) : items;
  if (!query.trim()) return null;
  return (
    <>
      <ul className="divide-y divide-border/40">
        {shown.map(i => {
          const text = <><ContractLogo symbol={i.symbol} type={i.type} /><span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-semibold text-foreground">{searchItemName(i)}</span><span className="block truncate text-[11px] text-muted-foreground">{detail(i)}</span></span></>;
          return (
            <li key={i.key} className="flex items-center pr-1.5">
              {onPick
                ? <button type="button" onClick={() => onPick(i)} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 px-4 text-left active:bg-muted/30">{text}</button>
                : <div className="flex min-h-14 min-w-0 flex-1 items-center gap-3 px-4">{text}</div>}
              {action(i)}
            </li>
          );
        })}
      </ul>
      {loading && <div role="status" aria-label="Loading contracts" className="space-y-3 px-4 py-3.5">{[0, 1, 2].map(n => <div key={n} className="flex items-center gap-3"><Skeleton className="h-8 w-8 rounded-full" /><div className="flex-1 space-y-1.5"><Skeleton className="h-3 w-40" /><Skeleton className="h-2.5 w-24" /></div></div>)}</div>}
      {failed && <div className="flex items-center justify-between gap-3 px-4 py-3 text-[12px] text-warning"><span>Contracts could not be loaded.</span><Button variant="outline" size="sm" className="min-h-9 rounded-full" onClick={retry}>Try again</Button></div>}
      {!shown.length && !loading && !failed && !quiet && <p className="px-4 py-6 text-center text-[13px] text-muted-foreground">No F&amp;O contract matches “{query.trim()}”.</p>}
    </>
  );
}

export function WatchButton({ item, name }: { item: FnoContractItem; name: string }) {
  const { has, toggle } = useWatchlist('fno');
  const on = has(item.key);
  return (
    <button type="button" aria-pressed={on} aria-label={`${on ? 'Remove' : 'Add'} ${name} ${on ? 'from' : 'to'} watchlist`} onClick={() => void toggle(item)} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted-foreground active:scale-95">
      <Star className={cn('h-4 w-4', on && 'fill-primary text-primary')} />
    </button>
  );
}

export default function FnoSearch({ instruments, onPick }: { instruments: readonly FnoInstrument[]; onPick: (contract: FnoContractItem) => void }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  return (
    <div ref={box} className="relative" onKeyDown={e => { if (e.key === 'Escape') { setOpen(false); field.current?.blur(); } }}>
      <div className={cn('flex items-center gap-2.5 glass-surface rounded-2xl px-4 py-3 transition-all', open && 'border-primary/30 bg-card/60')}>
        <Search className="h-4 w-4 shrink-0 text-muted-foreground/60" aria-hidden />
        <input ref={field} type="text" inputMode="search" autoComplete="off" autoCorrect="off" spellCheck={false} aria-label="Search F&O contracts" placeholder="Search NIFTY, GOLD or NIFTY 25500 CE"
          value={query} onChange={e => { setQuery(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
          className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/50" />
        {query && <button type="button" aria-label="Clear search" onClick={() => { setQuery(''); field.current?.focus(); }} className="-my-2 -mr-2 grid h-9 w-9 place-items-center text-muted-foreground"><X className="h-4 w-4" /></button>}
      </div>
      {open && query.trim() && (
        <div className="absolute inset-x-0 top-full z-50 mt-1 max-h-[min(60dvh,460px)] overflow-y-auto overscroll-contain rounded-2xl border border-border/60 bg-card shadow-2xl">
          <FnoSearchList query={query} instruments={instruments} onPick={i => { setOpen(false); field.current?.blur(); onPick(asContract(i)); }}
            action={i => (i.type === 'IDX' && i.instrument.kind !== 'index' ? null : <WatchButton item={asContract(i)} name={searchItemName(i)} />)} />
        </div>
      )}
    </div>
  );
}
