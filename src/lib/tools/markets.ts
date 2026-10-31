export type ToolMarket = 'stocks' | 'fno' | 'crypto';
export const TOOL_MARKETS: { value: ToolMarket; label: string }[] = [
  { value: 'stocks', label: 'Stocks' }, { value: 'fno', label: 'F&O' }, { value: 'crypto', label: 'Crypto' },
];
export function defaultToolAsset(market: ToolMarket): string {
  return market === 'crypto' ? 'BTCUSDT' : market === 'fno' ? 'NIFTY' : 'NIFTY 50';
}