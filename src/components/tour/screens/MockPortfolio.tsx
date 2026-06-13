import { TutorialScreen } from '../TutorialScreen';
import { useMockData } from '../TutorialMockDataProvider';
import { TrendingUp, Trophy, Wallet } from 'lucide-react';

function GrowthChart({ points }: { points: number[] }) {
  const w = 320, h = 100, p = 6;
  const min = Math.min(...points), max = Math.max(...points);
  const span = max - min || 1;
  const step = (w - p * 2) / (points.length - 1);
  const path = points
    .map((v, i) => {
      const x = p + i * step;
      const y = p + (h - p * 2) * (1 - (v - min) / span);
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-[100px]">
      <defs>
        <linearGradient id="growth-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity="0.4" />
          <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${path} L${w - p},${h - p} L${p},${h - p} Z`} fill="url(#growth-fill)" />
      <path d={path} fill="none" stroke="hsl(var(--primary))" strokeWidth="2" />
    </svg>
  );
}

export function MockPortfolio(_: { highlightId?: string }) {
  const { MOCK_PORTFOLIO: p, MOCK_GROWTH } = useMockData();
  return (
    <TutorialScreen title="Portfolio">
      <div data-tour-id="portfolio-summary" className="rounded-2xl border bg-gradient-to-br from-primary/15 to-transparent p-4">
        <div className="text-[11px] uppercase tracking-wider text-muted-foreground">Total Value</div>
        <div className="text-2xl font-bold mt-0.5">₹{p.totalValue.toLocaleString('en-IN')}</div>
        <div className="text-[12px] text-emerald-500 font-medium mt-0.5">
          +₹{p.pnl.toLocaleString('en-IN')} · +{p.pnlPct}%
        </div>
        <div className="mt-2"><GrowthChart points={MOCK_GROWTH} /></div>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-xl border bg-card p-2.5">
          <div className="flex items-center gap-1 text-[10px] text-muted-foreground"><Wallet size={11} />Invested</div>
          <div className="text-sm font-semibold mt-0.5">₹{(p.invested / 1000).toFixed(0)}k</div>
        </div>
        <div className="rounded-xl border bg-card p-2.5">
          <div className="flex items-center gap-1 text-[10px] text-muted-foreground"><TrendingUp size={11} />Returns</div>
          <div className="text-sm font-semibold mt-0.5 text-emerald-500">+{p.pnlPct}%</div>
        </div>
        <div data-tour-id="winrate" className="rounded-xl border bg-card p-2.5">
          <div className="flex items-center gap-1 text-[10px] text-muted-foreground"><Trophy size={11} />Win Rate</div>
          <div className="text-sm font-semibold mt-0.5">{p.winRate}%</div>
        </div>
      </div>

      <div className="rounded-2xl border bg-card p-3">
        <div className="text-xs font-semibold mb-2">Open Positions</div>
        <div className="space-y-2">
          {p.positions.map((pos) => (
            <div key={pos.symbol} className="flex items-center justify-between text-[12px]">
              <div>
                <div className="font-semibold">{pos.symbol}</div>
                <div className="text-[10px] text-muted-foreground">Qty {pos.qty} · Avg ₹{pos.avg}</div>
              </div>
              <div className="text-right">
                <div className="font-semibold">₹{pos.ltp.toFixed(2)}</div>
                <div className={`text-[11px] ${pos.pnl >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                  {pos.pnl >= 0 ? '+' : ''}₹{pos.pnl.toLocaleString('en-IN')}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </TutorialScreen>
  );
}
