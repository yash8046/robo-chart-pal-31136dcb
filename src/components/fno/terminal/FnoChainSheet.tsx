// Option-chain bottom sheet — ZeroStake parity. Opens from the chart toolbar
// (or by tapping the expiry chip in the overlay) and shows the live chain
// right over the candles. Wraps the existing OptionChainTable so PCR, Max
// Pain, OI bar, Call/Put filter, Mirror (both-view) and Greeks are all shared
// with the standalone /fno chain page — no parallel renderer.
//
// The ZeroStake extras this sheet adds on top of the table:
//   • Expiry chip at the top of the sheet (tap to change)
//   • "Pin header" toggle — keeps the OI bar + PCR/Max Pain stuck to the top
//     while the strike list scrolls; survives across opens (device-local)
//   • Settings cog (chain filters: live/model, moneyness tint) — for later;
//     the table already respects most of them through its own view switch.

import { useEffect, useState } from 'react';
import { Pin, Settings2 } from 'lucide-react';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import OptionChainTable from '@/components/fno/OptionChainTable';
import type { ChainRow } from '../../../../supabase/functions/_shared/options/chain';
import type { OptionType } from '../../../../supabase/functions/_shared/options/math';
import { fmtExpiry } from '@/lib/fno/api';
import FnoChainSettingsSheet from './FnoChainSettingsSheet';
import { useChainPrefs } from '@/lib/fno/chainPrefs';

const PIN_KEY = 'fno_chain_sheet_pin:v1';
const loadPin = () => { try { return localStorage.getItem(PIN_KEY) === '1'; } catch { return false; } };

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rows: ChainRow[];
  spot: number;
  change: number | null;
  iv: number | null;
  source: 'live' | 'model' | 'unavailable';
  sourceMessage?: string;
  symbol: string;
  expiry: string;
  onChangeExpiry?: () => void;
  onPick: (type: OptionType, strike: number) => void;
  onQuickAdd?: (type: OptionType, strike: number, side: 'buy' | 'sell', ltp: number) => void;
}

export default function FnoChainSheet({
  open, onOpenChange, rows, spot, change, iv, source, sourceMessage,
  symbol, expiry, onChangeExpiry, onPick, onQuickAdd,
}: Props) {
  const [pin, setPin] = useState<boolean>(() => loadPin());
  useEffect(() => { try { localStorage.setItem(PIN_KEY, pin ? '1' : '0'); } catch {} }, [pin]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [prefs] = useChainPrefs();

  const handlePick = (type: OptionType, strike: number) => {
    onPick(type, strike);
    onOpenChange(false);
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="z-[200] flex h-[86vh] flex-col rounded-t-[28px] border-t border-white/5 bg-background/95 px-0 pb-4 backdrop-blur-2xl backdrop-saturate-150"
      >
        <SheetHeader className="relative flex-row items-center justify-between px-5 pb-2 pt-4">
          <SheetTitle className="flex min-w-0 items-baseline gap-2 text-left text-base">
            <span className="truncate">{symbol}</span>
            <button
              type="button"
              onClick={onChangeExpiry}
              className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary"
              aria-label={`Expiry ${expiry}, change`}
            >
              {fmtExpiry(expiry)}
            </button>
          </SheetTitle>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setPin(p => !p)}
              aria-label={pin ? 'Unpin header' : 'Pin header'}
              className={cn(
                'rounded-full p-2 text-muted-foreground transition-colors',
                pin && 'bg-primary/10 text-primary',
              )}
            >
              <Pin className="h-4 w-4" fill={pin ? 'currentColor' : 'none'} />
            </button>
            <button
              type="button"
              aria-label="Chain settings"
              className="rounded-full p-2 text-muted-foreground"
              onClick={() => setSettingsOpen(true)}
            >
              <Settings2 className="h-4 w-4" />
            </button>
          </div>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto">
          <div
            className={cn(pin && '[&_.glass-card:first-child]:sticky [&_.glass-card:first-child]:top-0 [&_.glass-card:first-child]:z-10')}
            style={{ fontSize: `${prefs.zoom}%` }}
          >
            <OptionChainTable
              rows={rows}
              spot={spot}
              onPick={handlePick}
              change={change}
              iv={iv}
              source={source}
              sourceMessage={sourceMessage}
              onQuickAdd={onQuickAdd}
            />
          </div>
        </div>
      </SheetContent>
      <FnoChainSettingsSheet
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        expiry={expiry}
        onPickExpiry={onChangeExpiry}
      />
    </Sheet>
  );
}
