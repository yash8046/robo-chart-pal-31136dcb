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
  return <ToolLayout title={t('nav.tools', 'Tools')}><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
    {tools.map(tool => <Button key={tool.path} variant="ghost" asChild className="glass-card h-auto min-h-40 justify-start rounded-lg p-6 text-left whitespace-normal">
      <Link to={'to' in tool && tool.to ? tool.to : `/tools/${tool.path}`}><div className="flex w-full flex-col gap-6"><div className="flex justify-between"><tool.icon className="h-7 w-7 text-primary" /><ArrowUpRight className="h-5 w-5 text-muted-foreground" /></div><span className="text-lg font-semibold">{t(`tools.${tool.path}`, tool.name)}</span><span className="text-xs text-muted-foreground">Stocks · F&O · Crypto</span></div></Link>
    </Button>)}
  </div></ToolLayout>;
}