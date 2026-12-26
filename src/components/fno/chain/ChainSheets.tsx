// The small sheets around the option chain: expiry and the plain-language guide.
import type { ReactNode } from 'react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { fmtExpiry } from '@/lib/fno/api';
import { daysToExpiry } from '@/lib/fno/explore';
import { isMonthlyExpiry, type FnoInstrument } from '../../../../supabase/functions/_shared/options/instruments';

interface SheetProps { open: boolean; onOpenChange: (open: boolean) => void }

function Frame({ open, onOpenChange, title, description, tall, children }: SheetProps & { title: string; description: string; tall?: boolean; children: ReactNode }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      {/* Focus the sheet itself: focusing the search box opened the keyboard over half of the list. */}
      <SheetContent side="bottom" onOpenAutoFocus={e => { e.preventDefault(); (e.currentTarget as HTMLElement).focus(); }} className={cn('z-[220] flex flex-col gap-0 rounded-t-[28px] border-t border-border/50 bg-background p-0 outline-none sm:mx-auto sm:max-w-lg', tall ? 'h-[82dvh]' : 'max-h-[70dvh]')}>
        <SheetHeader className="px-5 pb-3 pt-5 text-left">
          <SheetTitle className="text-lg">{title}</SheetTitle>
          <SheetDescription className="sr-only">{description}</SheetDescription>
        </SheetHeader>
        {children}
      </SheetContent>
    </Sheet>
  );
}
const list = 'min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-[calc(var(--app-safe-area-inset-bottom)+16px)]';

export function ChainExpirySheet({ open, onOpenChange, expiries, expiry, inst, onPick }: SheetProps & { expiries: string[]; expiry: string; inst: FnoInstrument; onPick: (e: string) => void }) {
  return (
    <Frame open={open} onOpenChange={onOpenChange} title="Select expiry" description="Choose the expiry date of the option chain.">
      <div className={list}>
        {expiries.map(e => (
          <button key={e} type="button" aria-pressed={e === expiry} onClick={() => { onPick(e); onOpenChange(false); }} className={cn('flex min-h-12 w-full items-center gap-2 rounded-xl px-3 text-left text-[15px] font-medium', e === expiry && 'bg-primary/15 text-primary')}>
            {fmtExpiry(e)}
            <span className="text-xs font-normal text-muted-foreground">{isMonthlyExpiry(inst, e) ? 'Monthly' : ''}</span>
            <span className="ml-auto text-[13px] tabular-nums text-muted-foreground">{daysToExpiry(e)}d</span>
          </button>
        ))}
      </div>
    </Frame>
  );
}

const GUIDE: { title: string; items: [string, string][] }[] = [
  {
    title: 'Reading the chain',
    items: [
      ['Call and put price', 'Last traded price of each contract, with its change since the previous close. Tap one to see market depth, open its chart, or place a practice order.'],
      ['Highlighted strike', 'The strike closest to the current price (at the money). The small pill shows where the price sits between two strikes.'],
      ['Red and green bars', 'Open interest at that strike: calls in red to the left, puts in green to the right. The longest bar is the largest on screen.'],
      ['B and S buttons', 'Appear when the basket is on. Each tap adds one lot so you can place several legs together.'],
    ],
  },
  {
    title: 'Totals at the top',
    items: [
      ['CE and PE', 'All open call and put contracts for this expiry. Δ is the change since the previous session.'],
      ['PCR', 'Put open interest divided by call open interest. Above 1 means more puts are open than calls.'],
      ['Max Pain', 'The strike where option buyers as a group would lose the most at expiry. It is a calculation, not a forecast.'],
    ],
  },
  {
    title: 'Columns',
    items: [
      ['OI', 'Open positions at that strike in lakh or crore units (contracts × lot size on NSE and BSE). The totals above count contracts.'],
      ['Buildup', 'Price up and OI up: long build. Price down and OI up: short build. Price up and OI down: short cover. Price down and OI down: long unwind.'],
      ['Implied volatility and Greeks', 'Worked out from the last traded price with the Black-Scholes model. A dash means the price is missing or too far from fair value to solve.'],
      ['Support / Resistance', 'S1 to S3 mark the strikes with the most put OI, R1 to R3 the most call OI.'],
    ],
  },
];

export function ChainHelpSheet({ open, onOpenChange, children }: SheetProps & { children?: ReactNode }) {
  return (
    <Frame open={open} onOpenChange={onOpenChange} title="Understanding the option chain" description="What each number in the option chain means." tall>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 pb-[calc(var(--app-safe-area-inset-bottom)+20px)]">
        {children}
        {GUIDE.map(section => (
          <section key={section.title}>
            <h3 className="mb-2 text-sm font-semibold text-primary">{section.title}</h3>
            <dl className="space-y-3">
              {section.items.map(([term, text]) => (
                <div key={term}><dt className="text-sm font-semibold">{term}</dt><dd className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">{text}</dd></div>
              ))}
            </dl>
          </section>
        ))}
        <p className="text-[11px] leading-snug text-muted-foreground">Practice trading with virtual money. Nothing here is investment advice.</p>
      </div>
    </Frame>
  );
}
