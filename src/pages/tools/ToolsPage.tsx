import { Link } from 'react-router-dom';
import { FlaskConical, Layers, BookOpen, SlidersHorizontal, Activity, ArrowUpRight, CandlestickChart } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import ToolLayout from '@/components/tools/ToolLayout';
import { Button } from '@/components/ui/button';

// Charts lives here on phones (grouped under the Tools tab); its route is unchanged.
const tools = [
  { path: 'charts', to: '/charts', name: 'Charts', icon: CandlestickChart },
  { path: 'custom-backtest', name: 'Custom Backtest', icon: FlaskConical },
  { path: 'preset-backtest', name: 'Preset Backtest', icon: Layers },
  { path: 'journal', name: 'Trade Journal', icon: BookOpen },
  { path: 'margin', name: 'Custom Margin', icon: SlidersHorizontal },
  { path: 'breadth', name: 'Advance/Decline', icon: Activity },
];
export default function ToolsPage() {
  const { t } = useTranslation();
  return <ToolLayout title={t('nav.tools', 'Tools')}><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
    {tools.map(tool => <Button key={tool.path} variant="ghost" asChild className="tool-hub-link h-auto min-h-20 justify-start rounded-lg px-4 py-3 text-left whitespace-normal">
      <Link to={'to' in tool && tool.to ? tool.to : `/tools/${tool.path}`}><div className="flex w-full items-center gap-3"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-primary/10"><tool.icon className="h-5 w-5 text-primary" /></span><span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{t(`tools.${tool.path}`, tool.name)}</span><span className="block text-[11px] font-normal text-muted-foreground">Stocks · F&O · Crypto</span></span><ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground" /></div></Link>
    </Button>)}
  </div></ToolLayout>;
}