import { Button } from '@/components/ui/button';
import { useTranslation } from 'react-i18next';
import { TOOL_MARKETS, type ToolMarket } from '@/lib/tools/markets';

export default function MarketSwitch({ value, onChange }: { value: ToolMarket; onChange: (market: ToolMarket) => void }) {
  const { t } = useTranslation();
  return <div className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-secondary/40 p-1" role="group" aria-label="Market">
    {TOOL_MARKETS.map(m => <Button key={m.value} variant="ghost" className={`min-h-11 rounded-md text-xs ${value === m.value ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground'}`} aria-pressed={value === m.value} onClick={() => onChange(m.value)}>{t(`tools.market.${m.value}`, m.label)}</Button>)}
  </div>;
}