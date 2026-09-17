import { getUsdToInrRate } from './exchangeRate';
import type { DisplayCurrency } from '@/hooks/useUserRegion';

/**
 * Format an amount that is internally stored in `sourceCurrency` for display
 * in the user's chosen currency. Uses the cached USD/INR mid-market rate.
 *
 * Sync version uses last cached rate (or 85.5 fallback). For first paint
 * accuracy, callers can prime via getUsdToInrRate() once at app start.
 */
let cachedRate = 85.5;
const refreshRate = () => { getUsdToInrRate().then(r => { cachedRate = r; }).catch(() => {}); };
refreshRate();
// The installed app keeps one WebView alive for days, so this poll used to run
// every 60s forever — including the whole time the app sat in the background,
// where iOS coalesces the wake-ups and the queued work all lands at once on
// resume. Skipping hidden ticks and refreshing on return keeps the rate just as
// current while the user is actually looking at prices.
setInterval(() => {
  if (typeof document !== 'undefined' && document.hidden) return;
  refreshRate();
}, 60_000);
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshRate();
  });
}

export function convertAmount(
  amount: number,
  from: DisplayCurrency,
  to: DisplayCurrency,
): number {
  if (from === to) return amount;
  if (from === 'USD' && to === 'INR') return amount * cachedRate;
  if (from === 'INR' && to === 'USD') return amount / cachedRate;
  return amount;
}

export function formatMoney(
  amount: number,
  display: DisplayCurrency,
  opts: { source?: DisplayCurrency; compact?: boolean; signed?: boolean } = {},
): string {
  const source = opts.source ?? 'INR';
  const value = convertAmount(amount, source, display);
  const sign = opts.signed ? (value >= 0 ? '+' : '-') : (value < 0 ? '-' : '');
  const abs = Math.abs(value);
  if (display === 'USD') {
    const formatted = abs.toLocaleString('en-US', {
      minimumFractionDigits: opts.compact ? 0 : 2,
      maximumFractionDigits: opts.compact ? 0 : 2,
    });
    return `${sign}$${formatted}`;
  }
  const formatted = abs.toLocaleString('en-IN', {
    minimumFractionDigits: opts.compact ? 0 : 2,
    maximumFractionDigits: opts.compact ? 0 : 2,
  });
  return `${sign}₹${formatted}`;
}

export function currencySymbol(display: DisplayCurrency): string {
  return display === 'USD' ? '$' : '₹';
}
