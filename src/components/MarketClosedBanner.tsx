import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { CalendarX2 } from 'lucide-react';
import { getAllMarketStatuses, type MarketStatus } from '@/lib/tradingCalendar';
import { useTradingHolidays } from '@/lib/fno/config';

const SHOWN_KEY_PREFIX = 'marketHolidayBannerShown:';

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * One-time-per-day modal that informs the user which markets are closed today.
 * Evaluates EACH market independently — never gates one market on another.
 * Fires whenever at least one stock exchange has a holiday today (weekends
 * are intentionally silent to avoid nagging users every Sat/Sun).
 */
export default function MarketClosedBanner() {
  const [open, setOpen] = useState(false);
  const [statuses, setStatuses] = useState(() => getAllMarketStatuses());
  const calendarReady = useTradingHolidays();

  useEffect(() => {
    if (!calendarReady) return;
    const key = SHOWN_KEY_PREFIX + todayKey();
    if (sessionStorage.getItem(key)) return;
    const s = getAllMarketStatuses();
    setStatuses(s);
    const anyHoliday = s.IN.reason === 'holiday' || s.US.reason === 'holiday';
    if (anyHoliday) {
      setOpen(true);
      sessionStorage.setItem(key, '1');
    }
  }, [calendarReady]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-sm rounded-2xl">
        <DialogHeader className="space-y-3">
          <div className="mx-auto w-12 h-12 rounded-full bg-warning/15 flex items-center justify-center">
            <CalendarX2 className="w-6 h-6 text-warning" />
          </div>
          <DialogTitle className="text-center">Today's market status</DialogTitle>
        </DialogHeader>

        <div className="space-y-2 mt-1">
          <MarketRow flag="🇮🇳" label="India (NSE / BSE)"     status={statuses.IN} />
          <MarketRow flag="🇺🇸" label="United States (NYSE / Nasdaq)" status={statuses.US} />
          <MarketRow flag="₿"  label="Crypto"                 status={statuses.CRYPTO} alwaysOpenLabel="Open 24×7" />
        </div>

        <p className="text-[11px] text-muted-foreground text-center leading-relaxed mt-2">
          Orders placed for a closed market will be <span className="text-foreground font-medium">queued</span> and
          executed when that exchange reopens. Open markets continue normally.
        </p>

        <Button onClick={() => setOpen(false)} className="w-full mt-2">
          Got it
        </Button>
      </DialogContent>
    </Dialog>
  );
}

function MarketRow({
  flag, label, status, alwaysOpenLabel,
}: {
  flag: string;
  label: string;
  status: Pick<MarketStatus, 'open' | 'reason' | 'holidayName'>;
  alwaysOpenLabel?: string;
}) {
  const dot = status.open ? 'bg-success' : 'bg-destructive';
  const right = status.open
    ? (alwaysOpenLabel || 'Open')
    : status.reason === 'weekend'
      ? 'Closed — Weekend'
      : status.holidayName
        ? `Closed — ${status.holidayName}`
        : 'Closed';
  return (
    <div className="flex items-center justify-between rounded-xl bg-muted/40 px-3 py-2.5">
      <div className="flex items-center gap-2 min-w-0">
        <span className="text-lg leading-none">{flag}</span>
        <span className="text-sm font-medium truncate">{label}</span>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <span className={`w-2 h-2 rounded-full ${dot}`} />
        <span className={`text-xs ${status.open ? 'text-success' : 'text-destructive'}`}>{right}</span>
      </div>
    </div>
  );
}
