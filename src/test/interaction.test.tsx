import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { changedControl } from '@/lib/tapFeedback';
import { pageMotion } from '@/lib/pageMotion';
import { changeTone, signed, signedPct } from '@/lib/change';
import { formatINR, formatMoneyINR, formatPrice, setActiveCurrency } from '@/lib/exchangeRate';

describe('tap feedback', () => {
  const tapped = (label: string) => changedControl(screen.getByText(label));

  it('answers a tap that changes a selection, and only that', () => {
    render(
      <div>
        <button role="tab" aria-selected={false}><span>Orders</span></button>
        <button role="tab" aria-selected>Positions</button>
        <button role="switch" aria-checked>On</button>
        <button role="radio" aria-checked>Chosen</button>
        <button aria-pressed={false} disabled>Off</button>
        <button>Plain</button>
        <nav data-mobile-bottom-nav><a href="#/crypto">Crypto</a><a href="#/" aria-current="page">Stocks</a></nav>
      </div>,
    );
    expect(tapped('Orders')).not.toBeNull();
    expect(tapped('Positions')).toBeNull();
    // A switch that is on can be turned off, so it always changes something.
    expect(tapped('On')).not.toBeNull();
    expect(tapped('Chosen')).toBeNull();
    expect(tapped('Off')).toBeNull();
    expect(tapped('Plain')).toBeNull();
    expect(tapped('Crypto')).not.toBeNull();
    expect(tapped('Stocks')).toBeNull();
    expect(changedControl(null)).toBeNull();
  });
});

describe('page motion', () => {
  it('goes deeper to the right, back to the left, and stands still between tabs', () => {
    expect(pageMotion(null, '/', 'POP')).toBe('none');
    expect(pageMotion('/', '/crypto', 'PUSH')).toBe('none');
    expect(pageMotion('/', '/stock/RELIANCE.NS', 'PUSH')).toBe('forward');
    expect(pageMotion('/stock/RELIANCE.NS', '/', 'POP')).toBe('back');
    expect(pageMotion('/tools/margin', '/tools', 'PUSH')).toBe('back');
    expect(pageMotion('/settings', '/settings', 'PUSH')).toBe('none');
  });
});

describe('gains and losses', () => {
  it('shows a loss with its minus sign, and nothing for no change', () => {
    setActiveCurrency('INR');
    expect(signed(-4.8, formatINR)).toBe('-₹4.80');
    expect(signed(4.8, formatINR)).toBe('+₹4.80');
    expect(signed(0, formatINR)).toBe('₹0.00');
    expect(signed(NaN, formatINR)).toBe('₹0.00');
    expect(signedPct(-0.569)).toBe('-0.57%');
    expect([changeTone(1), changeTone(-1), changeTone(0)]).toEqual(['text-gain', 'text-loss', 'text-muted-foreground']);
  });

  it('writes the minus before the currency sign in every formatter', () => {
    setActiveCurrency('INR');
    expect(formatINR(-8.8)).toBe('-₹8.80');
    expect(formatMoneyINR(-1234.5)).toBe('-₹1,234.50');
    expect(formatPrice(-10, 'INR', { decimals: 1 })).toBe('-₹10.0');
  });
});
