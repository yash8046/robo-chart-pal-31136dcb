import { TutorialScreen } from '../TutorialScreen';
import { useMockData } from '../TutorialMockDataProvider';
import { Activity, BarChart3, Layers } from 'lucide-react';

export function MockMarketAnalysis(_: { highlightId?: string }) {
  const { MOCK_INDICES, MOCK_MOVERS } = useMockData();
  return (
    <TutorialScreen title="Market Analysis">
      <div data-tour-id="market-pulse" className="rounded-2xl border bg-card p-3">
        <div className="flex items-center gap-2 mb-2">
          <Activity size={14} className="text-primary" />
          <div className="text-sm font-semibold">Market Pulse</div>
        </div>
        <div className="grid grid-cols-3 gap-2 text-center">
          {MOCK_INDICES.map((i) => (
            <div key={i.name} className="rounded-lg bg-muted/40 p-2">
              <div className="text-[10px] text-muted-foreground">{i.name}</div>
              <div className="text-sm font-semibold mt-0.5">{i.value}</div>
              <div className={`text-[11px] ${i.up ? 'text-emerald-500' : 'text-rose-500'}`}>{i.change}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border bg-card p-3">
        <div className="flex items-center gap-2 mb-2">
          <Layers size={14} className="text-primary" />
          <div className="text-sm font-semibold">Sector Heatmap</div>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {[
            ['IT', 1.4], ['Banking', -0.5], ['Auto', -1.2],
            ['Energy', 1.8], ['Pharma', 0.7], ['FMCG', 0.1],
            ['Telecom', 0.6], ['Metals', -0.9], ['Realty', 2.1],
          ].map(([name, v]) => {
            const up = (v as number) >= 0;
            return (
              <div
                key={name as string}
                className={`rounded-md p-2 text-[10px] ${up ? 'bg-emerald-500/15 text-emerald-500' : 'bg-rose-500/15 text-rose-500'}`}
              >
                <div className="font-medium">{name}</div>
                <div>{up ? '+' : ''}{v}%</div>
              </div>
            );
          })}
        </div>
      </div>

      <div data-tour-id="movers-panel" className="rounded-2xl border bg-card p-3">
        <div className="flex items-center gap-2 mb-2">
          <BarChart3 size={14} className="text-primary" />
          <div className="text-sm font-semibold">Top Movers</div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <div className="text-[11px] font-semibold text-emerald-500 mb-1">Gainers</div>
            {MOCK_MOVERS.gainers.map((m) => (
              <div key={m.symbol} className="flex justify-between text-[11px] py-0.5">
                <span>{m.symbol}</span><span className="text-emerald-500">+{m.change}%</span>
              </div>
            ))}
          </div>
          <div>
            <div className="text-[11px] font-semibold text-rose-500 mb-1">Losers</div>
            {MOCK_MOVERS.losers.map((m) => (
              <div key={m.symbol} className="flex justify-between text-[11px] py-0.5">
                <span>{m.symbol}</span><span className="text-rose-500">{m.change}%</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </TutorialScreen>
  );
}
