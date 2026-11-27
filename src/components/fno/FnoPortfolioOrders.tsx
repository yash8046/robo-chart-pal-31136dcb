// F&O parked / trigger-waiting orders surfaced inside the Portfolio page.
// Shows the same AMO + GTT + Bracket cards the F&O Orders tab uses, but
// scoped to the "pending at-rest" subset so the Portfolio view stays about
// *what you have placed but not yet executed* — matching ZeroStake's
// portfolio layout where AMO and GTT sit under Open / Executed sections.

import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import FnoOpenOrders from '@/components/fno/FnoOpenOrders';
import { useFnoAccount, useGttOrders } from '@/lib/fno/api';

export default function FnoPortfolioOrders() {
  const account = useFnoAccount();
  const gtt = useGttOrders();

  const orders = account.data?.orders ?? [];
  const activeGtts = (gtt.data?.gtts ?? []).filter(g => g.status === 'active');
  const openFno = orders.filter(o => o.status === 'pending' || o.status === 'open').length;

  // Nothing parked anywhere → stay out of the portfolio layout entirely.
  if (!account.data || (openFno === 0 && activeGtts.length === 0)) return null;

  const marketOpen = !!account.data.marketOpen;

  return (
    <div>
      <div className="flex items-center justify-between mb-2 px-1">
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-muted-foreground/70 font-semibold uppercase tracking-wider">
            F&amp;O · AMO &amp; GTT
          </span>
          {activeGtts.length > 0 && (
            <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[9px] font-semibold text-primary">
              {activeGtts.length} GTT
            </span>
          )}
        </div>
        <Link
          to="/fno?tab=orders&view=tabs"
          className="flex items-center gap-0.5 text-[11px] font-semibold text-primary"
        >
          Open full view <ChevronRight className="h-3 w-3" />
        </Link>
      </div>
      <div className="rounded-2xl border border-border/30 bg-card/60 p-3">
        {/* Reuse the F&O orders component so cancel / modify / bracket edits
            keep working. The empty-state message is suppressed above. */}
        <FnoOpenOrders orders={orders} marketOpen={marketOpen} />
      </div>
    </div>
  );
}
