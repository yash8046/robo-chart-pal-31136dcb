import { useState } from 'react';
import StockLogo from '@/components/StockLogo';
import { cn } from '@/lib/utils';
import type { FnoContractItem } from '@/lib/fno/explore';
import { symbolLogoUrl } from '@/lib/symbolLogo';
import { findInstrument } from '../../../supabase/functions/_shared/options/instruments';

const BOX = { xs: 'h-6 w-6 rounded-lg', sm: 'h-8 w-8 rounded-xl' };

/** Stands in for a picture that is not there. */
function Letters({ symbol, size, className }: { symbol: string; size: keyof typeof BOX; className?: string }) {
  return <span aria-hidden className={cn('grid shrink-0 place-items-center bg-primary/10 text-[10px] font-bold text-primary', BOX[size], className)}>{symbol.slice(0, size === 'xs' ? 1 : 2)}</span>;
}

/** Logo of what a contract is about: the company, the index or the commodity. */
export function InstrumentLogo({ symbol, size = 'sm', className }: { symbol: string; size?: keyof typeof BOX; className?: string }) {
  const url = symbolLogoUrl(symbol);
  const [failed, setFailed] = useState<string | null>(null);
  const instrument = findInstrument(symbol);
  if (!url && (!instrument || instrument.kind === 'stock')) return <StockLogo symbol={symbol} name={instrument?.name} size={size} className={cn(size === 'xs' && 'rounded-lg', className)} />;
  if (!url || failed === url) return <Letters symbol={symbol} size={size} className={className} />;
  return (
    <span className={cn('relative inline-block shrink-0 overflow-hidden bg-muted ring-1 ring-border/60', BOX[size], className)}>
      {/* The name stands next to it everywhere, so a screen reader need not hear it twice. */}
      <img src={url} alt="" width={56} height={56} decoding="async" draggable={false} onError={() => setFailed(url)} className="h-full w-full object-cover" />
    </span>
  );
}

/** The logo with a small CE, PE or FUT mark, because a contract is not the index or share itself. */
export function ContractLogo({ symbol, type }: { symbol: string; type: FnoContractItem['type'] }) {
  if (type === 'IDX') return <InstrumentLogo symbol={symbol} />;
  return (
    <span className="relative inline-block shrink-0 leading-none">
      <InstrumentLogo symbol={symbol} />
      <span className={cn('absolute -bottom-1 -right-1 grid h-3.5 min-w-[18px] place-items-center rounded-full border border-background px-0.5 text-[10px] font-bold leading-none',
        type === 'CE' ? 'bg-gain text-background' : type === 'PE' ? 'bg-loss text-background' : 'bg-primary text-background')}>{type}</span>
    </span>
  );
}
