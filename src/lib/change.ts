/** How a gain or a loss is written and coloured, the same everywhere. Nothing changed: no sign, no colour. */
const isZero = (v: number) => !Number.isFinite(v) || Math.abs(v) < 0.005;

export const changeTone = (v: number) => (isZero(v) ? 'text-muted-foreground' : v > 0 ? 'text-gain' : 'text-loss');

/** "+₹5.00", "-₹5.00" or "₹0.00". The formatter only sees the amount without its sign. */
export const signed = (v: number, format: (amount: number) => string) =>
  `${isZero(v) ? '' : v > 0 ? '+' : '-'}${format(Math.abs(Number.isFinite(v) ? v : 0))}`;

export const signedPct = (v: number) => signed(v, n => `${n.toFixed(2)}%`);
