import { motion } from 'framer-motion';
import { Activity, AlertTriangle, PieChart, TrendingDown, Trophy, Brain, Sparkles, BarChart3, FileText } from 'lucide-react';
import type { BotMode } from '@/hooks/useAlgoBot';
import { COST_BY_MODE } from '@/lib/algoBotClassifier';

export interface QuickAction {
  id: string;
  label: string;
  prompt: string;
  mode: BotMode;
  icon: React.ReactNode;
  attachHealth?: boolean;
  attachRedFlags?: boolean;
}

export const QUICK_ACTIONS: QuickAction[] = [
  { id: 'analyze', label: 'Analyze Portfolio', prompt: 'Generate a detailed portfolio analysis covering health, risk, diversification, and what stands out.', mode: 'report', icon: <Activity className="w-3 h-3" />, attachHealth: true },
  { id: 'redflags', label: 'Detect Red Flags', prompt: 'Generate a detailed red-flag report for my portfolio and explain the top concerns clearly.', mode: 'report', icon: <AlertTriangle className="w-3 h-3" />, attachRedFlags: true },
  { id: 'diversify', label: 'Improve Diversification', prompt: 'Suggest ways to improve diversification in my paper portfolio.', mode: 'analyze', icon: <PieChart className="w-3 h-3" /> },
  { id: 'loss', label: 'Explain Today\u2019s Loss', prompt: 'Explain why my portfolio might be down today based on the holdings I have.', mode: 'chat', icon: <TrendingDown className="w-3 h-3" /> },
  { id: 'best', label: 'Best Performing Trade', prompt: 'Which of my current positions is performing best and why might that be?', mode: 'chat', icon: <Trophy className="w-3 h-3" /> },
  { id: 'risk', label: 'Risk Breakdown', prompt: 'Give me a risk breakdown of my paper portfolio: concentration, volatility exposure, and cash buffer.', mode: 'analyze', icon: <BarChart3 className="w-3 h-3" /> },
  { id: 'mood', label: 'Market Mood', prompt: 'What is the current market mood for the Indian and US markets in 5 short bullets?', mode: 'chat', icon: <Sparkles className="w-3 h-3" /> },
  { id: 'psych', label: 'Trading Psychology', prompt: 'Give me 3 quick trading psychology tips for paper traders.', mode: 'chat', icon: <Brain className="w-3 h-3" /> },
  { id: 'report', label: 'Full AI Report', prompt: 'Generate a detailed report on my paper portfolio: health, allocation, red flags, and educational insights for next steps.', mode: 'report', icon: <FileText className="w-3 h-3" />, attachHealth: true, attachRedFlags: true },
];

export default function QuickActions({ onPick, disabled }: { onPick: (a: QuickAction) => void; disabled?: boolean }) {
  return (
    <div
      className="px-3 pb-2 pt-1 overflow-x-auto scrollbar-none"
      onWheel={(e) => {
        // Convert vertical wheel to horizontal scroll on desktop
        if (e.deltaY !== 0 && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
          e.currentTarget.scrollLeft += e.deltaY;
        }
      }}
    >
      <div className="flex gap-1.5 w-max">
        {QUICK_ACTIONS.map((a) => {
          const cost = COST_BY_MODE[a.mode];
          const showCost = cost < 3;
          const costColor =
            cost === 2 ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
            : 'bg-primary/15 text-primary border-primary/30';
          return (
            <motion.button
              key={a.id}
              whileTap={{ scale: 0.94 }}
              disabled={disabled}
              onClick={() => onPick(a)}
              className="shrink-0 inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-card/60 backdrop-blur px-2.5 py-1.5 text-[11px] text-foreground hover:bg-primary/10 hover:border-primary/40 transition-colors disabled:opacity-40"
            >
              {a.icon}
              <span>{a.label}</span>
              {showCost && (
                <span className={`ml-0.5 px-1.5 py-0 rounded-full border text-[9px] font-mono font-bold ${costColor}`}>
                  {cost}cr
                </span>
              )}
            </motion.button>
          );
        })}
      </div>
    </div>
  );
}
