import { describe, expect, it } from 'vitest';
import { calculateBracketOrder, formatSignedINR, getBracketErrorMessage } from '../lib/bracketOrder';

describe('long-only bracket order helper', () => {
  it('passes valid long exit levels and returns display values', () => {
    const calc = calculateBracketOrder(778.9, 500, 1000);

    expect(calc.validSL).toBe(true);
    expect(calc.validTP).toBe(true);
    expect(calc.slLabel).toBe('35.8% below entry');
    expect(calc.tpLabel).toBe('28.4% above entry');
    expect(formatSignedINR(calc.slPnL)).toBe('-₹278.90');
    expect(formatSignedINR(calc.tpPnL)).toBe('+₹221.10');
    expect(calc.riskReward).toBe('1:0.8');
  });

  it('rejects invalid and equal long exit levels', () => {
    expect(calculateBracketOrder(778.9, 1000, 500)).toMatchObject({ validSL: false, validTP: false });
    expect(calculateBracketOrder(778.9, 778.9, 778.9)).toMatchObject({ validSL: false, validTP: false });
  });

  it('uses long-only error messages', () => {
    expect(getBracketErrorMessage(false, true)).toBe('Stop loss must be below entry price');
    expect(getBracketErrorMessage(true, false)).toBe('Target profit must be above entry price');
    expect(getBracketErrorMessage(true, true)).toBeNull();
  });
});