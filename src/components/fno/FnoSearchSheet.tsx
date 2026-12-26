// The search as a sheet, for the chart and the option chain. Typing searches listed contracts; an empty
// field shows the instruments by group, with the ones opened last and the favourites.
import { useEffect, useMemo, useState } from 'react';
import { Search, Star, X } from 'lucide-react';
import { InstrumentLogo } from '@/components/fno/ContractLogo';
import { asContract, FnoSearchList, searchItemName, WatchButton } from '@/components/fno/FnoSearch';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { favouriteSymbols, listSymbols, recentSymbols, rememberSymbol, SYMBOL_FILTERS, toggleFavouriteSymbol, type SymbolFilter } from '@/lib/fno/chainSymbols';
import type { FnoContractItem } from '@/lib/fno/explore';
import type { FnoInstrument } from '../../../supabase/functions/_shared/options/instruments';

export default function FnoSearchSheet({ open, onOpenChange, instruments, symbol, onSymbol, onContract }: {
  open: boolean; onOpenChange: (open: boolean) => void;
  instruments: readonly FnoInstrument[]; symbol: string;
  onSymbol: (symbol: string) => void; onContract: (contract: FnoContractItem) => void;
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<SymbolFilter>('all');
  const [favourites, setFavourites] = useState<string[]>([]);
  const [recents, setRecents] = useState<string[]>([]);
  useEffect(() => {
    if (!open) return;
    setQuery(''); setFilter('all'); setFavourites(favouriteSymbols()); setRecents(recentSymbols());
  }, [open]);
  const listed = useMemo(() => (open ? listSymbols(instruments, { filter, favourites, recents }) : []), [open, instruments, filter, favourites, recents]);
  const pickSymbol = (next: string) => { rememberSymbol(next); onSymbol(next); onOpenChange(false); };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      {/* Focus the sheet itself: focusing the search box opened the keyboard over half of the list. */}
      <SheetContent side="bottom" onOpenAutoFocus={e => { e.preventDefault(); (e.currentTarget as HTMLElement).focus(); }} className="z-[220] flex h-[82dvh] flex-col gap-0 rounded-t-[28px] border-t border-border/50 bg-background p-0 outline-none sm:mx-auto sm:max-w-lg">
        <SheetHeader className="px-5 pb-3 pt-5 text-left">
          <SheetTitle className="text-lg">Search F&amp;O</SheetTitle>
          <SheetDescription className="sr-only">Search an index, stock, commodity or a single contract.</SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-2">
          <label className="flex min-h-12 items-center gap-2 rounded-2xl bg-foreground/[0.07] px-4">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            <input value={query} onChange={e => setQuery(e.target.value)} placeholder="NIFTY, GOLD or NIFTY 25500 CE" aria-label="Search F&O contracts" autoComplete="off" autoCorrect="off" spellCheck={false} className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted-foreground" />
            {query && <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="-mr-2 grid h-10 w-10 place-items-center text-muted-foreground"><X className="h-4 w-4" /></button>}
          </label>
          {!query.trim() && <div className="-mx-4 mt-2 flex gap-2 overflow-x-auto px-4 scrollbar-none" role="group" aria-label="Filter symbols">
            {SYMBOL_FILTERS.map(f => (
              <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)} className={cn('min-h-10 shrink-0 rounded-full px-4 text-[13px] font-medium', filter === f.id ? 'bg-primary/15 text-primary' : 'bg-foreground/[0.07] text-muted-foreground')}>{f.label}</button>
            ))}
          </div>}
        </div>
        <div className={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[calc(var(--app-safe-area-inset-bottom)+16px)]', !query.trim() && 'px-3')}>
          <FnoSearchList query={query} instruments={instruments}
            onPick={i => { if (i.type === 'IDX') { pickSymbol(i.symbol); return; } rememberSymbol(i.symbol); onOpenChange(false); onContract(asContract(i)); }}
            action={i => (i.type === 'IDX' ? null : <WatchButton item={asContract(i)} name={searchItemName(i)} />)} />
          {!query.trim() && listed.map(i => {
            const starred = favourites.includes(i.symbol);
            return (
              <div key={i.symbol} className={cn('flex items-center rounded-xl [content-visibility:auto] [contain-intrinsic-size:auto_60px]', i.symbol === symbol && 'bg-primary/15')}>
                <button type="button" aria-current={i.symbol === symbol || undefined} onClick={() => pickSymbol(i.symbol)} className="flex min-h-[60px] min-w-0 flex-1 items-center gap-3 px-3 text-left">
                  <InstrumentLogo symbol={i.symbol} />
                  <span className="min-w-0 flex-1">
                  <span className={cn('block truncate text-[15px] font-medium', i.symbol === symbol && 'text-primary')}>{i.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{i.symbol} · {i.exchange} · {i.kind === 'index' ? 'Index' : i.kind === 'stock' ? 'Stock' : 'Commodity'}</span>
                  </span>
                </button>
                <button type="button" aria-pressed={starred} aria-label={`${starred ? 'Remove' : 'Add'} ${i.symbol} ${starred ? 'from' : 'to'} favourites`} onClick={() => setFavourites(toggleFavouriteSymbol(i.symbol))} className="grid h-12 w-12 shrink-0 place-items-center">
                  <Star className={cn('h-5 w-5', starred ? 'fill-warning text-warning' : 'text-muted-foreground/60')} />
                </button>
              </div>
            );
          })}
          {!query.trim() && !listed.length && <p className="px-4 py-10 text-center text-sm text-muted-foreground">{filter === 'favourites' ? 'Tap the star next to a symbol to keep it here.' : 'Symbols you open will show up here.'}</p>}
        </div>
      </SheetContent>
    </Sheet>
  );
}
