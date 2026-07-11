import { useMemo, useState } from 'react';
import { Loader2, Building2, Globe, Users, MapPin, ChevronDown } from 'lucide-react';
import { useStockDetails } from '@/hooks/useStockDetails';
import { formatMoneyINR, getActiveCurrency, getCachedUsdToInrRate } from '@/lib/exchangeRate';
import { cn } from '@/lib/utils';

/**
 * Groww-style Fundamentals tab. Company profile card + Valuation / Trading /
 * Growth metric grids. Source amounts arrive in the stock's native currency;
 * for US tickers we convert INR-displayed values via the live FX rate helper.
 */
export function StockDetailFundamentals({
  symbol,
  sourceCurrency,
}: {
  symbol: string;
  sourceCurrency: 'INR' | 'USD';
}) {
  const { data, loading, error } = useStockDetails(symbol);
  const [descOpen, setDescOpen] = useState(false);

  // Convert a raw upstream amount (in sourceCurrency) to INR internal units,
  // then formatMoneyINR handles the active-currency display swap.
  const toInr = (v?: number | null): number | null => {
    if (v == null || !Number.isFinite(v)) return null;
    if (sourceCurrency === 'INR') return v;
    return v * (getCachedUsdToInrRate() || 85.5);
  };

  const bigMoney = (v?: number | null): string => {
    const inr = toInr(v);
    if (inr == null) return '—';
    const active = getActiveCurrency();
    if (active === 'USD') {
      const usd = inr / (getCachedUsdToInrRate() || 85.5);
      const abs = Math.abs(usd);
      if (abs >= 1e12) return `$${(usd / 1e12).toFixed(2)}T`;
      if (abs >= 1e9) return `$${(usd / 1e9).toFixed(2)}B`;
      if (abs >= 1e6) return `$${(usd / 1e6).toFixed(2)}M`;
      if (abs >= 1e3) return `$${(usd / 1e3).toFixed(2)}K`;
      return `$${usd.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
    }
    const abs = Math.abs(inr);
    if (abs >= 1e12) return `₹${(inr / 1e12).toFixed(2)}T`;
    if (abs >= 1e7) return `₹${(inr / 1e7).toFixed(2)}Cr`;
    if (abs >= 1e5) return `₹${(inr / 1e5).toFixed(2)}L`;
    return `₹${inr.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
  };

  const pct = (v?: number | null, mul = 100) =>
    v == null || !Number.isFinite(v) ? '—' : `${(v * mul).toFixed(2)}%`;

  const num = (v?: number | null, d = 2) =>
    v == null || !Number.isFinite(v) ? '—' : v.toFixed(d);

  const money = (v?: number | null) => {
    const inr = toInr(v);
    return inr == null ? '—' : formatMoneyINR(inr);
  };

  const compactVolume = (v?: number | null) => {
    if (v == null || !Number.isFinite(v)) return '—';
    if (v >= 1e7) return `${(v / 1e7).toFixed(2)}Cr`;
    if (v >= 1e5) return `${(v / 1e5).toFixed(2)}L`;
    if (v >= 1e3) return `${(v / 1e3).toFixed(1)}K`;
    return v.toLocaleString('en-IN');
  };

  const valuation = useMemo(() => data ? [
    { label: 'Market Cap', value: bigMoney(data.valuation.marketCap) },
    { label: 'Enterprise Value', value: bigMoney(data.valuation.enterpriseValue) },
    { label: 'P/E (TTM)', value: num(data.valuation.trailingPE) },
    { label: 'Forward P/E', value: num(data.valuation.forwardPE) },
    { label: 'PEG Ratio', value: num(data.valuation.pegRatio) },
    { label: 'Price/Book', value: num(data.valuation.priceToBook) },
    { label: 'Price/Sales', value: num(data.valuation.priceToSales) },
    { label: 'EV/EBITDA', value: num(data.valuation.evToEbitda) },
  ] : [], [data]);

  const trading = useMemo(() => data ? [
    { label: 'Beta', value: num(data.trading.beta) },
    { label: '52W High', value: money(data.trading.fiftyTwoWeekHigh) },
    { label: '52W Low', value: money(data.trading.fiftyTwoWeekLow) },
    { label: 'Avg Volume', value: compactVolume(data.trading.avgVolume) },
    { label: 'Avg Vol (10D)', value: compactVolume(data.trading.avgVolume10Day) },
    { label: 'Div Yield', value: pct(data.trading.dividendYield) },
    { label: 'Div Rate', value: money(data.trading.dividendRate) },
    { label: 'Payout Ratio', value: pct(data.trading.payoutRatio) },
    { label: 'Shares Out', value: compactVolume(data.trading.sharesOutstanding) },
    { label: 'Insider Hold', value: pct(data.trading.heldPercentInsiders) },
    { label: 'Instl. Hold', value: pct(data.trading.heldPercentInstitutions) },
  ] : [], [data]);

  const growth = useMemo(() => data ? [
    { label: 'EPS (TTM)', value: money(data.growth.trailingEps) },
    { label: 'Forward EPS', value: money(data.growth.forwardEps) },
    { label: 'Revenue Growth', value: pct(data.growth.revenueGrowth) },
    { label: 'Earnings Growth', value: pct(data.growth.earningsGrowth) },
    { label: 'Qtr Earnings Growth', value: pct(data.growth.earningsQuarterlyGrowth) },
    { label: 'Gross Margin', value: pct(data.growth.grossMargins) },
    { label: 'Operating Margin', value: pct(data.growth.operatingMargins) },
    { label: 'Profit Margin', value: pct(data.growth.profitMargins) },
    { label: 'ROE', value: pct(data.growth.returnOnEquity) },
    { label: 'ROA', value: pct(data.growth.returnOnAssets) },
    { label: 'Debt/Equity', value: num(data.growth.debtToEquity) },
    { label: 'Current Ratio', value: num(data.growth.currentRatio) },
  ] : [], [data]);

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-16 text-muted-foreground/70">
        <Loader2 className="w-5 h-5 animate-spin mr-2" />
        <span className="text-sm">Loading fundamentals…</span>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-2xl bg-card/40 p-6 text-center text-sm text-muted-foreground/70">
        Fundamentals data temporarily unavailable.
      </div>
    );
  }

  if (!data) return null;

  const p = data.profile;

  return (
    <div className="space-y-5">
      {/* Company profile */}
      {(p.longName || p.sector || p.description) && (
        <div className="rounded-2xl bg-card/40 p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-primary" />
            <p className="text-[10px] font-bold text-muted-foreground/60 uppercase tracking-wider">Company Profile</p>
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-[11px]">
            {p.sector && <ProfileRow label="Sector" value={p.sector} />}
            {p.industry && <ProfileRow label="Industry" value={p.industry} />}
            {p.employees != null && (
              <ProfileRow label="Employees" value={p.employees.toLocaleString('en-IN')} icon={<Users className="w-3 h-3" />} />
            )}
            {(p.city || p.country) && (
              <ProfileRow label="HQ" value={[p.city, p.country].filter(Boolean).join(', ')} icon={<MapPin className="w-3 h-3" />} />
            )}
            {p.website && (
              <div className="col-span-2 flex items-center gap-1.5 text-primary">
                <Globe className="w-3 h-3" />
                <a href={p.website} target="_blank" rel="noopener noreferrer" className="truncate hover:underline">
                  {p.website.replace(/^https?:\/\//, '')}
                </a>
              </div>
            )}
          </div>
          {p.description && (
            <div>
              <button
                type="button"
                onClick={() => setDescOpen((v) => !v)}
                className="flex items-center gap-1 text-[10px] font-bold text-primary uppercase tracking-wider"
              >
                {descOpen ? 'Hide' : 'About'}
                <ChevronDown className={cn('w-3 h-3 transition-transform', descOpen && 'rotate-180')} />
              </button>
              {descOpen && (
                <p className="mt-2 text-[11px] text-muted-foreground/80 leading-relaxed">{p.description}</p>
              )}
            </div>
          )}
        </div>
      )}

      <MetricSection title="Valuation" rows={valuation} />
      <MetricSection title="Trading" rows={trading} />
      <MetricSection title="Growth & Profitability" rows={growth} />

      <p className="px-1 text-[10px] text-muted-foreground/50 leading-snug">
        Fundamentals sourced from Yahoo Finance. For informational purposes only — not investment advice.
      </p>
    </div>
  );
}

function ProfileRow({ label, value, icon }: { label: string; value: string; icon?: React.ReactNode }) {
  return (
    <>
      <span className="text-muted-foreground/60 uppercase tracking-wider text-[9px] font-semibold flex items-center gap-1">
        {icon}{label}
      </span>
      <span className="text-right font-semibold text-foreground/85 truncate">{value}</span>
    </>
  );
}

function MetricSection({ title, rows }: { title: string; rows: { label: string; value: string }[] }) {
  const filtered = rows.filter((r) => r.value !== '—');
  if (!filtered.length) return null;
  return (
    <div>
      <p className="text-xs font-bold text-foreground/70 uppercase tracking-wider mb-3 px-1">{title}</p>
      <div className="grid grid-cols-2 gap-2.5">
        {filtered.map((r) => (
          <div key={r.label} className="rounded-2xl bg-card/40 p-3 space-y-1">
            <p className="text-[9px] text-muted-foreground/60 uppercase tracking-wider font-semibold">{r.label}</p>
            <p className="font-mono text-sm font-black text-foreground">{r.value}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
