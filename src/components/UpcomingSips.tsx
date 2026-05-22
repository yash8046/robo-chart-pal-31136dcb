import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarClock, Repeat2, ChevronRight } from 'lucide-react';
import { useSipPlans } from '@/hooks/useSipData';

/**
 * Compact "queued" view of upcoming SIP runs. Shown above OpenOrders /
 * CryptoPositions so users see their scheduled SIP buys as part of the
 * pending-order surface, not just buried in the SIP page.
 *
 * - `market="stock"` shows only stock SIPs (asset_type !== 'crypto')
 * - `market="crypto"` shows only crypto SIPs
 * - Hidden entirely when no active plans exist for that market.
 */
export default function UpcomingSips({ market }: { market: 'stock' | 'crypto' }) {
  const navigate = useNavigate();
  const { data: plans = [] } = useSipPlans();

  const upcoming = useMemo(() => {
    return plans
      .filter((p) => p.status === 'active')
      .filter((p) => (market === 'crypto' ? p.asset_type === 'crypto' : p.asset_type !== 'crypto'))
      .sort((a, b) => {
        const ta = a.next_run_at ? new Date(a.next_run_at).getTime() : Infinity;
        const tb = b.next_run_at ? new Date(b.next_run_at).getTime() : Infinity;
        return ta - tb;
      })
      .slice(0, 5);
  }, [plans, market]);

  if (upcoming.length === 0) return null;

  const fmtWhen = (iso: string | null) => {
    if (!iso) return 'Soon';
    const d = new Date(iso);
    const now = Date.now();
    const diff = d.getTime() - now;
    if (diff <= 0) return 'Due now — runs at next market open';
    const days = Math.floor(diff / 86_400_000);
    if (days === 0) {
      return `Today, ${d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`;
    }
    if (days === 1) return 'Tomorrow';
    if (days < 7) return `In ${days} days`;
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  };

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-1.5">
          <Repeat2 className="h-3 w-3 text-primary/70" />
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/70">
            Queued SIP{upcoming.length > 1 ? 's' : ''}
          </h2>
        </div>
        <span className="font-mono text-[10px] text-muted-foreground/40">{upcoming.length} scheduled</span>
      </div>

      <div className="space-y-2">
        {upcoming.map((p) => (
          <button
            key={p.id}
            onClick={() => navigate('/sip')}
            className="flex w-full items-center justify-between rounded-2xl border border-border/40 bg-card/40 px-3.5 py-3 text-left transition-transform active:scale-[0.98]"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-primary/10">
                <CalendarClock className="h-4 w-4 text-primary" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-sm font-semibold text-foreground">{p.symbol}</span>
                  <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-primary">
                    SIP
                  </span>
                </div>
                <div className="mt-0.5 text-[10px] font-medium text-muted-foreground/70">
                  ₹{Number(p.monthly_budget).toLocaleString('en-IN')} • {fmtWhen(p.next_run_at)}
                </div>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/40" />
          </button>
        ))}
      </div>
    </section>
  );
}
