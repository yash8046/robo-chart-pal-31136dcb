import { Link } from 'react-router-dom';
import {
  FlaskConical, Layers, BookOpen, SlidersHorizontal, Activity, ArrowUpRight,
  CandlestickChart, BarChart3, History, Grid3x3, Banknote, TrendingUp, Globe,
  Clock, Type, Radio, ShoppingBasket,
  type LucideIcon,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import ToolLayout from '@/components/tools/ToolLayout';
import { Button } from '@/components/ui/button';
import { useIsMobile } from '@/hooks/use-mobile';

type Tool = { key: string; to: string; name: string; hint: string; icon: LucideIcon; accent?: string };

// ZeroStake splits its utilities into "Analyze" (market-insight tools) and
// "Trade" (anything that opens a chart or runs a strategy). We mirror that
// shape so the Tools tab reads like a single surface: Analyze first (what
// people open most on a trading day), then Trade, then market widgets, then
// F&O-specific entry points.
const analyze: Tool[] = [
  { key: 'fno-chain', to: '/fno?tab=chain&from=tools', name: 'Option Chain', hint: 'Live OI, PCR & strike analysis', icon: Layers, accent: 'cyan' },
  { key: 'fno-strategy', to: '/fno?tab=strategy&from=tools', name: 'Strategy Builder', hint: 'Multi-leg payoff practice', icon: BarChart3, accent: 'violet' },
  { key: 'baskets', to: '/tools/baskets', name: 'Basket Orders', hint: 'Several orders in one swipe', icon: ShoppingBasket, accent: 'emerald' },
  { key: 'journal', to: '/tools/journal', name: 'Trade Journal', hint: 'Review trades, notes & patterns', icon: BookOpen, accent: 'teal' },
  { key: 'breadth', to: '/tools/breadth', name: 'Advance / Decline', hint: 'Index advance/decline with heatmaps', icon: Activity, accent: 'emerald' },
  { key: 'heatmap', to: '/tools/heatmap', name: 'Market Heatmap', hint: 'NSE / BSE · by sector', icon: Grid3x3, accent: 'orange' },
  { key: 'dii-fii', to: '/tools/dii-fii', name: 'FII / DII Flows', hint: 'Daily institutional net', icon: Banknote, accent: 'amber' },
];
const trade: Tool[] = [
  { key: 'charts', to: '/charts', name: 'Charts', hint: 'Stocks · F&O · Crypto', icon: CandlestickChart, accent: 'sky' },
  { key: 'fno-replay', to: '/fno?tab=replay&from=tools', name: 'Market Replay', hint: 'Practice past sessions', icon: History, accent: 'rose' },
  { key: 'custom-backtest', to: '/tools/custom-backtest', name: 'Custom Backtest', hint: 'Stocks · F&O · Crypto', icon: FlaskConical, accent: 'teal' },
  { key: 'preset-backtest', to: '/tools/preset-backtest', name: 'Preset Backtest', hint: 'Stocks · F&O · Crypto', icon: Layers, accent: 'cyan' },
  { key: 'margin', to: '/tools/margin', name: 'Custom Margin', hint: 'Lot & leverage settings', icon: SlidersHorizontal, accent: 'amber' },
];
const markets: Tool[] = [
  { key: 'movers', to: '/gainers', name: "Today's Market", hint: 'Top gainers, losers & more', icon: TrendingUp, accent: 'emerald' },
  { key: 'global', to: '/tools/global-indices', name: 'Global Indices', hint: 'Track major indices worldwide', icon: Globe, accent: 'sky' },
  { key: 'market-timings', to: '/tools/market-timings', name: 'Market Timings', hint: 'NSE · BSE · MCX · Crypto hours', icon: Clock, accent: 'violet' },
];
const preferences: Tool[] = [
  { key: 'ticker-tape', to: '/tools/ticker-tape', name: 'Ticker Tape', hint: 'Scrolling price band at the top', icon: Radio, accent: 'cyan' },
  { key: 'text-size', to: '/tools/text-size', name: 'Text Size', hint: 'Zoom everything in the app', icon: Type, accent: 'amber' },
];

const ACCENT_BG: Record<string, string> = {
  cyan: 'bg-cyan-500/10 text-cyan-400', violet: 'bg-violet-500/10 text-violet-400',
  teal: 'bg-teal-500/10 text-teal-400', emerald: 'bg-emerald-500/10 text-emerald-400',
  orange: 'bg-orange-500/10 text-orange-400', amber: 'bg-amber-500/10 text-amber-400',
  sky: 'bg-sky-500/10 text-sky-400', rose: 'bg-rose-500/10 text-rose-400',
};
const ACCENT_BAR: Record<string, string> = {
  cyan: 'bg-cyan-400', violet: 'bg-violet-400', teal: 'bg-teal-400',
  emerald: 'bg-emerald-400', orange: 'bg-orange-400', amber: 'bg-amber-400',
  sky: 'bg-sky-400', rose: 'bg-rose-400',
};

function ToolGrid({ title, tools }: { title: string; tools: Tool[] }) {
  const { t } = useTranslation();
  return (
    <section className="space-y-2">
      <h2 className="px-1 text-[13px] font-medium text-foreground">{title}</h2>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {tools.map(tool => {
          const iconBg = ACCENT_BG[tool.accent ?? 'cyan'] ?? ACCENT_BG.cyan;
          const bar = ACCENT_BAR[tool.accent ?? 'cyan'] ?? ACCENT_BAR.cyan;
          return (
            <Button
              key={tool.key}
              variant="ghost"
              asChild
              className="tool-hub-link relative h-auto min-h-20 justify-start rounded-lg px-4 py-3 text-left whitespace-normal"
            >
              <Link to={tool.to}>
                <span className={`absolute inset-y-3 left-0 w-1 rounded-r ${bar} opacity-70`} />
                <div className="flex w-full items-center gap-3 pl-1">
                  <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg ${iconBg}`}>
                    <tool.icon className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">{t(`tools.${tool.key}`, tool.name)}</span>
                    <span className="block text-[11px] font-normal text-muted-foreground">{tool.hint}</span>
                  </span>
                  <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                </div>
              </Link>
            </Button>
          );
        })}
      </div>
    </section>
  );
}

export default function ToolsPage() {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  void isMobile; // reserved for mobile-only tools later
  return (
    <ToolLayout title={t('nav.tools', 'Tools')} showTitleHeader={false}>
      <ToolGrid title={t('tools.section.analyze', 'Analyze')} tools={analyze} />
      <ToolGrid title={t('tools.section.trade', 'Trade & Backtest')} tools={trade} />
      <ToolGrid title={t('tools.section.markets', 'Markets')} tools={markets} />
      <ToolGrid title={t('tools.section.preferences', 'Preferences')} tools={preferences} />
    </ToolLayout>
  );
}
