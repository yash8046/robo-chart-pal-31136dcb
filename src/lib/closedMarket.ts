// What the closed-market card on the Explore tabs says: which market is closed, when it opens next and
// what is open meanwhile. Opening and closing times come from the shared calendar only.
import { getHolidayName, isStockSessionOpen, nextStockSessionOpen, specialSession, stockSession, type MarketRegion } from '../../supabase/functions/_shared/tradingCalendar';
import { isFnoMarketOpen, isMcxMarketOpen, istDate, nextSessionOpenMs, sessionCloseMs } from '../../supabase/functions/_shared/options/instruments';

export interface OtherMarket {
  key: 'fno' | 'mcx';
  label: string;
  to: string;
  open: boolean;
  /** Closing time while it is open, next opening while it is closed. */
  at: number | null;
}
export interface ClosedMarket {
  title: string;
  region: MarketRegion;
  opensAt: number | null;
  /** Name of today's exchange holiday, or of the special session that opens next. */
  holiday: string | null;
  others: OtherMarket[];
}

const mcx = (now: number): OtherMarket => {
  const open = isMcxMarketOpen(now);
  return { key: 'mcx', label: 'MCX commodities', to: '/mcx', open, at: open ? sessionCloseMs({ exchange: 'MCX', kind: 'commodity' }, istDate(now)) : nextSessionOpenMs('MCX', now) };
};

/** Null while the market of this tab is open: then there is nothing to announce. */
export function closedMarket(tab: 'stocks' | 'fno', region: MarketRegion, now: number): ClosedMarket | null {
  if (tab === 'fno') {
    if (isFnoMarketOpen(now)) return null;
    const opensAt = nextSessionOpenMs('NSE', now);
    return { title: 'NSE and BSE F&O', region: 'IN', opensAt, holiday: (opensAt && specialSession('FNO', istDate(opensAt))?.name) || getHolidayName(now, 'IN'), others: [mcx(now)] };
  }
  if (isStockSessionOpen(now, region)) return null;
  const opensAt = nextStockSessionOpen(now, region);
  const closed = { region, opensAt, holiday: (opensAt && stockSession(opensAt, region)?.special) || getHolidayName(now, region) };
  if (region === 'US') return { ...closed, title: 'US stocks', others: [] };
  // F&O trades 15 minutes longer than stocks; the rest of the day both are closed together.
  const fno: OtherMarket[] = isFnoMarketOpen(now) ? [{ key: 'fno', label: 'F&O', to: '/fno', open: true, at: sessionCloseMs(undefined, istDate(now)) }] : [];
  return { ...closed, title: 'NSE and BSE', others: [...fno, mcx(now)] };
}

export interface CountdownPart { label: string; value: number }

/** Days are left out on the last day, so the seconds stay readable on a small phone. */
export function countdown(ms: number): CountdownPart[] {
  const s = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(s / 86_400);
  return [
    ...(days ? [{ label: days === 1 ? 'day' : 'days', value: days }] : []),
    { label: 'hrs', value: Math.floor(s / 3600) % 24 },
    { label: 'min', value: Math.floor(s / 60) % 60 },
    { label: 'sec', value: s % 60 },
  ];
}

/** "2d 19h", "3h 20m", "12m": for the smaller lines, where seconds would only distract. */
export function shortWait(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  const d = Math.floor(minutes / 1440), h = Math.floor(minutes / 60) % 24, m = minutes % 60;
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}

const ZONE: Record<MarketRegion, string> = { IN: 'Asia/Kolkata', US: 'America/New_York' };
const SUFFIX: Record<MarketRegion, string> = { IN: 'IST', US: 'New York time' };
export const clockTime = (at: number, region: MarketRegion = 'IN') =>
  new Date(at).toLocaleTimeString('en-US', { timeZone: ZONE[region], hour: 'numeric', minute: '2-digit' });
export const openingText = (at: number, region: MarketRegion) =>
  `${new Date(at).toLocaleDateString('en-GB', { timeZone: ZONE[region], weekday: 'long', day: 'numeric', month: 'short' })}, ${clockTime(at, region)} ${SUFFIX[region]}`;
