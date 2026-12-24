// Requests during which no full-screen ad may appear: practice orders, purchases
// and AI answers. Used by the fetch interceptor, so no screen has to remember it.
const CRITICAL = new Set([
  'paper-trade', 'fno-paper', 'gtt',
  'verify-payment', 'finalize-google-play-purchase', 'verify-apple-purchase',
  'razorpay-create-order', 'razorpay-verify-payment', 'razorpay-create-subscription', 'razorpay-cancel-subscription',
  'ai-analysis', 'ai-explanation', 'algo-bot', 'explain-chart', 'explain-trade', 'nl-to-strategy', 'fno-ai-insight', 'journal-review',
]);
// The F&O screens ask for prices and the account all the time; those are no orders.
const FNO_READ = /"action"\s*:\s*"(?:quote|account)"/;

export function isCriticalRequest(url: string, body?: unknown): boolean {
  const name = url.match(/\/(?:functions\/v1|fn)\/([a-z0-9-]+)/)?.[1];
  if (!name || !CRITICAL.has(name)) return false;
  return !(name === 'fno-paper' && typeof body === 'string' && FNO_READ.test(body));
}
