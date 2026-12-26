import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => { vi.stubEnv('VITE_FNO_SUPABASE_URL', 'https://example.supabase.co'); });

import { ContractLogo, InstrumentLogo } from '@/components/fno/ContractLogo';
import { SHARE_LOGOS } from '@/data/symbolLogos';
import { STORED_LOGOS } from '@/data/storedLogos';
import { shareLogoUrl, symbolLogoUrl } from '@/lib/symbolLogo';
import { FNO_INSTRUMENTS } from '../../supabase/functions/_shared/options/instruments';

/** The names the function `tools-symbol-logo` accepts. */
const ACCEPTED = /^[a-z0-9][a-z0-9._/-]{0,96}\.(svg|png|webp)$/i;
const path = (url: string | null) => decodeURIComponent(url!.split('path=')[1]);
const clean = (symbol: string) => symbol.replace(/[^A-Z0-9]/gi, '_').replace(/_+/g, '_').toUpperCase();

beforeEach(() => localStorage.clear());

describe('logos on F&O', () => {
  it('has a picture for every index and commodity', () => {
    const others = FNO_INSTRUMENTS.filter(i => i.kind !== 'stock');
    expect(others.length).toBeGreaterThan(20);
    expect(others.filter(i => !symbolLogoUrl(i.symbol)).map(i => i.symbol)).toEqual([]);
    for (const i of others) expect(path(symbolLogoUrl(i.symbol))).toMatch(ACCEPTED);
  });

  it('has a picture for every share, from the list or from our own store', () => {
    const stored = new Set(STORED_LOGOS.split(' ').map(f => f.replace(/^logos\//, '').replace(/\.[^.]+$/, '')));
    const without = FNO_INSTRUMENTS.filter(i => i.kind === 'stock' && !shareLogoUrl(clean(i.symbol)) && !stored.has(clean(i.symbol)));
    expect(without.map(i => i.symbol)).toEqual([]);
    for (const entry of SHARE_LOGOS.split(' ')) expect(path(shareLogoUrl(entry.split(':')[0]))).toMatch(ACCEPTED);
  });

  it('knows the names of the price source and guesses nothing', () => {
    expect(path(symbolLogoUrl('^NSEI'))).toBe(path(symbolLogoUrl('NIFTY')));
    expect(path(symbolLogoUrl('GC=F'))).toBe('metal/gold--big.svg');
    expect(symbolLogoUrl('SOMETHING')).toBeNull();
    expect(shareLogoUrl('SOMETHING')).toBeNull();
  });

  it('marks a contract as call, put or future, and leaves the index itself without a mark', () => {
    const { container, rerender } = render(<ContractLogo symbol="GOLD" type="CE" />);
    expect(container.querySelector('img')?.src).toContain('metal%2Fgold');
    expect(screen.getByText('CE')).toBeTruthy();
    rerender(<ContractLogo symbol="NIFTY" type="IDX" />);
    expect(container.querySelector('img')?.src).toContain('nifty-50');
    expect(container.textContent).toBe('');
  });

  it('shows letters when a picture does not load', () => {
    const { container } = render(<InstrumentLogo symbol="SILVER" />);
    fireEvent.error(container.querySelector('img')!);
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toBe('SI');
  });
});
