import { formatINR, formatMoneyINR, formatCompactINR as formatCompact } from '@/lib/exchangeRate';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';
import { useState, useMemo } from 'react';
import { Calculator, TrendingUp } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { simulateSipReturns, type SipType, type RiskLevel } from '@/lib/sipEngine';

Cr`;
  if (Math.abs(n) >= 1e5) return `₹${(n / 1e5).toFixed(2)}L`;
  return formatMoneyINR(n, { decimals: 0 });
}

export default function SipReturnCalculator() {
  const [monthly, setMonthly] = useState('5000');
  const [months, setMonths] = useState('36');
  const [expectedReturn, setExpectedReturn] = useState('12'); // annual %
  const [showResult, setShowResult] = useState(false);

  const result = useMemo(() => {
    if (!showResult) return null;
    const m = Number(monthly) || 5000;
    const n = Number(months) || 36;
    const annualRate = (Number(expectedReturn) || 12) / 100;
    const monthlyRate = annualRate / 12;

    // Standard SIP formula: FV = P × [((1+r)^n - 1) / r] × (1+r)
    const totalInvested = m * n;
    const fv = monthlyRate > 0
      ? m * ((Math.pow(1 + monthlyRate, n) - 1) / monthlyRate) * (1 + monthlyRate)
      : totalInvested;
    const profit = fv - totalInvested;
    const profitPct = totalInvested > 0 ? (profit / totalInvested) * 100 : 0;
    const years = n / 12;
    const cagr = years > 0 && totalInvested > 0
      ? (Math.pow(fv / totalInvested, 1 / years) - 1) * 100
      : 0;

    // Generate chart data
    const chartData: { month: number; invested: number; value: number }[] = [];
    let cumInvested = 0;
    for (let i = 1; i <= n; i++) {
      cumInvested += m;
      const val = monthlyRate > 0
        ? m * ((Math.pow(1 + monthlyRate, i) - 1) / monthlyRate) * (1 + monthlyRate)
        : cumInvested;
      chartData.push({ month: i, invested: cumInvested, value: val });
    }

    return { totalInvested, finalValue: fv, profit, profitPct, cagr, chartData };
  }, [showResult, monthly, months, expectedReturn]);

  return (
    <div className="rounded-2xl bg-card/40 p-4 space-y-4">
      <div className="flex items-center gap-2">
        <Calculator className="w-4 h-4 text-primary" />
        <h3 className="text-sm font-bold text-foreground">SIP Calculator</h3>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="space-y-1">
          <label className="text-[9px] uppercase tracking-wider text-muted-foreground/50 font-semibold">Monthly ₹</label>
          <Input
            type="number"
            value={monthly}
            onChange={e => { setMonthly(e.target.value); setShowResult(false); }}
            className="bg-muted/20 border-border/20 rounded-xl h-9 text-xs font-mono"
          />
        </div>
        <div className="space-y-1">
          <label className="text-[9px] uppercase tracking-wider text-muted-foreground/50 font-semibold">Months</label>
          <Input
            type="number"
            value={months}
            onChange={e => { setMonths(e.target.value); setShowResult(false); }}
            className="bg-muted/20 border-border/20 rounded-xl h-9 text-xs font-mono"
          />
        </div>
        <div className="space-y-1">
          <label className="text-[9px] uppercase tracking-wider text-muted-foreground/50 font-semibold">Return %</label>
          <Input
            type="number"
            value={expectedReturn}
            onChange={e => { setExpectedReturn(e.target.value); setShowResult(false); }}
            className="bg-muted/20 border-border/20 rounded-xl h-9 text-xs font-mono"
          />
        </div>
      </div>

      <Button
        onClick={() => setShowResult(true)}
        className="w-full h-10 rounded-xl text-xs font-bold"
        variant={showResult ? 'secondary' : 'default'}
      >
        {showResult ? 'Recalculate' : 'Calculate Returns'}
      </Button>

      {result && (
        <div className="space-y-3 animate-in fade-in duration-300">
          {/* Results Grid */}
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl bg-muted/20 p-3 space-y-0.5">
              <p className="text-[9px] text-muted-foreground/40 uppercase tracking-wider">Invested</p>
              <p className="font-mono text-sm font-bold text-foreground/80">{formatCompact(result.totalInvested)}</p>
            </div>
            <div className="rounded-xl bg-muted/20 p-3 space-y-0.5">
              <p className="text-[9px] text-muted-foreground/40 uppercase tracking-wider">Final Value</p>
              <p className="font-mono text-sm font-bold text-gain">{formatCompact(result.finalValue)}</p>
            </div>
            <div className="rounded-xl bg-muted/20 p-3 space-y-0.5">
              <p className="text-[9px] text-muted-foreground/40 uppercase tracking-wider">Profit</p>
              <p className={`font-mono text-sm font-bold ${result.profit >= 0 ? 'text-gain' : 'text-loss'}`}>
                {result.profit >= 0 ? '+' : ''}{formatCompact(result.profit)} ({result.profitPct.toFixed(1)}%)
              </p>
            </div>
            <div className="rounded-xl bg-muted/20 p-3 space-y-0.5">
              <p className="text-[9px] text-muted-foreground/40 uppercase tracking-wider">CAGR</p>
              <p className="font-mono text-sm font-bold text-primary">{result.cagr.toFixed(1)}%</p>
            </div>
          </div>

          {/* Simple Growth Bar */}
          <div className="space-y-1.5">
            <div className="flex justify-between text-[9px] text-muted-foreground/50">
              <span>Invested</span>
              <span>Returns</span>
            </div>
            <div className="h-3 rounded-full bg-muted/30 overflow-hidden flex">
              <div
                className="h-full bg-primary/60 rounded-l-full"
                style={{ width: `${(result.totalInvested / result.finalValue) * 100}%` }}
              />
              <div
                className="h-full bg-gain/60 rounded-r-full"
                style={{ width: `${(result.profit / result.finalValue) * 100}%` }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
