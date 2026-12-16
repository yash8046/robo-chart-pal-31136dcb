/** Unified "available cash" for F&O displays.
 *
 *  Previously F&O screens read `availableCash(FnoAccount)` which is
 *  `account.cash - account.blocked`, where `account.cash` is a
 *  snapshot seeded at F&O account creation that evolves independently
 *  of the main (stocks+crypto) cash ledger. The result: the F&O
 *  "Available cash" often disagreed with what Portfolio / Stocks /
 *  Crypto all show.
 *
 *  This hook returns the UNIFIED cash the user sees on Portfolio
 *  (useTradingStore.balance — stocks+crypto fills go through this
 *  single ledger per the AGENTS rule) minus the current F&O blocked
 *  margin. The result is one consistent number everywhere.
 *
 *  Note: F&O realized P&L still doesn't flow into portfolio_balance
 *  today — that's a separate follow-up. But the DISPLAY is now
 *  consistent across all four surfaces. */
import { useTradingStore } from '@/stores/tradingStore';
import type { FnoAccount } from '../../supabase/functions/_shared/options/ledger';

export function useUnifiedFnoCash(account: FnoAccount | null | undefined): number | null {
  const stockBalance = useTradingStore((s) => s.balance);
  const stockInitial = useTradingStore((s) => s.initialBalance);
  const cash = stockBalance ?? stockInitial ?? null;
  if (cash == null) return null;
  const blocked = account?.blocked ?? 0;
  return Math.max(0, Number((cash - blocked).toFixed(2)));
}
