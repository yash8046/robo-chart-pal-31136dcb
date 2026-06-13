import { TutorialScreen } from '../TutorialScreen';
import { useMockData } from '../TutorialMockDataProvider';
import { Sparkles, ArrowUp } from 'lucide-react';

/** Tiny inline SVG sparkline so the mock doesn't depend on any chart lib. */
function Sparkline({ points, color = 'hsl(var(--primary))' }: { points: number[]; color?: string }) {
  const w = 320, h = 110, p = 6;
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
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-[110px]">
      <defs>
        <linearGradient id="spark-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.35" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${path} L${w - p},${h - p} L${p},${h - p} Z`} fill="url(#spark-fill)" />
      <path d={path} fill="none" stroke={color} strokeWidth="2" />
    </svg>
  );
}

export function MockStockDetail({ highlightId: _hl }: { highlightId?: string }) {
  const { MOCK_FEATURED, MOCK_CHART_POINTS } = useMockData();
  return (
    <TutorialScreen title={MOCK_FEATURED.symbol}>
      <div className="rounded-2xl border bg-card p-3">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm font-semibold">{MOCK_FEATURED.name}</div>
            <div className="text-[11px] text-muted-foreground">{MOCK_FEATURED.sector} · NSE</div>
          </div>
          <div className="text-right">
            <div className="text-base font-semibold">₹{MOCK_FEATURED.price.toLocaleString('en-IN')}</div>
            <div className="text-[11px] text-emerald-500 flex items-center justify-end gap-0.5">
              <ArrowUp size={10} />+{MOCK_FEATURED.change}%
            </div>
          </div>
        </div>
        <div className="mt-2 -mx-1">
          <Sparkline points={MOCK_CHART_POINTS} />
        </div>
        <div className="mt-1 flex gap-1 text-[10px]">
          {['1D', '1W', '1M', '3M', '1Y', 'ALL'].map((t, i) => (
            <div key={t} className={`px-2 py-0.5 rounded-md ${i === 2 ? 'bg-primary/15 text-primary' : 'text-muted-foreground'}`}>{t}</div>
          ))}
        </div>
      </div>

      {/* Action buttons */}
      <div className="grid grid-cols-2 gap-2">
        <button
          data-tour-id="ai-button"
          className="rounded-xl bg-gradient-to-br from-primary to-primary/70 text-primary-foreground py-3 text-sm font-semibold flex items-center justify-center gap-1.5 shadow-lg shadow-primary/30"
        >
          <Sparkles size={16} /> Generate AI Insight
        </button>
        <button
          data-tour-id="paper-trade-button"
          className="rounded-xl border bg-card py-3 text-sm font-semibold"
        >
          Paper Trade
        </button>
      </div>

      <div className="rounded-2xl border bg-card p-3">
        <div className="text-xs font-semibold mb-2">Key Stats</div>
        <div className="grid grid-cols-2 gap-y-1.5 text-[11px]">
          {[
            ['Open', '₹2,810.00'], ['Prev Close', '₹2,791.20'],
            ['Day High', '₹2,855.40'], ['Day Low', '₹2,798.10'],
            ['52W High', '₹3,025.00'], ['52W Low', '₹2,210.50'],
            ['Volume', '8.42M'], ['Mkt Cap', '₹19.2L Cr'],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between pr-3">
              <span className="text-muted-foreground">{k}</span><span className="font-medium">{v}</span>
            </div>
          ))}
        </div>
      </div>
    </TutorialScreen>
  );
}
