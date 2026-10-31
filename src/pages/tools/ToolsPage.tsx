import { Link } from 'react-router-dom';
import { FlaskConical, Layers, BookOpen, SlidersHorizontal, Activity, ArrowUpRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import ToolLayout from '@/components/tools/ToolLayout';
import { Button } from '@/components/ui/button';

const tools = [
  { path: 'custom-backtest', name: 'Custom Backtest', icon: FlaskConical, tone: 'text-primary bg-primary/10' },
  { path: 'preset-backtest', name: 'Preset Backtest', icon: Layers, tone: 'text-foreground bg-secondary' },
  { path: 'journal', name: 'Trade Journal', icon: BookOpen, tone: 'text-gain bg-gain/10' },
  { path: 'margin', name: 'Custom Margin', icon: SlidersHorizontal, tone: 'text-warning bg-warning/10' },
  { path: 'breadth', name: 'Advance/Decline', icon: Activity, tone: 'text-primary bg-primary/10' },
];
export default function ToolsPage() {
  const { t } = useTranslation();
  return <ToolLayout title={t('nav.tools', 'Tools')}><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 md:gap-4">
    {tools.map(tool => <Button key={tool.path} variant="ghost" asChild className="group relative glass-card h-auto min-h-28 justify-start rounded-lg border-border/50 p-4 text-left whitespace-normal transition-[background-color,border-color,transform] hover:border-primary/40 hover:bg-accent/40 active:scale-[0.98] motion-reduce:transform-none md:min-h-44 md:p-5">
      <Link to={`/tools/${tool.path}`}><div className="flex w-full min-w-0 items-center gap-4 md:items-start md:flex-col md:gap-5"><div className={`grid h-11 w-11 shrink-0 place-items-center rounded-lg ${tool.tone}`}><tool.icon className="h-5 w-5" /></div><div className="min-w-0 flex-1 space-y-1.5"><span className="block break-words text-base font-semibold md:text-lg">{t(`tools.${tool.path}`, tool.name)}</span><span className="block text-xs font-normal text-muted-foreground">Stocks · F&O · Crypto</span></div><ArrowUpRight className="h-5 w-5 shrink-0 text-muted-foreground transition-colors group-hover:text-primary md:absolute md:right-5 md:top-5" /></div></Link>
    </Button>)}
  </div></ToolLayout>;
}