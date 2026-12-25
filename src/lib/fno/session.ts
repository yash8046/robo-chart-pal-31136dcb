import { findInstrument, isFnoMarketOpen, isMarketOpenFor } from '../../../supabase/functions/_shared/options/instruments';

/** Is this instrument's own exchange in session now? MCX trades until late evening, NSE and BSE until 15:45.
 *  Uses the shared holiday calendar, so polling also slows down on trading holidays. */
export function sessionOpenFor(symbol: string, nowMs = Date.now()): boolean {
  const inst = findInstrument(symbol);
  return inst ? isMarketOpenFor(inst, nowMs) : isFnoMarketOpen(nowMs);
}
