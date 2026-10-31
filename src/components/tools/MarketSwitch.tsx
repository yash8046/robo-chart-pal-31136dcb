import { Button } from '@/components/ui/button';
import { useTranslation } from 'react-i18next';
import { TOOL_MARKETS, type ToolMarket } from '@/lib/tools/markets';

export default function MarketSwitch({ value, onChange }: { value: ToolMarket; onChange: (market: ToolMarket) => void }) {
  const { t } = useTranslation();
  return <div className="glass-surface grid grid-cols-3 gap-1 rounded-lg p-1" role="group" aria-label="Market">
    {TOOL_MARKETS.map(m => <Button key={m.value} variant={value === m.value ? 'secondary' : 'ghost'} className={`h-11 min-w-0 rounded-md text-sm ${value === m.value ? 'bg-primary/10 text-primary font-semibold' : 'text-muted-foreground'}`} aria-pressed={value === m.value} onClick={() => onChange(m.value)}>{t(`tools.market.${m.value}`, m.label)}</Button>)}
  </div>;
}