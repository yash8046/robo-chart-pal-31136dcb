/** Cash that a new F&O trade can use, for every F&O screen.
 *
 *  Stocks, crypto and F&O share one cash (portfolio_balance), and `lockedBalance` holds everything
 *  that is reserved in it: waiting orders, open shorts and F&O margin. The F&O account says what the
 *  server will accept for F&O. The two are loaded at different moments, and an account that trades
 *  stocks on the device keeps them apart, so the smaller one is shown: never more than either allows. */
import { freeCash } from '@/lib/portfolioMath';
import { useTradingStore } from '@/stores/tradingStore';
import { availableCash, type FnoAccount } from '../../supabase/functions/_shared/options/ledger';

export function useUnifiedFnoCash(account: FnoAccount | null | undefined): number | null {
  const free = useTradingStore((s) => freeCash(s.balance, s.lockedBalance));
  const usable = account ? Math.min(free, availableCash(account)) : free;
  return Math.max(0, Number(usable.toFixed(2)));
}
