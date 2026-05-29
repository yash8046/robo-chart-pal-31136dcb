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
getUsdToInrRate().then(r => { cachedRate = r; }).catch(() => {});
setInterval(() => { getUsdToInrRate().then(r => { cachedRate = r; }).catch(() => {}); }, 60_000);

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
