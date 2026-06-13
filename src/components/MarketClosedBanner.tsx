import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { CalendarX2 } from 'lucide-react';
import { getIndianMarketStatus } from '@/lib/marketHolidayCheck';
import { useTradingStore } from '@/stores/tradingStore';

const SHOWN_KEY_PREFIX = 'marketHolidayBannerShown:';

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * One-time-per-day modal that informs the user their market is closed for a
 * public holiday.  Weekends are intentionally silent so we don't nag users
 * every Saturday / Sunday.  Orders placed on a holiday are queued for the
 * next session.
 */
export default function MarketClosedBanner() {
  const [open, setOpen] = useState(false);
  const { marketRegion } = useTradingStore();

  useEffect(() => {
    let cancelled = false;
    const key = SHOWN_KEY_PREFIX + todayKey();
    if (sessionStorage.getItem(key)) return; // already shown today

    (async () => {
      // Only Indian holiday detection exists today; US holiday banner can be
      // added later when a US holiday check is implemented.
      if (marketRegion !== 'IN') return;
      const s = await getIndianMarketStatus();
      if (cancelled) return;
      if (s === 'holiday') {
        setOpen(true);
        sessionStorage.setItem(key, '1');
      }
    })();

    return () => { cancelled = true; };
  }, [marketRegion]);

  const regionLabel = marketRegion === 'IN' ? 'NSE & BSE' : 'NYSE & Nasdaq';

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-sm rounded-2xl">
        <DialogHeader className="space-y-3">
          <div className="mx-auto w-12 h-12 rounded-full bg-warning/15 flex items-center justify-center">
            <CalendarX2 className="w-6 h-6 text-warning" />
          </div>
          <DialogTitle className="text-center">Market holiday today</DialogTitle>
          <DialogDescription className="text-center text-sm leading-relaxed">
            {regionLabel} are closed for a public holiday today.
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
