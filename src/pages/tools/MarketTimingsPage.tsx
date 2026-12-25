// Market Timings — NSE / BSE / MCX / crypto sessions at a glance.
// Pure presentation: all times are IST and come from the shared exchange
// calendar helpers so holiday/weekend logic matches the rest of the app.

import { useMemo } from 'react';
import { CalendarDays, Clock } from 'lucide-react';
import ToolLayout from '@/components/tools/ToolLayout';
import { cn } from '@/lib/utils';
import { isStockMarketOpen } from '@/lib/tradePriceSafety';
import { isFnoMarketOpen, isMcxMarketOpen, istDate, sessionCloseMs } from '../../../supabase/functions/_shared/options/instruments';

interface SessionRow {
  label: string;
  open: string;   // HH:mm IST
  close: string;  // HH:mm IST
  days: string;
  note?: string;
}

const EQUITY_SESSIONS: SessionRow[] = [
  { label: 'Pre-open', open: '09:00', close: '09:08', days: 'Mon – Fri' },
  { label: 'Normal', open: '09:15', close: '15:30', days: 'Mon – Fri' },
  { label: 'Closing (positional)', open: '15:40', close: '16:00', days: 'Mon – Fri' },
];
// The closing times have moved before, so they come from the same rule that the orders use.
const closeToday = (exchange: 'NSE' | 'MCX') => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })
  .format(sessionCloseMs({ exchange, kind: exchange === 'MCX' ? 'commodity' : 'index' }, istDate(Date.now())));
const fnoSessions = (): SessionRow[] => [
  { label: 'Normal', open: '09:15', close: closeToday('NSE'), days: 'Mon – Fri', note: 'Index contracts stop at 15:30 on their expiry day.' },
];
const commoditySessions = (): SessionRow[] => [
  { label: 'Morning', open: '09:00', close: '17:00', days: 'Mon – Fri' },
  { label: 'Evening', open: '17:00', close: closeToday('MCX'), days: 'Mon – Fri', note: 'Until 23:30 during US summer time, until 23:55 in winter.' },
];
const CRYPTO_SESSIONS: SessionRow[] = [
  { label: 'Spot & derivatives', open: '00:00', close: '23:59', days: 'All day · every day' },
];

function SessionCard({ title, subtitle, rows, isOpen }: { title: string; subtitle: string; rows: SessionRow[]; isOpen: boolean }) {
  return (
    <section className="glass-card space-y-3 rounded-2xl p-4">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-foreground">{title}</h2>
          <p className="text-[11px] text-muted-foreground">{subtitle}</p>
        </div>
        <span className={cn(
          'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold',
          isOpen ? 'bg-gain/15 text-gain' : 'bg-muted/40 text-muted-foreground',
        )}>
          <span className={cn('h-1.5 w-1.5 rounded-full', isOpen ? 'bg-gain' : 'bg-muted-foreground')} />
          {isOpen ? 'Open now' : 'Closed'}
        </span>
      </header>
      <ul className="space-y-1.5">
        {rows.map(row => (
          <li key={row.label} className="flex items-center justify-between gap-3 text-xs">
            <span className="min-w-0 truncate text-muted-foreground">{row.label}</span>
            <span className="font-mono text-foreground">
              {row.open} – {row.close}
              <span className="ml-2 text-[10px] text-muted-foreground">{row.days}</span>
            </span>
          </li>
        ))}
      </ul>
      {rows.some(r => r.note) && (
        <p className="text-[10px] text-muted-foreground">
          {rows.find(r => r.note)?.note}
        </p>
      )}
    </section>
  );
}

export default function MarketTimingsPage() {
  const nowIst = useMemo(() => {
    const d = new Date();
    return new Intl.DateTimeFormat('en-IN', {
      weekday: 'short', day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata',
    }).format(d);
  }, []);
  const equityOpen = useMemo(() => isStockMarketOpen(), []);
  const fnoOpen = useMemo(() => isFnoMarketOpen(Date.now()), []);
  const mcxOpen = useMemo(() => isMcxMarketOpen(Date.now()), []);

  return (
    <ToolLayout title="Market Timings">
      <div className="mb-3 flex items-center gap-2 rounded-xl border border-border/40 bg-card/40 px-3 py-2 text-[11px] text-muted-foreground">
        <Clock className="h-3.5 w-3.5" />
        <span>IST now <span className="font-mono text-foreground">{nowIst}</span></span>
      </div>

      <SessionCard
        title="NSE / BSE Equity"
        subtitle="Regular cash segment on Indian exchanges"
        rows={EQUITY_SESSIONS}
        isOpen={equityOpen}
      />
      <SessionCard
        title="F&O (Equity Derivatives)"
        subtitle="NIFTY, BANKNIFTY, stock options & futures"
        rows={fnoSessions()}
        isOpen={fnoOpen}
      />
      <SessionCard
        title="MCX Commodities"
        subtitle="Gold, Silver, Crude, Natural Gas, base metals"
        rows={commoditySessions()}
        isOpen={mcxOpen}
      />
      <SessionCard
        title="Crypto"
        subtitle="24 × 7 markets"
        rows={CRYPTO_SESSIONS}
        isOpen={true}
      />

      <div className="mt-2 flex items-start gap-2 rounded-xl border border-border/40 bg-card/30 px-3 py-2.5 text-[10px] text-muted-foreground">
        <CalendarDays className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>
          Holiday schedule follows the NSE trading-holidays calendar (<code className="font-mono">trading_holidays</code>).
          Market-open checks in the rest of the app share the same source, so the
          Open/Closed pills here match what trading screens show.
        </span>
      </div>
    </ToolLayout>
  );
}
