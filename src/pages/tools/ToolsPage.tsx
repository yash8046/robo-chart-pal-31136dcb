import { Link } from 'react-router-dom';
import { FlaskConical, Layers, BookOpen, SlidersHorizontal, Activity, ArrowUpRight, CandlestickChart, BarChart3, History, ClipboardList, LineChart, Gem, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import ToolLayout from '@/components/tools/ToolLayout';
import { Button } from '@/components/ui/button';
import { useIsMobile } from '@/hooks/use-mobile';

type Tool = { key: string; to: string; name: string; hint: string; icon: LucideIcon; mobileOnly?: boolean };
// Charts lives here on phones (grouped under the Tools tab); its route is unchanged.
const general: Tool[] = [
  { key: 'charts', to: '/charts', name: 'Charts', hint: 'Stocks · F&O · Crypto', icon: CandlestickChart },
  { key: 'custom-backtest', to: '/tools/custom-backtest', name: 'Custom Backtest', hint: 'Stocks · F&O · Crypto', icon: FlaskConical },
  { key: 'preset-backtest', to: '/tools/preset-backtest', name: 'Preset Backtest', hint: 'Stocks · F&O · Crypto', icon: Layers },
  { key: 'journal', to: '/tools/journal', name: 'Trade Journal', hint: 'Stocks · F&O · Crypto', icon: BookOpen },
  { key: 'margin', to: '/tools/margin', name: 'Custom Margin', hint: 'Stocks · F&O · Crypto', icon: SlidersHorizontal },
  { key: 'breadth', to: '/tools/breadth', name: 'Advance/Decline', hint: 'Stocks · F&O · Crypto', icon: Activity },
];
// F&O tools open their existing /fno?tab= screens; Explore no longer links to them.
const fno: Tool[] = [
  { key: 'fno-trade', to: '/fno?tab=trade&from=tools', name: 'F&O Trade', hint: 'Chart and order ticket', icon: LineChart, mobileOnly: true },
  { key: 'fno-chain', to: '/fno?tab=chain&from=tools', name: 'Option Chain', hint: 'Calls and puts by strike', icon: Layers },
  { key: 'fno-futures', to: '/fno?tab=futures&from=tools', name: 'Futures Trading', hint: 'Contracts by expiry', icon: Activity },
  { key: 'fno-strategy', to: '/fno?tab=strategy&from=tools', name: 'Strategy Builder', hint: 'Multi-leg payoff', icon: BarChart3 },
  { key: 'fno-replay', to: '/fno?tab=replay&from=tools', name: 'Market Replay', hint: 'Practice past sessions', icon: History },
  { key: 'fno-orders', to: '/fno?tab=orders&from=tools', name: 'F&O Orders', hint: 'Pending order book', icon: ClipboardList },
  { key: 'mcx', to: '/mcx', name: 'MCX Commodities', hint: 'Commodity F&O', icon: Gem },
];

function ToolGrid({ title, tools }: { title: string; tools: Tool[] }) {
  const { t } = useTranslation();
  return <section className="space-y-2">
    <h2 className="px-1 text-[13px] font-medium text-foreground">{title}</h2>
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {tools.map(tool => <Button key={tool.key} variant="ghost" asChild className="tool-hub-link h-auto min-h-20 justify-start rounded-lg px-4 py-3 text-left whitespace-normal">
        <Link to={tool.to}><div className="flex w-full items-center gap-3"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-primary/10"><tool.icon className="h-5 w-5 text-primary" /></span><span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{t(`tools.${tool.key}`, tool.name)}</span><span className="block text-[11px] font-normal text-muted-foreground">{tool.hint}</span></span><ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground" /></div></Link>
      </Button>)}
    </div>
  </section>;
}

export default function ToolsPage() {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  return <ToolLayout title={t('nav.tools', 'Tools')} showTitleHeader={false}>
    <ToolGrid title="General" tools={general} />
    <ToolGrid title="F&O tools" tools={fno.filter(x => isMobile || !x.mobileOnly)} />
  </ToolLayout>;
}
