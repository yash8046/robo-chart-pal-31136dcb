// Finds stocks and coins for the ticker tape. Stays open, so several can be added in one go.
import { useEffect, useMemo, useState } from 'react';
import { Check, Plus, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import CryptoLogo from '@/components/CryptoLogo';
import StockLogo from '@/components/StockLogo';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { getSymbolDirectory } from '@/lib/symbolDirectory';
import { findTickerSymbols, marketName, suggestTickerSymbols } from '@/lib/tickerSearch';
import { MAX_OWN_SYMBOLS, ownKey, ownLabel, toggleOwnSymbol, useTickerTape, type OwnSymbol } from '@/lib/tickerTape';
import { cn } from '@/lib/utils';
import { useTradingStore } from '@/stores/tradingStore';
import type { PlanType } from '@/hooks/useSubscription';

export const SymbolLogo = ({ item }: { item: OwnSymbol }) => (item.market === 'crypto' ? <CryptoLogo baseAsset={ownLabel(item)} size={36} /> : <StockLogo symbol={item.symbol} name={item.name} size="sm" />);

export default function TickerSymbolSheet({ open, onOpenChange, plan, region }: { open: boolean; onOpenChange: (open: boolean) => void; plan: PlanType; region: 'IN' | 'US' }) {
  const { own } = useTickerTape();
  const watchlist = useTradingStore(s => s.watchlist);
  const [query, setQuery] = useState('');
  const [list, setList] = useState<'loading' | 'ready' | 'failed'>('loading');
  const load = () => {
    setList('loading');
    getSymbolDirectory().then(d => setList(Object.keys(d).length ? 'ready' : 'failed'), () => setList('failed'));
  };
  useEffect(() => { if (open) { setQuery(''); load(); } }, [open]);
  // `list` is no input of the search, but its result changes once the stocks have arrived.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const rows = useMemo(() => (!open ? [] : query.trim() ? findTickerSymbols(query) : suggestTickerSymbols(watchlist, region)), [open, query, list, watchlist, region]);
  const toggle = (item: OwnSymbol) => { const refusal = toggleOwnSymbol(plan, item); if (refusal) toast.error(refusal.message); };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      {/* Focus the sheet itself: focusing the search box would open the keyboard over half of the list. */}
      <SheetContent side="bottom" onOpenAutoFocus={e => { e.preventDefault(); (e.currentTarget as HTMLElement).focus(); }} className="flex h-[82dvh] flex-col gap-0 rounded-t-3xl border-t border-border/50 bg-background p-0 outline-none sm:mx-auto sm:max-w-lg">
        <SheetHeader className="px-5 pb-3 pt-5 text-left">
          <SheetTitle className="text-lg font-semibold">Add symbols</SheetTitle>
          <SheetDescription className="tabular-nums" aria-live="polite">{own.length} of {MAX_OWN_SYMBOLS} used</SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-2">
          <label className="flex min-h-12 items-center gap-2.5 rounded-2xl bg-foreground/[0.07] px-4 focus-within:ring-2 focus-within:ring-ring">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Reliance, Apple or BTC" aria-label="Search stocks and coins" autoComplete="off" autoCorrect="off" spellCheck={false} className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground" />
            {query && <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="-mr-2 grid h-10 w-10 place-items-center text-muted-foreground"><X className="h-4 w-4" /></button>}
          </label>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-[calc(var(--app-safe-area-inset-bottom)+16px)]">
          {list === 'failed' && (
            <p role="alert" className="flex items-center justify-between gap-3 px-3 py-2 text-sm text-muted-foreground">
              The stocks could not be loaded.<Button variant="outline" size="sm" onClick={load}>Try again</Button>
            </p>
          )}
          {!query.trim() && rows.length > 0 && <h3 className="px-3 pb-1 pt-2 text-sm text-muted-foreground">Suggestions</h3>}
          <ul>
            {rows.map(item => {
              const added = own.some(o => ownKey(o) === ownKey(item));
              return (
                <li key={ownKey(item)}>
                  <button type="button" aria-pressed={added} aria-label={`${ownLabel(item)}, ${item.name}`} onClick={() => toggle(item)} className="flex min-h-[60px] w-full items-center gap-3 rounded-xl px-3 text-left active:bg-foreground/5">
                    <SymbolLogo item={item} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-medium">{ownLabel(item)}</span>
                      <span className="block truncate text-xs text-muted-foreground">{item.market === 'crypto' ? 'Crypto' : `${item.name}, ${marketName(item)}`}</span>
                    </span>
                    <span aria-hidden className={cn('grid h-8 w-8 shrink-0 place-items-center rounded-full transition-colors', added ? 'bg-primary text-primary-foreground' : 'bg-foreground/[0.07] text-foreground')}>{added ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {query.trim() && !rows.length && list !== 'failed' && <p className="px-3 py-10 text-center text-sm text-muted-foreground">{list === 'loading' ? 'Loading the stocks…' : `Nothing found for “${query.trim()}”. Try the name of the company.`}</p>}
        </div>
      </SheetContent>
    </Sheet>
  );
}
