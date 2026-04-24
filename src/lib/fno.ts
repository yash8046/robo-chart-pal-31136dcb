export type OptionType = 'CE' | 'PE';

export interface OptionContract {
  id: string;
  symbol: 'NIFTY';
  strike: number;
  type: OptionType;
  expiry: string;
  premium: number;
  lotSize: number;
  spot: number;
}

export const NIFTY_LOT_SIZE = 50;
export const NIFTY_SYMBOL = 'NIFTY';
export const NIFTY_CHART_SYMBOL = 'NIFTY 50';

export function getNextMonthlyExpiry(from = new Date()) {
  const d = new Date(from);
  d.setHours(0, 0, 0, 0);
  const month = d.getMonth();
  const year = d.getFullYear();
  const last = new Date(year, month + 1, 0);
  while (last.getDay() !== 4) last.setDate(last.getDate() - 1);
  if (last <= d) {
    const next = new Date(year, month + 2, 0);
    while (next.getDay() !== 4) next.setDate(next.getDate() - 1);
    return next.toISOString().split('T')[0];
  }
  return last.toISOString().split('T')[0];
}

export function optionId(contract: Pick<OptionContract, 'symbol' | 'strike' | 'type' | 'expiry'>) {
  return `${contract.symbol}-${contract.expiry}-${contract.strike}-${contract.type}`;
}

export function daysToExpiry(expiry: string, from = new Date()) {
  const end = new Date(`${expiry}T15:30:00+05:30`).getTime();
  return Math.max(0, Math.ceil((end - from.getTime()) / 86_400_000));
}

export function priceOptionPremium(spot: number, strike: number, type: OptionType, expiry: string, seed = 0) {
  const intrinsic = type === 'CE' ? Math.max(0, spot - strike) : Math.max(0, strike - spot);
  const distance = Math.abs(spot - strike);
  const dte = daysToExpiry(expiry);
  const timeValue = Math.max(8, spot * 0.008 - distance * 0.08) * Math.sqrt(Math.max(dte, 1) / 30);
  const wave = Math.sin((spot + strike + seed) * 0.017) * 3.5;
  return Math.max(1, +(intrinsic + timeValue + wave).toFixed(2));
}

export function buildNiftyOptionChain(spot: number, expiry = getNextMonthlyExpiry()): OptionContract[] {
  const base = Math.round(spot / 100) * 100;
  const strikes = Array.from({ length: 11 }, (_, i) => base + (i - 5) * 100);
  return strikes.flatMap((strike) => (['CE', 'PE'] as const).map((type) => ({
    id: optionId({ symbol: NIFTY_SYMBOL, expiry, strike, type }),
    symbol: NIFTY_SYMBOL,
    strike,
    type,
    expiry,
    premium: priceOptionPremium(spot, strike, type, expiry),
    lotSize: NIFTY_LOT_SIZE,
    spot,
  })));
}

export function settleOptionValue(contract: OptionContract, spot: number) {
  return contract.type === 'CE' ? Math.max(0, spot - contract.strike) : Math.max(0, contract.strike - spot);
}

export function optionDisplayName(contract: OptionContract) {
  return `${contract.symbol} ${contract.strike} ${contract.type}`;
}