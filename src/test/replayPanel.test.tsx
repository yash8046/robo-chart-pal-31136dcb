import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleReplayDataset } from '../../supabase/functions/_shared/replay/fixtures';

// One user object for all renders, as the real sign-in context gives it.
const h = vi.hoisted(() => ({ auth: { user: { id: 'u1' }, isGuest: false }, request: vi.fn(), marks: null as unknown as { lines: { id: string; label?: string; price: number }[]; position: { netLots: number } | null }, toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
const data = sampleReplayDataset('2026-10-29');
const day = { id: data.id, trading_date: '2026-10-29', interval: 60, stored: true, synthetic: false, source: 'test' };
vi.mock('sonner', () => ({ toast: h.toast }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => h.auth }));
vi.mock('@/hooks/useSubscription', () => ({ useSubscription: () => ({ plan: 'pro' }) }));
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => true }));
vi.mock('@/lib/fno/config', async () => {
  const { activeInstruments } = await import('../../supabase/functions/_shared/options/instruments');
  const config = { instruments: activeInstruments(), ready: true, version: 0 };
  return { useFnoRuntimeConfig: () => config, replayInstrumentOptions: () => ['NIFTY', 'BANKNIFTY', 'SENSEX'].map(value => ({ value, label: value })) };
});
vi.mock('@/lib/replay/repository', async original => ({ ...await original<object>(), replayRequest: h.request, loadReplayDataset: async () => data }));
// The canvas cannot be drawn in this environment; what the panel hands to it can be checked.
vi.mock('@/components/replay/ReplayChart', () => ({ default: ({ marks, header }: { marks: typeof h.marks; header: React.ReactNode }) => { h.marks = marks; return <div data-testid="chart">{header}</div>; } }));
import ReplayPanel from '@/components/replay/ReplayPanel';

const button = (name: RegExp | string) => screen.getByRole('button', { name });
async function open(onBack = vi.fn()) {
  render(<ReplayPanel symbol="NIFTY" onSymbolChange={vi.fn()} onBack={onBack} />);
  fireEvent.click(button('Close'));
  await screen.findByTestId('chart');
  return onBack;
}
beforeEach(() => {
  localStorage.clear(); vi.clearAllMocks();
  h.request.mockImplementation(async ({ action }: { action: string }) => (action === 'catalog' ? { capabilities: { maxSpeed: 12, plan: 'pro', advanced: true }, initialCash: 10_000_000, symbol: 'NIFTY', days: [day], samples: [], sessions: [] } : {}));
});
afterEach(() => { cleanup(); vi.useRealTimers(); document.body.className = ''; });

describe('replay on a phone', () => {
  it('takes the whole screen, with a way back', async () => {
    const back = await open();
    expect(document.body.classList.contains('fno-terminal-open')).toBe(true);
    fireEvent.click(button('Back'));
    expect(back).toHaveBeenCalled();
    cleanup();
    expect(document.body.classList.contains('fno-terminal-open')).toBe(false);
  });

  it('has date, positions, speed, candle, sessions and settings next to Play', async () => {
    await open();
    for (const name of ['Play', /Replay date, 29 Oct/, 'Positions, 0 open', 'Speed, 1x', 'Go to candle', 'Sessions', 'Settings', 'How replay works']) expect(button(name)).toBeInTheDocument();
  });

  it('plays candle by candle and pauses', async () => {
    await open();
    vi.useFakeTimers();
    const time = () => screen.getByTestId('chart').textContent;
    const start = time();
    fireEvent.click(button('Play'));
    act(() => { vi.advanceTimersByTime(3000); });
    expect(time()).not.toBe(start);
    fireEvent.click(button('Pause'));
    const paused = time();
    act(() => { vi.advanceTimersByTime(3000); });
    expect(time()).toBe(paused);
  });

  it('fills a market order at once and shows it on the chart and in the pill', async () => {
    await open();
    fireEvent.click(button(/^Buy/));
    expect(h.toast.success).toHaveBeenCalledWith('Buy order filled');
    expect(h.marks.position?.netLots).toBe(1);
    expect(button('Positions, 1 open')).toBeInTheDocument();
    fireEvent.click(button(/^Sell/));
    expect(h.toast.success).toHaveBeenLastCalledWith('Position closed');
    expect(h.marks.position).toBeNull();
  });

  it('leaves a limit order waiting, draws it on the chart and cancels it there', async () => {
    await open();
    fireEvent.click(screen.getByRole('tab', { name: 'Limit' }));
    const price = screen.getByLabelText('Limit price') as HTMLInputElement;
    const low = Math.round(Number(price.value) * 0.9);
    fireEvent.change(price, { target: { value: String(low) } });
    fireEvent.click(button(/^Buy/));
    expect(h.toast.success).toHaveBeenCalledWith('Buy limit order placed', expect.anything());
    expect(h.marks.lines).toMatchObject([{ price: low }]);
    act(() => { (h.marks as unknown as { onRemove: (id: string) => void }).onRemove(h.marks.lines[0].id); });
    expect(h.marks.lines).toEqual([]);
  });

  it('sets a stop-loss and target in Positions and keeps notes', async () => {
    await open();
    fireEvent.click(button(/^Buy/));
    fireEvent.click(button('Positions, 1 open'));
    const sheet = await screen.findByRole('dialog');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Stop-loss, target' }));
    fireEvent.change(within(sheet).getByLabelText(/Stop-loss/), { target: { value: '100' } });
    fireEvent.change(within(sheet).getByLabelText(/Target/), { target: { value: '900000' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    expect(h.marks.lines.map(l => l.label)).toEqual(['SL', 'Target']);
    fireEvent.click(within(sheet).getByRole('tab', { name: 'Notes' }));
    fireEvent.change(within(sheet).getByRole('textbox'), { target: { value: 'Bought the open' } });
    cleanup();
    await open();
    fireEvent.click(button('Positions, 1 open'));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('tab', { name: 'Notes' }));
    await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue('Bought the open'));
  });
});
