import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFnoAccount } from '../../supabase/functions/_shared/options/ledger';

const m = vi.hoisted(() => ({ placeLimit: vi.fn(), open: vi.fn(), close: vi.fn(), positions: [] as unknown[] }));
vi.mock('@/lib/fno/api', async orig => ({
  ...(await orig<typeof import('@/lib/fno/api')>()),
  useFnoAccount: () => ({
    data: { account: { ...createFnoAccount(5_000_000), positions: m.positions } },
    placeLimit: { mutate: m.placeLimit }, open: { mutate: m.open }, close: { mutate: m.close },
  }),
}));
vi.mock('@/lib/fno/config', () => ({ useFnoSettings: () => ({ tradingKill: false, marginPct: 0.12 }) }));
vi.mock('@/lib/fno/spanMargin', () => ({ useSpanMargin: () => ({ data: null }), zerodhaExchange: () => 'NFO', zerodhaScrip: () => 'NIFTY' }));
vi.mock('@/hooks/useUnifiedFnoCash', () => ({ useUnifiedFnoCash: () => 5_000_000 }));
vi.mock('@/contexts/GamificationContext', () => ({ useGamificationContext: () => ({ awardXP: vi.fn(async () => {}), unlockAchievement: vi.fn(async () => {}) }) }));
vi.mock('@/lib/guestMode', () => ({ isGuestMode: () => false, promptAuth: vi.fn() }));

import FnoTerminalTicket from '@/components/fno/terminal/FnoTerminalTicket';

const show = (marketOpen: boolean) => render(
  <FnoTerminalTicket
    ticket={{ kind: 'future', expiry: '2026-12-29' }}
    quote={{ symbol: 'NIFTY', spot: 25450, prevClose: 25400, iv: 0.14, asOf: Date.now(), marketOpen, futureTick: 0.1, expiries: [], futuresExpiries: ['2026-12-29'] } as never}
    symbolLabel="NIFTY 29 Dec FUT" liveLtp={25500}
    orderType="market" onOrderTypeChange={() => {}} limit="" onLimitChange={() => {}}
  />,
);

describe('terminal ticket: market orders', () => {
  beforeEach(() => { vi.clearAllMocks(); m.positions = []; });

  it('parks a market order as an AMO after hours', () => {
    show(false);
    fireEvent.click(screen.getByRole('button', { name: /^Buy NIFTY/ }));
    expect(m.open).not.toHaveBeenCalled();
    expect(m.placeLimit.mock.calls[0][0]).toMatchObject({ symbol: 'NIFTY', amo: true, timeInForce: 'DAY', limitPrice: 28050 });
  });
  it('exits a holding as an AMO after hours instead of calling square-off', () => {
    m.positions = [{ id: 'p', instrument: 'NIFTY', expiry: '2026-12-29', openedAt: 1, lotSize: 65, margin: 1, entryCharges: 0, legs: [{ id: 'l', kind: 'future', side: 'buy', lots: 1, entryPrice: 25000 }] }];
    show(false);
    fireEvent.click(screen.getByRole('button', { name: /^Sell NIFTY/ }));
    expect(m.close).not.toHaveBeenCalled();
    expect(m.placeLimit.mock.calls[0][0]).toMatchObject({ amo: true, leg: { side: 'sell' } });
  });
  it('still sends a normal market order while the market is open', () => {
    show(true);
    fireEvent.click(screen.getByRole('button', { name: /^Buy NIFTY/ }));
    expect(m.open).toHaveBeenCalledTimes(1);
    expect(m.placeLimit).not.toHaveBeenCalled();
  });
});
