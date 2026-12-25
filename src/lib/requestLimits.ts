// How long the app waits for an answer that it can ask for again.
//
// Without a limit one dead connection (a phone that changed from Wi-Fi to mobile data, a server that
// hangs) kept its request open for minutes, and every later request for the same chart joined it. The
// screen then stayed empty until the app was started again, although the internet worked.
// Used by the fetch interceptor, so no screen has to remember it.
//
// Orders, payments and AI answers have no limit here: the app must not give up on something that the
// server may still carry out.

/** Reads that go through edge functions, in milliseconds. */
const FUNCTION_LIMITS: Record<string, number> = {
  'market-data': 10_000, 'fno-live': 12_000, 'yahoo-finance': 15_000, 'yahoo-finance-fundamentals': 15_000,
  'market-movers': 12_000, 'fno-margin': 10_000, 'fno-span-margin': 10_000,
  'fno-replay': 25_000, 'seed-logo': 15_000, 'version-check': 8_000, 'user-cadence-policy': 10_000,
  'get-pricing': 12_000, 'detect-country': 8_000, 'tools-fno-search': 12_000, 'tools-heatmap': 25_000,
  'tools-breadth': 25_000, 'tools-dii-fii': 25_000,
};
/** Paths of the proxy that lead to the functions above. */
const PROXY_LIMITS: [RegExp, number][] = [
  [/\/market\/[a-z]+(?:\?|$)/, FUNCTION_LIMITS['market-data']],
  [/\/(?:live|chain)(?:\?|$)/, FUNCTION_LIMITS['fno-live']],
  [/\/(?:span-)?margin(?:\?|$)/, FUNCTION_LIMITS['fno-margin']],
];
/** Tables, the session and prices of exchanges that are asked directly. */
const TABLE_MS = 12_000;
const SESSION_MS = 15_000;
const EXCHANGE_MS = 10_000;
const FNO_READ = /"action"\s*:\s*"(?:quote|account)"/;

export function requestLimit(url: string, method = 'GET', body?: unknown): number | null {
  const name = url.match(/\/(?:functions\/v1|fn)\/([a-z0-9-]+)/)?.[1];
  if (name) {
    if (name === 'fno-paper') return typeof body === 'string' && FNO_READ.test(body) ? FUNCTION_LIMITS['fno-live'] : null;
    return FUNCTION_LIMITS[name] ?? null;
  }
  // A new session may be asked for twice: the server accepts the previous key when its answer was lost.
  if (/\/auth\/v1\/(?:token|user)(?:\?|$)/.test(url)) return SESSION_MS;
  if (url.includes('/rest/v1/')) return !url.includes('/rest/v1/rpc/') && /^(?:GET|HEAD)$/i.test(method) ? TABLE_MS : null;
  if (/^https:\/\/[a-z0-9.-]*binance\.[a-z]+\//.test(url)) return EXCHANGE_MS;
  return PROXY_LIMITS.find(([path]) => path.test(url))?.[1] ?? null;
}

/** `fetch` that gives up after `ms`, also when the answer starts and then stops coming. */
export async function fetchWithin(doFetch: typeof fetch, input: RequestInfo | URL, init: RequestInit, ms: number): Promise<Response> {
  const controller = new AbortController();
  const outer = init.signal ?? (typeof Request !== 'undefined' && input instanceof Request ? input.signal : null);
  const stop = () => controller.abort(outer?.reason);
  if (outer?.aborted) stop();
  else outer?.addEventListener('abort', stop, { once: true });
  let late = false;
  // Never cleared: once the answer is read, aborting it does nothing.
  setTimeout(() => { late = true; controller.abort(new DOMException('The request timed out.', 'TimeoutError')); }, ms);
  try { return await doFetch(input as RequestInfo, { ...init, signal: controller.signal }); }
  catch (e) { throw late ? new TypeError('Network timeout: no answer in time.') : e; }
}

/** Answers and errors that a second try usually solves: no answer, or a server that was starting or overloaded. */
export const worthAnotherTry = (status: number) => status === 0 || status >= 500;
