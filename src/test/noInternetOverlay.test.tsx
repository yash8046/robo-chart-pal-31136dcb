import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ConnectivityProvider } from '@/contexts/ConnectivityContext';
import NoInternetOverlay from '@/components/NoInternetOverlay';

let online = true;
// Two passes: the overlay's fade-out timer is only scheduled once the first act flushes effects.
const settle = async () => {
  for (let i = 0; i < 2; i++) await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
};
const setOnline = async (next: boolean) => {
  online = next;
  window.dispatchEvent(new Event(next ? 'online' : 'offline'));
  await settle();
};
const overlay = () => screen.queryByRole('alertdialog');
const mount = async () => {
  render(<ConnectivityProvider><button>Buy</button><p>Text</p><NoInternetOverlay /></ConnectivityProvider>);
  await settle();
};

beforeEach(() => {
  online = true;
  vi.useFakeTimers();
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
  vi.stubGlobal('fetch', vi.fn(async () => { if (!online) throw new TypeError('Failed to fetch'); return new Response(); }));
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('stays silent through a drop and reconnect without an action', async () => {
  await mount();
  await setOnline(false);
  fireEvent.click(screen.getByText('Text'));
  fireEvent.scroll(document);
  await settle();
  expect(overlay()).toBeNull();
  await setOnline(true);
  fireEvent.click(screen.getByText('Buy'));
  await settle();
  expect(overlay()).toBeNull();
});

it('appears on an action while offline, clears on reconnect, and stays silent on the next drop', async () => {
  await mount();
  await setOnline(false);
  fireEvent.click(screen.getByText('Buy'));
  await settle();
  expect(overlay()).not.toBeNull();
  await setOnline(true);
  expect(overlay()).toBeNull();
  await setOnline(false);
  expect(overlay()).toBeNull();
});

it('does not appear if the connection is back by the time the user acts', async () => {
  await mount();
  await setOnline(false);
  online = true; // OS event not delivered yet
  fireEvent.click(screen.getByText('Buy'));
  await settle();
  expect(overlay()).toBeNull();
});

it('appears when the app starts offline', async () => {
  online = false;
  await mount();
  expect(overlay()).not.toBeNull();
});
