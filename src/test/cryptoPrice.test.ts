import { describe, expect, it, vi } from 'vitest';
import { BINANCE_BASES, freshCryptoUsd } from '../../supabase/functions/_shared/market/cryptoPrice';

// jsdom has no AbortSignal.timeout; Deno and browsers do.
AbortSignal.timeout ??= () => new AbortController().signal;

const reply = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });
const run = (...replies: Array<Response | Error>) => {
  const get = vi.fn(async (_url: string | URL | Request) => { const r = replies.shift()!; if (r instanceof Error) throw r; return r; });
  return { get, quote: freshCryptoUsd('BTCUSDT', { maxAgeMs: 60_000, get: get as unknown as typeof fetch }) };
};
const fresh = () => ({ lastPrice: '47483.01', closeTime: Date.now() - 1_000 });

describe('crypto price for practice money', () => {
  it('takes a fresh price from the first address', async () => {
    const { get, quote } = run(reply(200, fresh()));
    expect(await quote).toEqual({ usd: 47483.01 });
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('uses the second address when the first is blocked or fails', async () => {
    const blocked = run(reply(451), reply(200, fresh()));
    expect(await blocked.quote).toEqual({ usd: 47483.01 });
    expect(String(blocked.get.mock.calls[1][0])).toContain(BINANCE_BASES[1]);
    expect(await run(new Error('network'), reply(200, fresh())).quote).toEqual({ usd: 47483.01 });
  });

  it('refuses the old last price of a delisted pair', async () => {
    const old = { lastPrice: '1.076', closeTime: Date.now() - 9 * 86_400_000 };
    expect(await run(reply(200, old), reply(200, old)).quote).toEqual({ error: 'unavailable' });
  });

  it('tells an unknown pair from an outage', async () => {
    expect(await run(reply(400)).quote).toEqual({ error: 'unknown_pair' });
    expect(await run(reply(500), reply(503)).quote).toEqual({ error: 'unavailable' });
  });
});
