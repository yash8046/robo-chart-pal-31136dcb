// Adds legs to a basket: the F&O search with B and S on every contract, plus NSE shares by name.
import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Check, Search } from 'lucide-react';
import { toast } from 'sonner';
import StockLogo from '@/components/StockLogo';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { FnoSearchList } from '@/components/fno/FnoSearch';
import { supabase } from '@/integrations/supabase/client';
import { displayStockSymbol } from '@/lib/displaySymbols';
import { addToLegs, findLeg, type BasketItem, type NewLeg } from '@/lib/fno/basket';
import { useFnoRuntimeConfig } from '@/lib/fno/config';
import { parseFnoQuery, type FnoSearchItem } from '@/lib/fno/contractSearch';
import { cn } from '@/lib/utils';

interface Share { symbol: string; name: string; yahoo_symbol: string }

function useShares(query: string) {
  const [settled, setSettled] = useState('');
  useEffect(() => { const t = window.setTimeout(() => setSettled(query), 200); return () => window.clearTimeout(t); }, [query]);
  const q = useMemo(() => parseFnoQuery(settled), [settled]);
  // Letters, digits, space and & only: the text becomes part of a filter.
  const text = q.strike || q.side || q.kind || q.month ? '' : q.text.replace(/[^a-z0-9& ]/g, '').trim();
  return useQuery({
    queryKey: ['basket-shares', text],
    enabled: text.length >= 2,
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<Share[]> => {
      const { data, error } = await supabase.from('watchlist_stocks').select('symbol, name, yahoo_symbol').eq('is_active', true).like('yahoo_symbol', '%.NS')
        .or(`symbol.ilike.${text}%,name.ilike.%${text}%`).order('symbol').limit(4);
      if (error) throw error;
      return data ?? [];
    },
  }).data ?? [];
}

const fnoLeg = (i: FnoSearchItem, side: 'buy' | 'sell'): NewLeg => ({
  kind: i.type === 'FUT' ? 'future' : 'option', symbol: i.symbol, expiry: i.expiry!, strike: i.strike, optionType: i.type === 'FUT' ? undefined : i.type as 'CE' | 'PE', side, lots: 1, orderType: 'market', validity: 'DAY', snapPrice: i.ltp ?? 0,
});
const shareLeg = (s: Share, side: 'buy' | 'sell'): NewLeg => ({ kind: 'stock', symbol: s.symbol, yahooSymbol: s.yahoo_symbol, name: s.name, side, quantity: 1, snapPrice: 0 });

export default function BasketSearch({ open, onClose, legs, maxLegs, onLegs }: { open: boolean; onClose: () => void; legs: BasketItem[]; maxLegs: number; onLegs: (legs: BasketItem[]) => void }) {
  const { instruments } = useFnoRuntimeConfig();
  const [query, setQuery] = useState('');
  useEffect(() => { if (open) setQuery(''); }, [open]);
  const shares = useShares(open ? query : '');

  const buttons = (name: string, make: (side: 'buy' | 'sell') => NewLeg) => (
    <span className="flex shrink-0 gap-2 pr-2.5">
      {(['buy', 'sell'] as const).map(side => {
        const leg = make(side), held = findLeg(legs, leg);
        return (
          <button key={side} type="button" aria-pressed={!!held} aria-label={`${held ? 'Remove' : 'Add'} ${side} ${name}`}
            onClick={() => {
              if (held) { onLegs(legs.filter(l => l.id !== held.id)); return; }
              const added = addToLegs(legs, leg, maxLegs);
              if ('reason' in added) toast.error(added.reason); else onLegs(added.legs);
            }}
            className={cn('relative grid h-10 w-10 place-items-center rounded-full border text-[13px] font-semibold active:scale-95',
              side === 'buy' ? 'border-gain/30 text-gain' : 'border-loss/30 text-loss', held ? (side === 'buy' ? 'bg-gain/25' : 'bg-loss/25') : (side === 'buy' ? 'bg-gain/10' : 'bg-loss/10'))}>
            {side === 'buy' ? 'B' : 'S'}
            {held && <span className={cn('absolute -right-1 -top-1 grid h-4 w-4 place-items-center rounded-full text-background', side === 'buy' ? 'bg-gain' : 'bg-loss')}><Check className="h-3 w-3" /></span>}
          </button>
        );
      })}
    </span>
  );

  return (
    <Sheet open={open} onOpenChange={next => { if (!next) onClose(); }}>
      <SheetContent side="bottom" overlayClassName="z-[215]" className="z-[220] mx-auto flex h-[92dvh] max-w-lg flex-col gap-0 rounded-t-3xl border-x border-border/50 p-0 [&>button:last-child]:hidden">
        <SheetTitle className="sr-only">Add to basket</SheetTitle>
        <SheetDescription className="sr-only">Search shares, futures and options and add them with B or S.</SheetDescription>
        <div className="flex shrink-0 items-center gap-2 px-3 pb-3 pt-4">
          <button type="button" onClick={onClose} aria-label="Back to the basket" className="grid h-11 w-11 shrink-0 place-items-center rounded-full active:scale-95"><ArrowLeft className="h-5 w-5" /></button>
          <label className="flex min-h-12 min-w-0 flex-1 items-center gap-2.5 rounded-2xl border border-border/50 bg-card/70 px-4">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            <input autoFocus value={query} onChange={e => setQuery(e.target.value)} autoComplete="off" autoCorrect="off" spellCheck={false} placeholder="Search shares, futures or options" aria-label="Search shares, futures or options" className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted-foreground/60" />
          </label>
          <span className="w-10 shrink-0 text-center text-[12px] tabular-nums text-muted-foreground">{legs.length}/{maxLegs}</span>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[calc(var(--app-safe-area-inset-bottom)+16px)]">
          {!query.trim() && <p className="px-8 pt-16 text-center text-[13px] leading-relaxed text-muted-foreground">Type a name, or a contract such as “NIFTY 25500 CE” or “RELIANCE fut”. B adds a buy order, S a sell order.</p>}
          {shares.length > 0 && <ul className="divide-y divide-border/40 border-b border-border/40">
            {shares.map(s => (
              <li key={s.symbol} className="flex min-h-14 items-center gap-3 pl-4 pr-1.5">
                <StockLogo symbol={s.symbol} name={s.name} size="sm" />
                <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-semibold">{displayStockSymbol(s.symbol)}</span><span className="block truncate text-[11px] text-muted-foreground">{s.name} · Share</span></span>
                {buttons(displayStockSymbol(s.symbol), side => shareLeg(s, side))}
              </li>
            ))}
          </ul>}
          <FnoSearchList query={query} instruments={instruments} only={i => i.type !== 'IDX'} quiet={shares.length > 0} action={i => buttons(`${i.symbol} ${i.strike ?? 'future'}`, side => fnoLeg(i, side))} />
        </div>
      </SheetContent>
    </Sheet>
  );
}
