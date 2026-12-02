import { Activity, BarChart3, ClipboardList, History, Layers, LayoutGrid, LineChart, Wallet, type LucideIcon } from 'lucide-react';

/** F&O information architecture: one purpose per screen, addressed by ?tab= so old deep links keep working. */
export type FnoSection = 'overview' | 'trade' | 'chain' | 'futures' | 'strategy' | 'positions' | 'orders' | 'replay';
export const FNO_SECTIONS: { id: FnoSection; label: string; hint: string; icon: LucideIcon; mobileOnly?: boolean }[] = [
  { id: 'overview', label: 'Overview', hint: 'Market snapshot', icon: LayoutGrid },
  { id: 'trade', label: 'Trade', hint: 'Chart and order ticket', icon: LineChart, mobileOnly: true },
  { id: 'chain', label: 'Option chain', hint: 'Calls and puts by strike', icon: Layers },
  { id: 'futures', label: 'Futures', hint: 'Contracts by expiry', icon: Activity },
  { id: 'strategy', label: 'Strategy builder', hint: 'Multi-leg payoff', icon: BarChart3 },
  { id: 'positions', label: 'Positions', hint: 'Open and closed', icon: Wallet },
  { id: 'orders', label: 'Orders', hint: 'Pending order book', icon: ClipboardList },
  { id: 'replay', label: 'Replay', hint: 'Practice past sessions', icon: History },
];
export const isFnoSection = (v: string | null): v is FnoSection => FNO_SECTIONS.some(s => s.id === v);
