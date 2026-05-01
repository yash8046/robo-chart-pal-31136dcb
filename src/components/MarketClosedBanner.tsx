import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { CalendarX2 } from 'lucide-react';
import { getIndianMarketStatus, type MarketStatus } from '@/lib/marketHolidayCheck';

const SHOWN_KEY_PREFIX = 'marketClosedBannerShown:';

function todayKeyIST() {
  const d = new Date(Date.now() + (5 * 60 + 30) * 60_000);
  return d.toISOString().slice(0, 10);
}

/**
 * One-time-per-day modal that informs the user the Indian market is closed
 * (weekend or public holiday) and that any orders they place will be queued
 * for the next session.
 */
export default function MarketClosedBanner() {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<MarketStatus>('unknown');

  useEffect(() => {
    let cancelled = false;
    const key = SHOWN_KEY_PREFIX + todayKeyIST();
    if (sessionStorage.getItem(key)) return; // already shown today

    (async () => {
      const s = await getIndianMarketStatus();
      if (cancelled) return;
      if (s === 'holiday' || s === 'weekend') {
        setStatus(s);
        setOpen(true);
        sessionStorage.setItem(key, '1');
      }
    })();

    return () => { cancelled = true; };
  }, []);

  const title = status === 'weekend' ? 'Markets are closed today' : 'Market holiday today';
  const subtitle = status === 'weekend'
    ? "It's the weekend — NSE & BSE are closed."
    : "NSE & BSE are closed for a public holiday today.";

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-sm rounded-2xl">
        <DialogHeader className="space-y-3">
          <div className="mx-auto w-12 h-12 rounded-full bg-warning/15 flex items-center justify-center">
            <CalendarX2 className="w-6 h-6 text-warning" />
          </div>
          <DialogTitle className="text-center">{title}</DialogTitle>
          <DialogDescription className="text-center text-sm leading-relaxed">
            {subtitle}
            <br />
            Any orders you place will be <span className="text-foreground font-medium">queued</span> and executed when the market reopens.
          </DialogDescription>
        </DialogHeader>
        <Button onClick={() => setOpen(false)} className="w-full mt-2">
          Got it
        </Button>
      </DialogContent>
    </Dialog>
  );
}
