// The option chain over the terminal chart. Same table as the full screen, plus a pin that keeps
// the totals card in place while the strikes scroll (remembered on this device).
import { useState } from 'react';
import { Pin, Settings2 } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import OptionChainTable from '@/components/fno/OptionChainTable';
import type { ChainAnalytics } from '@/lib/fno/chainAnalytics';
import type { ChainRow } from '../../../../supabase/functions/_shared/options/chain';
import type { OptionType } from '../../../../supabase/functions/_shared/options/math';
import FnoChainSettingsSheet from './FnoChainSettingsSheet';

const PIN_KEY = 'fno_chain_sheet_pin:v1';
const loadPin = () => { try { return localStorage.getItem(PIN_KEY) !== '0'; } catch { return true; } };

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rows: ChainRow[];
  analytics?: ChainAnalytics;
  spot: number;
  change: number | null;
  changePoints?: number | null;
  iv: number | null;
  source: 'live' | 'model' | 'unavailable';
  sourceMessage?: string;
  loading?: boolean;
  symbol: string;
  expiry: string;
  oiMultiplier?: number;
  onChangeExpiry?: () => void;
  onPick: (type: OptionType, strike: number) => void;
}

export default function FnoChainSheet({ open, onOpenChange, symbol, expiry, onChangeExpiry, onPick, ...table }: Props) {
  const [pin, setPin] = useState(loadPin);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const togglePin = () => {
    setPin(!pin);
    try { localStorage.setItem(PIN_KEY, pin ? '0' : '1'); } catch { /* storage blocked */ }
  };
  const button = 'grid h-10 w-10 place-items-center rounded-full';

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent side="bottom" className="z-[200] flex h-[86dvh] flex-col gap-0 rounded-t-[28px] border-t border-border/50 bg-background p-0">
          <SheetHeader className="flex-row items-center justify-between space-y-0 pb-1 pl-5 pr-14 pt-3 text-left">
            <SheetTitle className="min-w-0 truncate text-lg">{symbol}</SheetTitle>
            <SheetDescription className="sr-only">Option chain. Tap a price to show that contract on the chart.</SheetDescription>
            <div className="flex items-center gap-1">
              <button type="button" onClick={togglePin} aria-pressed={pin} aria-label="Keep totals in place while scrolling" className={cn(button, pin ? 'bg-primary/15 text-primary' : 'text-muted-foreground')}><Pin className="h-4 w-4" fill={pin ? 'currentColor' : 'none'} /></button>
              <button type="button" onClick={() => setSettingsOpen(true)} aria-label="Option chain settings" className={cn(button, 'text-muted-foreground')}><Settings2 className="h-4 w-4" /></button>
            </div>
          </SheetHeader>
          <div className="min-h-0 flex-1">
            <OptionChainTable
              {...table}
              fill
              unpinned={!pin}
              expiry={expiry}
              onExpiry={onChangeExpiry}
              centerKey={`${symbol}:${expiry}`}
              onPick={(type, strike) => { onPick(type, strike); onOpenChange(false); }}
              footer={<div style={{ height: 'calc(var(--app-safe-area-inset-bottom) + 16px)' }} />}
            />
          </div>
        </SheetContent>
      </Sheet>
      <FnoChainSettingsSheet open={settingsOpen} onOpenChange={setSettingsOpen} expiry={expiry} onPickExpiry={onChangeExpiry} />
    </>
  );
}
