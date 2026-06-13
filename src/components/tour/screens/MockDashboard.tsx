import { TutorialScreen } from '../TutorialScreen';
import { useMockData } from '../TutorialMockDataProvider';
import { ArrowDown, ArrowUp, TrendingUp, Wallet, PieChart, BarChart3, Home, Sparkles } from 'lucide-react';

export function MockDashboard(_: { highlightId?: string }) {
  const { MOCK_INDICES, MOCK_STOCKS, MOCK_MOVERS } = useMockData();
  return (
    <TutorialScreen
      title="Algo Insight"
      bottomBar={
        <div className="flex items-center justify-around text-[10px] text-muted-foreground">
          {[
            { i: Home, l: 'Home' },
            { i: BarChart3, l: 'Charts' },
            { i: Sparkles, l: 'AI' },
            { i: PieChart, l: 'Portfolio' },
            { i: Wallet, l: 'More' },
          ].map(({ i: Icon, l }, idx) => (
            <div key={l} className={`flex flex-col items-center gap-0.5 py-1 ${idx === 0 ? 'text-primary' : ''}`}>
              <Icon size={16} />
              <span>{l}</span>
            </div>
          ))}
        </div>
      }
    >
      {/* Indices strip */}
      <div data-tour-id="indices" className="grid grid-cols-3 gap-2">
        {MOCK_INDICES.map((idx) => (
          <div key={idx.name} className="rounded-xl border bg-card p-2.5">
            <div className="text-[10px] uppercase text-muted-foreground tracking-wide">{idx.name}</div>
            <div className="text-sm font-semibold mt-0.5">{idx.value}</div>
            <div className={`text-[11px] font-medium ${idx.up ? 'text-emerald-500' : 'text-rose-500'}`}>{idx.change}</div>
          </div>
        ))}
      </div>

      {/* Featured AI card */}
      <div data-tour-id="ai-promo" className="rounded-2xl border bg-gradient-to-br from-primary/15 to-primary/0 p-3.5 flex items-center gap-3">
        <div className="h-10 w-10 rounded-xl bg-primary/20 flex items-center justify-center">
          <Sparkles className="text-primary" size={18} />
        </div>
        <div className="flex-1">
          <div className="text-sm font-semibold">AI Insights</div>
          <div className="text-xs text-muted-foreground">Bullish / Bearish bias with reasoning — observational only.</div>
        </div>
        <TrendingUp className="text-primary" size={18} />
      </div>

      {/* Stock cards */}
      <div>
        <div className="text-xs font-semibold text-muted-foreground mb-2">Watchlist</div>
        <div className="space-y-2">
          {MOCK_STOCKS.slice(0, 4).map((s, i) => (
            <div
              key={s.symbol}
              data-tour-id={i === 0 ? 'stock-card' : undefined}
              className="flex items-center justify-between rounded-xl border bg-card p-3"
            >
              <div>
                <div className="text-sm font-semibold">{s.symbol}</div>
                <div className="text-[11px] text-muted-foreground">{s.name}</div>
              </div>
              <div className="text-right">
                <div className="text-sm font-semibold">₹{s.price.toLocaleString('en-IN')}</div>
                <div className={`text-[11px] font-medium flex items-center justify-end gap-0.5 ${s.change >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                  {s.change >= 0 ? <ArrowUp size={10} /> : <ArrowDown size={10} />}
                  {Math.abs(s.change).toFixed(2)}%
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Movers */}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl border bg-card p-3">
          <div className="text-[11px] font-semibold text-emerald-500 mb-1">Top Gainers</div>
          {MOCK_MOVERS.gainers.map((m) => (
            <div key={m.symbol} className="flex justify-between text-[11px] py-0.5">
              <span>{m.symbol}</span><span className="text-emerald-500">+{m.change}%</span>
            </div>
          ))}
        </div>
        <div className="rounded-xl border bg-card p-3">
          <div className="text-[11px] font-semibold text-rose-500 mb-1">Top Losers</div>
          {MOCK_MOVERS.losers.map((m) => (
            <div key={m.symbol} className="flex justify-between text-[11px] py-0.5">
              <span>{m.symbol}</span><span className="text-rose-500">{m.change}%</span>
            </div>
          ))}
        </div>
      </div>
    </TutorialScreen>
  );
}
