import { useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useStockDetails, type StatementRow } from '@/hooks/useStockDetails';
import { getActiveCurrency, getCachedUsdToInrRate } from '@/lib/exchangeRate';
import { cn } from '@/lib/utils';

type StatementType = 'income' | 'balance' | 'cashflow';
type Period = 'annual' | 'quarterly';

const STATEMENT_TABS: { id: StatementType; label: string }[] = [
  { id: 'income', label: 'Income' },
  { id: 'balance', label: 'Balance Sheet' },
  { id: 'cashflow', label: 'Cash Flow' },
];

interface RowDef {
  label: string;
  key: keyof StatementRow;
  strong?: boolean;
  indent?: boolean;
}

const INCOME_ROWS: RowDef[] = [
  { label: 'Revenue', key: 'totalRevenue', strong: true },
  { label: 'Cost of Revenue', key: 'costOfRevenue', indent: true },
  { label: 'Gross Profit', key: 'grossProfit' },
  { label: 'Operating Income', key: 'operatingIncome' },
  { label: 'EBITDA', key: 'ebitda' },
  { label: 'EBIT', key: 'ebit' },
  { label: 'Net Income', key: 'netIncome', strong: true },
  { label: 'EPS (Diluted)', key: 'eps' },
];

const BALANCE_ROWS: RowDef[] = [
  { label: 'Total Assets', key: 'totalAssets', strong: true },
  { label: 'Current Assets', key: 'totalCurrentAssets', indent: true },
  { label: 'Cash', key: 'cash', indent: true },
  { label: 'Total Liabilities', key: 'totalLiab', strong: true },
  { label: 'Current Liab.', key: 'totalCurrentLiabilities', indent: true },
  { label: 'Long-Term Debt', key: 'longTermDebt', indent: true },
  { label: 'Shareholder Equity', key: 'totalStockholderEquity', strong: true },
];

const CASHFLOW_ROWS: RowDef[] = [
  { label: 'Operating Cash Flow', key: 'operatingCashflow', strong: true },
  { label: 'Investing Cash Flow', key: 'investingCashflow' },
  { label: 'Financing Cash Flow', key: 'financingCashflow' },
  { label: 'Capital Expenditures', key: 'capitalExpenditures', indent: true },
  { label: 'Free Cash Flow', key: 'freeCashflow', strong: true },
];

const ROW_MAP: Record<StatementType, RowDef[]> = {
  income: INCOME_ROWS,
  balance: BALANCE_ROWS,
  cashflow: CASHFLOW_ROWS,
};

export function StockDetailFinancials({
  symbol,
  sourceCurrency,
}: {
  symbol: string;
  sourceCurrency: 'INR' | 'USD';
}) {
  const { data, loading, error } = useStockDetails(symbol);
  const [statement, setStatement] = useState<StatementType>('income');
  const [period, setPeriod] = useState<Period>('annual');

  const rows = ROW_MAP[statement];
  const periods: StatementRow[] = useMemo(() => {
    if (!data) return [];
    const list = data.statements[statement][period] || [];
    // Most recent first
    return [...list].sort((a, b) => (b.endDate ?? 0) - (a.endDate ?? 0)).slice(0, 4);
  }, [data, statement, period]);

  const fmtAmount = (v: number | null | undefined, isEps: boolean): string => {
    if (v == null || !Number.isFinite(v)) return '—';
    const active = getActiveCurrency();
    const rate = getCachedUsdToInrRate() || 85.5;
    // Statement values are in the source currency of the stock. Convert to
    // active display currency; compact large numbers with regional units.
    let displayVal = v;
    let sym = sourceCurrency === 'INR' ? '₹' : '$';
    if (sourceCurrency !== active) {
      if (sourceCurrency === 'USD' && active === 'INR') { displayVal = v * rate; sym = '₹'; }
      else if (sourceCurrency === 'INR' && active === 'USD') { displayVal = v / rate; sym = '$'; }
    } else {
      sym = active === 'INR' ? '₹' : '$';
    }
    if (isEps) {
      const locale = sym === '₹' ? 'en-IN' : 'en-US';
      return `${sym}${displayVal.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    }
    const abs = Math.abs(displayVal);
    const sign = displayVal < 0 ? '-' : '';
    if (sym === '₹') {
      if (abs >= 1e12) return `${sign}₹${(abs / 1e12).toFixed(2)}T`;
      if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toFixed(2)}Cr`;
      if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toFixed(2)}L`;
      return `${sign}₹${abs.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
    }
    if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
    if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
    if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
    if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(2)}K`;
    return `${sign}$${abs.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  };

  const fmtHeader = (unix: number | null | undefined): string => {
    if (!unix) return '—';
    const d = new Date(unix * 1000);
    if (period === 'annual') return `FY ${d.getFullYear()}`;
    const q = Math.floor(d.getMonth() / 3) + 1;
    return `Q${q} ${d.getFullYear()}`;
  };

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-16 text-muted-foreground/70">
        <Loader2 className="w-5 h-5 animate-spin mr-2" />
        <span className="text-sm">Loading financials…</span>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-2xl bg-card/40 p-6 text-center text-sm text-muted-foreground/70">
        Financial statements temporarily unavailable.
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="space-y-4">
      {/* Statement selector */}
      <div className="flex gap-1.5 rounded-2xl bg-card/40 p-1">
        {STATEMENT_TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setStatement(t.id)}
            className={cn(
              'flex-1 py-2 rounded-xl text-[11px] font-bold transition-colors',
              statement === t.id ? 'bg-primary/25 text-primary' : 'text-muted-foreground/70 hover:text-foreground/80',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Period toggle */}
      <div className="flex gap-1.5 justify-end">
        {(['annual', 'quarterly'] as Period[]).map((p) => (
          <button
            key={p}
            onClick={() => setPeriod(p)}
            className={cn(
              'px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border transition-colors',
              period === p
                ? 'bg-primary/15 text-primary border-primary/35'
                : 'bg-transparent text-muted-foreground/70 border-border/30 hover:text-foreground/80',
            )}
          >
            {p}
          </button>
        ))}
      </div>

      {periods.length === 0 ? (
        <div className="rounded-2xl bg-card/40 p-6 text-center text-sm text-muted-foreground/70">
          No {period} data available for this statement.
        </div>
      ) : (
        <div className="rounded-2xl bg-card/40 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-[11px]">
              <thead>
                <tr className="border-b border-border/15">
                  <th className="text-left px-3 py-2.5 font-semibold text-muted-foreground/70 sticky left-0 bg-card/60 backdrop-blur-sm">
                    Metric
                  </th>
                  {periods.map((p, i) => (
                    <th key={i} className="text-right px-3 py-2.5 font-semibold text-muted-foreground/70 whitespace-nowrap min-w-[90px]">
                      {fmtHeader(p.endDate)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const isEps = row.key === 'eps';
                  return (
                    <tr key={row.label} className="border-b border-border/10 last:border-b-0">
                      <td
                        className={cn(
                          'px-3 py-2.5 sticky left-0 bg-card/60 backdrop-blur-sm text-foreground/85',
                          row.indent && 'pl-6 text-muted-foreground/70',
                          row.strong && 'font-bold text-foreground',
                        )}
                      >
                        {row.label}
                      </td>
                      {periods.map((p, i) => (
                        <td
                          key={i}
                          className={cn(
                            'px-3 py-2.5 text-right font-mono whitespace-nowrap',
                            row.strong ? 'font-bold text-foreground' : 'text-foreground/80',
                          )}
                        >
                          {fmtAmount(p[row.key] as number | null | undefined, isEps)}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <p className="px-1 text-[10px] text-muted-foreground/50 leading-snug">
        Financials sourced from Yahoo Finance. Amounts shown in {getActiveCurrency() === 'INR' ? '₹' : '$'} converted from {sourceCurrency}.
      </p>
    </div>
  );
}
