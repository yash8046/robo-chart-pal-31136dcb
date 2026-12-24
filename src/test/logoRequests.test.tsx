import { fireEvent, render, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const invoke = vi.fn();
const getSession = vi.fn();
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    auth: { getSession: () => getSession() },
    functions: { invoke: (...args: unknown[]) => invoke(...args) },
    storage: { from: () => ({ getPublicUrl: (path: string) => ({ data: { publicUrl: `https://files.test/${path}` } }) }) },
  },
}));
vi.mock('@/data/storedLogos', () => ({ STORED_LOGOS: 'logos/AAVAS.png crypto/BTC.png' }));

const signedIn = { data: { session: { expires_at: Date.now() / 1000 + 3600 } } };
beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  invoke.mockReset().mockResolvedValue({ data: { success: false }, error: null });
  getSession.mockReset().mockResolvedValue({ data: { session: null } });
});
const stock = async () => (await import('@/components/StockLogo')).default;
const crypto = async () => (await import('@/components/CryptoLogo')).default;

it('requests nothing for a stock with no stored logo', async () => {
  const StockLogo = await stock();
  const { container } = render(<StockLogo symbol="ZZUNKNOWN" name="Unknown Co" />);
  expect(container.querySelector('img')).toBeNull();
  expect(invoke).not.toHaveBeenCalled();
});

it('tries a stored logo once, then not again on later screens', async () => {
  const StockLogo = await stock();
  const first = render(<StockLogo symbol="AAVAS.NS" name="Aavas" />);
  const img = first.container.querySelector('img')!;
  expect(img.src).toContain('https://files.test/logos/AAVAS.png');
  fireEvent.error(img);
  expect(first.container.querySelector('img')).toBeNull();
  first.unmount();
  expect(render(<StockLogo symbol="AAVAS.NS" name="Aavas" />).container.querySelector('img')).toBeNull();
});

it('retries a failed logo after a week', async () => {
  const { fallbackMarker, isFreshFallback } = await import('@/lib/logoStore');
  const marker = fallbackMarker();
  expect(isFreshFallback(marker)).toBe(true);
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 8 * 86_400_000);
  expect(isFreshFallback(marker)).toBe(false);
  vi.restoreAllMocks();
});

it('asks the server once for a missing logo and shows the result', async () => {
  getSession.mockResolvedValue(signedIn);
  invoke.mockResolvedValue({ data: { success: true, url: 'https://files.test/NEWCO.png' }, error: null });
  const StockLogo = await stock();
  const { container } = render(<><StockLogo symbol="NEWCO" name="New Co" /><StockLogo symbol="NEWCO" name="New Co" /></>);
  await waitFor(() => expect(container.querySelectorAll('img')).toHaveLength(2));
  expect(container.querySelector('img')!.src).toContain('NEWCO.png');
  expect(invoke).toHaveBeenCalledTimes(1);
});

it('stops asking for a while after the server refuses', async () => {
  getSession.mockResolvedValue(signedIn);
  invoke.mockResolvedValue({ data: null, error: new Error('429') });
  const { seedLogo } = await import('@/lib/logoStore');
  await seedLogo('A', {});
  await seedLogo('B', {});
  expect(invoke).toHaveBeenCalledTimes(1);
});

it('moves a crypto logo from storage straight to the public CDN', async () => {
  const CryptoLogo = await crypto();
  const { container } = render(<CryptoLogo baseAsset="BTC" />);
  fireEvent.error(container.querySelector('img')!);
  expect(container.querySelector('img')!.src).toContain('raw.githubusercontent.com');
});
