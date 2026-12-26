// Phone option chain: its own full-height screen (ZeroStake layout). Header with settings, basket,
// symbol, positions and help; the shared OptionChainTable fills the rest.
import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ChevronDown, ChevronRight, CircleHelp, Loader2, ReceiptText, Settings2, ShoppingBasket } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { InstrumentLogo } from '@/components/fno/ContractLogo';
import OptionChainTable from '@/components/fno/OptionChainTable';
import QuickBasketSheet from '@/components/fno/QuickBasketSheet';
import FnoChainSettingsSheet from '@/components/fno/terminal/FnoChainSettingsSheet';
import FnoPositions from '@/components/fno/FnoPositions';
import { FnoExplainButton } from '@/components/fno/FnoAiInsight';
import FnoSearchSheet from '@/components/fno/FnoSearchSheet';
import { ChainExpirySheet, ChainHelpSheet } from './ChainSheets';
import type { FnoContractItem } from '@/lib/fno/explore';
import { addQuickLeg, useFnoBasket } from '@/lib/fno/basket';
import { basketLegLimit } from '@/lib/fno/basketPolicy';
import { useSubscription } from '@/hooks/useSubscription';
import { rememberSymbol } from '@/lib/fno/chainSymbols';
import type { FnoQuote } from '@/lib/fno/api';
import type { LiveChainResult } from '@/lib/fno/liveChain';
import type { FnoInstrument } from '../../../../supabase/functions/_shared/options/instruments';
import type { OptionType } from '../../../../supabase/functions/_shared/options/math';

interface Props {
  symbol: string;
  inst: FnoInstrument;
  instruments: FnoInstrument[];
  onSymbolChange: (symbol: string) => void;
  onBack: () => void;
  quote: FnoQuote | undefined;
  prevClose: number | null;
  isLoading: boolean;
  unavailableMessage?: string;
  onRetry: () => void;
  expiry: string;
  onExpiryChange: (expiry: string) => void;
  liveChain: LiveChainResult;
  onPick: (type: OptionType, strike: number) => void;
  /** Opens any contract, also of another instrument or expiry. */
  onInspect: (contract: FnoContractItem) => void;
  tradingKill: boolean;
  aiEnabled: boolean;
}

type Open = 'settings' | 'symbol' | 'expiry' | 'help' | 'positions' | 'basket' | null;

export default function FnoChainScreen({ symbol, inst, instruments, onSymbolChange, onBack, quote, prevClose, isLoading, unavailableMessage, onRetry, expiry, onExpiryChange, liveChain, onPick, onInspect, tradingKill, aiEnabled }: Props) {
  const [sheet, setSheet] = useState<Open>(null);
  const [basket, setBasket] = useState(false);
  const legs = useFnoBasket(s => s.legs.length);
  const maxLegs = basketLegLimit(useSubscription().plan);
  const bind = (name: Exclude<Open, null>) => ({ open: sheet === name, onOpenChange: (open: boolean) => setSheet(open ? name : null) });

  // Full-height tool screen: the tab bar and floating assistant step aside, as on the terminal.
  useEffect(() => {
    document.body.classList.add('fno-terminal-open');
    return () => document.body.classList.remove('fno-terminal-open');
  }, []);
  useEffect(() => { rememberSymbol(symbol); }, [symbol]);

  // The chain's own underlying price is newest and is what the highlighted strike is based on.
  const spot = liveChain.spot ?? quote?.spot ?? 0;
  const points = prevClose && spot > 0 ? spot - prevClose : null;
  const change = points !== null && prevClose ? (points / prevClose) * 100 : null;

  const add = useMemo(() => (type: OptionType, strike: number, side: 'buy' | 'sell', ltp: number) => {
    const r = addQuickLeg({ symbol, expiry, kind: 'option', optionType: type, strike, side, snapPrice: ltp }, maxLegs);
    if (!r.ok) toast.error(r.reason ?? 'Could not add to basket');
  }, [symbol, expiry, maxLegs]);

  const icon = 'grid h-10 w-10 shrink-0 place-items-center rounded-full border transition-transform active:scale-95';
  const idle = 'border-border/60 bg-foreground/[0.05] text-foreground/80';

  return (
    <main className="fno-chain fixed inset-0 z-30 flex flex-col bg-background text-foreground safe-area-top">
      <h1 className="sr-only">Option chain, {inst.name}</h1>
      <header className="flex h-14 shrink-0 items-center gap-1.5 px-2">
        <button type="button" onClick={onBack} aria-label="Back" className="grid h-11 w-9 shrink-0 place-items-center"><ArrowLeft className="h-5 w-5" /></button>
        <button type="button" onClick={() => setSheet('settings')} aria-label="Option chain settings" className={cn(icon, idle)}><Settings2 className="h-[18px] w-[18px]" /></button>
        <button type="button" onClick={() => setBasket(b => !b)} aria-pressed={basket} aria-label="Basket buttons" className={cn(icon, basket ? 'border-gain/60 bg-gain/15 text-gain' : idle)}><ShoppingBasket className="h-[18px] w-[18px]" /></button>
        <button type="button" onClick={() => setSheet('symbol')} aria-label={`${inst.name}, change symbol`} className="flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1 px-1">
          <InstrumentLogo symbol={inst.symbol} size="xs" />
          <span className="truncate text-[17px] font-semibold">{inst.name.replace(' (MCX)', '')}</span>
          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
        </button>
        <button type="button" onClick={() => setSheet('positions')} aria-label="Positions" className={cn(icon, 'border-gain/50 bg-gain/10 text-gain')}><ReceiptText className="h-[18px] w-[18px]" /></button>
        <button type="button" onClick={() => setSheet('help')} aria-label="Option chain guide" className="grid h-11 w-9 shrink-0 place-items-center text-muted-foreground"><CircleHelp className="h-5 w-5" /></button>
      </header>

      {tradingKill && <p className="mx-3 mb-1 rounded-xl bg-warning/10 px-3 py-1.5 text-center text-[11px] text-warning">New practice orders are paused right now.</p>}

      <div className="min-h-0 flex-1">
        {quote ? (
          <OptionChainTable
            fill
            rows={liveChain.rows}
            analytics={liveChain.analytics}
            spot={spot}
            change={change}
            changePoints={points}
            iv={quote.iv}
            source={liveChain.source}
            sourceMessage={liveChain.message}
            loading={liveChain.loading}
            oiMultiplier={inst.exchange === 'MCX' ? 1 : quote.lotSizesByExpiry?.[expiry] ?? quote.lotSize ?? inst.lotSize}
            expiry={expiry}
            onExpiry={() => setSheet('expiry')}
            basket={basket}
            onQuickAdd={add}
            onPick={onPick}
            centerKey={`${symbol}:${expiry}`}
            footer={<div style={{ height: `calc(var(--app-safe-area-inset-bottom) + ${basket && legs ? 88 : 24}px)` }} />}
          />
        ) : isLoading ? (
          <p className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading {symbol}…</p>
        ) : (
          <div className="flex flex-col items-center gap-3 px-6 py-16 text-center text-sm text-muted-foreground">
            <p>{unavailableMessage ?? `Prices for ${symbol} are not available right now.`}</p>
            <Button variant="outline" className="min-h-11 rounded-full px-6" onClick={onRetry}>Try again</Button>
          </div>
        )}
      </div>

      {basket && legs > 0 && (
        <div className="absolute inset-x-0 bottom-0 z-20 border-t border-border/50 bg-background px-4 pt-3" style={{ paddingBottom: 'calc(var(--app-safe-area-inset-bottom) + 12px)' }}>
          <button type="button" onClick={() => setSheet('basket')} className="flex min-h-12 w-full items-center justify-between rounded-2xl bg-gain/15 px-4 text-sm font-semibold text-gain active:scale-[0.99]">
            <span>{legs} {legs === 1 ? 'leg' : 'legs'} in basket</span>
            <span className="flex items-center gap-1">Review<ChevronRight className="h-4 w-4" /></span>
          </button>
        </div>
      )}

      <FnoChainSettingsSheet {...bind('settings')} expiry={expiry} onPickExpiry={() => setSheet('expiry')} />
      <FnoSearchSheet {...bind('symbol')} instruments={instruments} symbol={symbol} onSymbol={onSymbolChange} onContract={onInspect} />
      <ChainExpirySheet {...bind('expiry')} expiries={quote?.expiries ?? []} expiry={expiry} inst={inst} onPick={onExpiryChange} />
      <ChainHelpSheet {...bind('help')}>{aiEnabled && expiry && <FnoExplainButton label="Explain this chain" payload={{ mode: 'chain', symbol, expiry }} />}</ChainHelpSheet>
      <QuickBasketSheet {...bind('basket')} />
      <Sheet {...bind('positions')}>
        <SheetContent side="bottom" className="z-[200] flex max-h-[82dvh] flex-col gap-0 rounded-t-[28px] border-t border-border/50 bg-background p-0">
          <SheetHeader className="px-5 pb-2 pt-5 text-left"><SheetTitle className="text-lg">Positions</SheetTitle></SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[calc(var(--app-safe-area-inset-bottom)+16px)]">{sheet === 'positions' && <FnoPositions />}</div>
        </SheetContent>
      </Sheet>
    </main>
  );
}
