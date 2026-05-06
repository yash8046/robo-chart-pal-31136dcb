import { describe, expect, it } from 'vitest';
import {
  calculateBracketPnl,
  calculateRiskReward,
  formatSignedINR,
  getSLLabel,
  getTPLabel,
  validateBracketOrder,
} from '../lib/bracketOrder';

describe('bracket order helpers', () => {
  it('passes LONG bracket levels and labels by explicit side', () => {
    const validation = validateBracketOrder('LONG', 1260, 1200, 1400);

    expect(validation).toEqual({ validSL: true, validTP: true });
    expect(getSLLabel('LONG', 1260, 1200)).toBe('4.8% below entry');
    expect(getTPLabel('LONG', 1260, 1400)).toBe('11.1% above entry');
  });

  it('passes SHORT bracket levels and labels by explicit side', () => {
    const validation = validateBracketOrder('SHORT', 1260, 1400, 1200);

    expect(validation).toEqual({ validSL: true, validTP: true });
    expect(getSLLabel('SHORT', 1260, 1400)).toBe('11.1% above entry');
    expect(getTPLabel('SHORT', 1260, 1200)).toBe('4.8% below entry');
  });

  it('rejects inverted and equal LONG/SHORT levels', () => {
    expect(validateBracketOrder('LONG', 1260, 1400, 1200)).toEqual({ validSL: false, validTP: false });
    expect(validateBracketOrder('SHORT', 1260, 1200, 1400)).toEqual({ validSL: false, validTP: false });
    expect(validateBracketOrder('LONG', 1260, 1260, 1260)).toEqual({ validSL: false, validTP: false });
    expect(validateBracketOrder('SHORT', 1260, 1260, 1260)).toEqual({ validSL: false, validTP: false });
  });

  it('keeps decimal PnL signs correct for LONG and SHORT', () => {
    expect(getSLLabel('LONG', 1260.7, 1200)).toBe('4.8% below entry');
    expect(getTPLabel('LONG', 1260.7, 1400)).toBe('11.0% above entry');
    expect(formatSignedINR(calculateBracketPnl('LONG', 1260.7, 1200, 1))).toBe('-₹60.70');
    expect(formatSignedINR(calculateBracketPnl('LONG', 1260.7, 1400, 1))).toBe('+₹139.30');
    expect(formatSignedINR(calculateBracketPnl('SHORT', 1260.7, 1400, 1))).toBe('-₹139.30');
    expect(formatSignedINR(calculateBracketPnl('SHORT', 1260.7, 1200, 1))).toBe('+₹60.70');
    expect(calculateRiskReward(1260.7, 1200, 1400)).toBeCloseTo(2.2948929, 6);
  });
});