import { useEffect, useState } from 'react';
import {
  getActiveCurrency,
  subscribeToCurrency,
  subscribeToRate,
} from '@/lib/exchangeRate';

/**
 * Re-render the component when the user's display currency changes
 * OR when the USD/INR rate cache refreshes. Use anywhere format* helpers
 * from exchangeRate are rendered so labels stay live.
 */
export function useActiveCurrency() {
  const [currency, setCurrency] = useState(getActiveCurrency());
  const [, setTick] = useState(0);
  useEffect(() => {
    const u1 = subscribeToCurrency(c => setCurrency(c));
    const u2 = subscribeToRate(() => setTick(t => t + 1));
    return () => { u1(); u2(); };
  }, []);
  return currency;
}
