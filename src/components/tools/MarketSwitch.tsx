import { useTranslation } from 'react-i18next';
import { Segmented } from '@/components/ui/segmented';
import { TOOL_MARKETS, type ToolMarket } from '@/lib/tools/markets';

export default function MarketSwitch({ value, onChange }: { value: ToolMarket; onChange: (market: ToolMarket) => void }) {
  const { t } = useTranslation();
  return <Segmented label="Market" value={value} onChange={onChange} options={TOOL_MARKETS.map(m => ({ key: m.value, label: t(`tools.market.${m.value}`, m.label) }))} />;
}
