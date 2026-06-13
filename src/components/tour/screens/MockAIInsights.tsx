import { TutorialScreen } from '../TutorialScreen';
import { useMockData } from '../TutorialMockDataProvider';
import { Sparkles, ShieldAlert, TrendingUp, Target, Activity } from 'lucide-react';

export function MockAIInsights(_: { highlightId?: string }) {
  const { MOCK_AI_ANALYSIS: a } = useMockData();
  return (
    <TutorialScreen title="AI Insight · RELIANCE">
      {/* Hero gauge */}
      <div data-tour-id="ai-summary" className="rounded-2xl border bg-gradient-to-br from-primary/15 to-transparent p-4">
        <div className="flex items-center gap-2 text-xs text-primary uppercase tracking-wider font-semibold">
          <Sparkles size={14} /> AI Insight · Observational
        </div>
        <div className="mt-2 flex items-end justify-between">
          <div>
            <div className="text-[11px] text-muted-foreground">Overall Bias</div>
            <div className="text-2xl font-bold text-emerald-500">{a.bias}</div>
          </div>
          <div className="text-right">
            <div className="text-[11px] text-muted-foreground">Confidence</div>
            <div className="text-2xl font-bold">{a.confidence}%</div>
          </div>
        </div>
        <div className="mt-3 h-2 rounded-full bg-muted overflow-hidden">
          <div className="h-full bg-gradient-to-r from-emerald-500 to-primary" style={{ width: `${a.confidence}%` }} />
        </div>
      </div>

      {/* Support / Resistance */}
      <div data-tour-id="levels" className="grid grid-cols-2 gap-2">
        <div className="rounded-xl border bg-card p-3">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-500 mb-1">
            <Target size={12} /> Supports
          </div>
          {a.supports.map((s) => (
            <div key={s} className="flex justify-between text-[12px] py-0.5">
              <span className="text-muted-foreground">S{a.supports.indexOf(s) + 1}</span>
              <span className="font-medium">₹{s.toLocaleString('en-IN')}</span>
            </div>
          ))}
        </div>
        <div className="rounded-xl border bg-card p-3">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-rose-500 mb-1">
            <Target size={12} /> Resistances
          </div>
          {a.resistances.map((r) => (
            <div key={r} className="flex justify-between text-[12px] py-0.5">
              <span className="text-muted-foreground">R{a.resistances.indexOf(r) + 1}</span>
              <span className="font-medium">₹{r.toLocaleString('en-IN')}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Risk */}
      <div data-tour-id="risk" className="rounded-2xl border bg-card p-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-semibold">
            <ShieldAlert size={14} className="text-amber-500" /> Risk Score
          </div>
          <div className="text-xs font-semibold text-amber-500">{a.riskScore}</div>
        </div>
        <div className="mt-2 h-2 rounded-full bg-muted overflow-hidden">
          <div className="h-full bg-gradient-to-r from-emerald-500 via-amber-500 to-rose-500" style={{ width: `${a.riskValue}%` }} />
        </div>
      </div>

      {/* Indicators */}
      <div className="rounded-2xl border bg-card p-3">
        <div className="flex items-center gap-1.5 text-xs font-semibold mb-2">
          <Activity size={14} className="text-primary" /> Technical Indicators
        </div>
        <div className="grid grid-cols-2 gap-y-1.5 text-[11px]">
          {a.indicators.map((ind) => (
            <div key={ind.name} className="flex justify-between pr-2">
              <span className="text-muted-foreground">{ind.name}</span>
              <span className={`font-medium ${ind.tone === 'bullish' ? 'text-emerald-500' : (ind.tone as string) === 'bearish' ? 'text-rose-500' : ''}`}>
                {ind.value}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Insights */}
      <div data-tour-id="key-insights" className="rounded-2xl border bg-card p-3">
        <div className="flex items-center gap-1.5 text-xs font-semibold mb-2">
          <TrendingUp size={14} className="text-primary" /> Key AI Insights
        </div>
        <ul className="space-y-1.5 text-[12px] text-muted-foreground leading-snug">
          {a.insights.map((line, idx) => (
            <li key={idx} className="flex gap-2">
              <span className="text-primary mt-0.5">•</span><span>{line}</span>
            </li>
          ))}
        </ul>
      </div>
    </TutorialScreen>
  );
}
