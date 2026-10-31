export interface BreadthQuote { price: number; previousClose: number; sourceAt: number }
export function calculateBreadth(expected: number, quotes: BreadthQuote[], nowMs: number, maxAgeMs: number) {
  const valid = quotes.filter(q => Number.isFinite(q.price) && q.price > 0 && Number.isFinite(q.previousClose) && q.previousClose > 0 && Number.isFinite(q.sourceAt) && q.sourceAt <= nowMs + 60000 && nowMs - q.sourceAt <= maxAgeMs);
  const advancers = valid.filter(q => q.price > q.previousClose).length;
  const decliners = valid.filter(q => q.price < q.previousClose).length;
  return { advancers, decliners, unchanged: valid.length - advancers - decliners, expected, missing: Math.max(0, expected - valid.length),
    source_at: valid.length ? new Date(Math.min(...valid.map(q => q.sourceAt))).toISOString() : null,
    source_to: valid.length ? new Date(Math.max(...valid.map(q => q.sourceAt))).toISOString() : null,
    ratio: decliners > 0 ? advancers / decliners : null };
}