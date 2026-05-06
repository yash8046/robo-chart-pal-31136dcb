export interface BracketOrderCalculation {
  validSL: boolean;
  validTP: boolean;
  slLabel: string;
  tpLabel: string;
  slPnL: number;
  tpPnL: number;
  risk: number;
  reward: number;
  riskReward: string;
}

function hasPositiveNumber(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

export function calculateBracketOrder(entryPrice: number, stopLoss: number, targetProfit: number): BracketOrderCalculation {
  const validNumbers = [entryPrice, stopLoss, targetProfit].every(hasPositiveNumber);
  const slPercent = hasPositiveNumber(entryPrice) && hasPositiveNumber(stopLoss)
    ? Math.abs(((entryPrice - stopLoss) / entryPrice) * 100)
    : 0;
  const tpPercent = hasPositiveNumber(entryPrice) && hasPositiveNumber(targetProfit)
    ? Math.abs(((targetProfit - entryPrice) / entryPrice) * 100)
    : 0;
  const slPnL = validNumbers ? stopLoss - entryPrice : 0;
  const tpPnL = validNumbers ? targetProfit - entryPrice : 0;
  const risk = validNumbers ? Math.abs(entryPrice - stopLoss) : 0;
  const reward = validNumbers ? Math.abs(targetProfit - entryPrice) : 0;

  return {
    validSL: validNumbers && stopLoss < entryPrice,
    validTP: validNumbers && targetProfit > entryPrice,
    slLabel: `${slPercent.toFixed(1)}% below entry`,
    tpLabel: `${tpPercent.toFixed(1)}% above entry`,
    slPnL,
    tpPnL,
    risk,
    reward,
    riskReward: risk === 0 ? '∞' : `1:${(reward / risk).toFixed(1)}`,
  };
}

export function getBracketErrorMessage(validSL: boolean, validTP: boolean): string | null {
  if (validSL && validTP) return null;
  if (!validSL) return 'Stop loss must be below entry price';
  if (!validTP) return 'Target profit must be above entry price';
  return null;
}

export function formatSignedINR(value: number): string {
  const sign = value > 0 ? '+' : value < 0 ? '-' : '';
  return `${sign}₹${Math.abs(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}