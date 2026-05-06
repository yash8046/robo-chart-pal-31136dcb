export type PositionSide = 'LONG' | 'SHORT';
export type TradeSide = 'buy' | 'sell';

export function getPositionSide(side: TradeSide): PositionSide {
  return side === 'buy' ? 'LONG' : 'SHORT';
}

function getDistancePercent(entry: number, level: number): number {
  if (!Number.isFinite(entry) || entry <= 0 || !Number.isFinite(level) || level <= 0) return 0;
  return Math.abs(((level - entry) / entry) * 100);
}

export function getSLLabel(side: PositionSide, entry: number, sl: number): string {
  const percent = getDistancePercent(entry, sl);
  return `${percent.toFixed(1)}% ${side === 'LONG' ? 'below' : 'above'} entry`;
}

export function getTPLabel(side: PositionSide, entry: number, tp: number): string {
  const percent = getDistancePercent(entry, tp);
  return `${percent.toFixed(1)}% ${side === 'LONG' ? 'above' : 'below'} entry`;
}

export function validateBracketOrder(side: PositionSide, entry: number, sl: number, tp: number) {
  const hasValidNumbers = [entry, sl, tp].every((value) => Number.isFinite(value) && value > 0);
  if (!hasValidNumbers) return { validSL: false, validTP: false };

  if (side === 'LONG') {
    return {
      validSL: sl < entry,
      validTP: tp > entry,
    };
  }

  return {
    validSL: sl > entry,
    validTP: tp < entry,
  };
}

export function getBracketErrorMessage(side: PositionSide, validSL: boolean, validTP: boolean): string | null {
  if (validSL && validTP) return null;

  if (side === 'LONG') {
    if (!validSL && !validTP) return 'SL must be below entry, TP must be above entry';
    return !validSL ? 'SL must be below entry' : 'TP must be above entry';
  }

  if (!validSL && !validTP) return 'SL must be above entry, TP must be below entry';
  return !validSL ? 'SL must be above entry' : 'TP must be below entry';
}

export function calculateBracketPnl(side: PositionSide, entry: number, exitPrice: number, quantity = 1): number {
  if (![entry, exitPrice, quantity].every((value) => Number.isFinite(value))) return 0;
  return side === 'LONG'
    ? (exitPrice - entry) * quantity
    : (entry - exitPrice) * quantity;
}

export function calculateRiskReward(entry: number, sl: number, tp: number): number {
  const risk = Math.abs(entry - sl);
  const reward = Math.abs(tp - entry);
  return risk > 0 ? reward / risk : 0;
}

export function formatSignedINR(value: number): string {
  const sign = value > 0 ? '+' : value < 0 ? '-' : '';
  return `${sign}₹${Math.abs(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}