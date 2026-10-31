import { describe, expect, it } from 'vitest';
import { findInstrument } from '../../supabase/functions/_shared/options/instruments';
import { sanitizeGeneratedLegs, sanitizeInsight } from '../../supabase/functions/_shared/options/aiFacts';

const NIFTY = findInstrument('NIFTY')!;

describe('F&O AI Insight guards', () => {
  it('drops directive sentences and keeps observations', () => {
    const out = sanitizeInsight({ bias: 'BULLISH', headline: 'Calls look cheap', observations: ['You should buy the 24000 call.', 'Set a stop-loss at 80.', 'ATM IV sits above its 20-day average.'] });
    expect(out!.bias).toBe('BULLISH');
    expect(out!.observations).toEqual(['ATM IV sits above its 20-day average.']);
  });
  it('maps unknown bias to NEUTRAL and rejects outputs with only directives', () => {
    expect(sanitizeInsight({ bias: 'STRONG BUY', observations: ['IV is elevated.'] })!.bias).toBe('NEUTRAL');
    expect(sanitizeInsight({ bias: 'BEARISH', observations: ['Sell the put now.'] })).toBeNull();
  });
  it('puts generated legs on the strike grid around ATM', () => {
    const g = sanitizeGeneratedLegs({ name: 'Short strangle', legs: [{ type: 'CE', side: 'sell', strikeOffset: 4, lots: 1 }, { type: 'PE', side: 'sell', strikeOffset: -4, lots: 1 }, { type: 'XX', side: 'buy' }] }, NIFTY, 24010);
    expect(g!.legs.map(l => l.strike)).toEqual([24200, 23800]);
  });
});
