import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarClock, Repeat2, ChevronRight } from 'lucide-react';
import { useSipPlans } from '@/hooks/useSipData';
import { formatCashINR } from '@/lib/exchangeRate';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';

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
  useActiveCurrency(); // re-render on currency / FX changes
  const { data: plans = [] } = useSipPlans();

  // Per-plan market region (US stock vs IN stock vs crypto) decides the
  // timezone we render the next-run timestamp in. The cron itself is already
  // region-aware (09:15 IST for IN, 09:30 ET for US, anytime for crypto).
  const planRegion = (strategy: string | null, assetType: string): 'IN' | 'US' | 'CRYPTO' => {
    if (assetType === 'crypto') return 'CRYPTO';
    return strategy?.includes('market:US') ? 'US' : 'IN';
  };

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

  const fmtWhen = (iso: string | null, region: 'IN' | 'US' | 'CRYPTO') => {
    if (!iso) return 'Soon';
    const d = new Date(iso);
    const now = new Date();
    const diffMs = d.getTime() - now.getTime();
    if (diffMs <= 0) return region === 'CRYPTO' ? 'Due now' : 'Due now — runs at next market open';

    // Always render in the user's own local timezone — no market-zone (ET/IST) suffix.
    const locale = region === 'US' ? 'en-US' : 'en-IN';
    const time = d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });

    const zoneDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const dayDiff = Math.round((zoneDay(d) - zoneDay(now)) / 86_400_000);

    if (dayDiff === 0) return `Today, ${time}`;
    if (dayDiff === 1) return `Tomorrow, ${time}`;
    if (dayDiff > 1 && dayDiff < 7) {
      const weekday = d.toLocaleDateString(locale, { weekday: 'short' });
      return `${weekday}, ${time}`;
    }
    return `${d.toLocaleDateString(locale, { day: 'numeric', month: 'short' })}, ${time}`;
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
                  {formatCashINR(Number(p.monthly_budget), { decimals: 0 })} • {fmtWhen(p.next_run_at, planRegion(p.strategy, p.asset_type))}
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
