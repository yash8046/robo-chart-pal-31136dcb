// Words for everything that can happen to an F&O practice order. The app's messages and the push
// notifications both use them, so one event never has two descriptions.
import type { OrderEvent } from './orders.ts';

const money = (n: number) => `₹${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const lots = (n: number) => `${n} lot${n === 1 ? '' : 's'}`;

/** Reasons that are stored as codes. Anything else is already a sentence. */
const REASONS: Record<string, string> = {
  user: 'Cancelled by you',
  day_expired: 'Not reached before the market closed',
  ioc_not_triggered: 'Price was not available at once',
  contract_expired: 'Contract expired',
  position_closed: 'The position was already closed',
  oco: 'The other level was reached',
  oco_sibling_filled: 'The other trigger was used',
  oco_sibling_cancelled: 'The other trigger was cancelled',
  no_position: 'There was no position left to close',
  expired: 'Not reached within its time',
};
export const reasonText = (code: string | null | undefined) => (!code ? '' : REASONS[code] ?? (/^[a-z_]+$/.test(code) ? code.replace(/_/g, ' ') : code));
const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

export function orderEventText(event: OrderEvent): { title: string; body: string } {
  if (event.type !== 'filled') {
    return { title: `${event.type === 'rejected' ? 'Order rejected' : 'Order not filled'}: ${event.label}`, body: sentence(reasonText(event.reason) || 'The order was closed') };
  }
  const what = event.category === 'stop_loss' ? 'Stop-loss reached' : event.category === 'target' ? 'Target reached' : 'Order filled';
  const price = event.price ? `Filled at ${money(event.price)}.` : '';
  const booked = event.realized !== undefined ? ` Booked ${event.realized < 0 ? '-' : '+'}${money(event.realized)}${event.closedLots ? ` on ${lots(event.closedLots)}` : ''}.` : '';
  return { title: `${what}: ${event.label}`, body: `${price}${booked}`.trim() || 'Practice trade done.' };
}

/** The switch in Settings that belongs to this message. */
const category = (kind: string | null | undefined) => (kind === 'stop_loss' ? 'stop_loss_hit' : kind === 'target' ? 'take_profit_hit' : 'limit_filled');

export function orderNotification(userId: string, event: OrderEvent) {
  const { title, body } = orderEventText(event);
  // A finished order leads to the position it changed, any other to the order list.
  const url = event.type === 'filled' ? '/fno?tab=positions' : '/fno?tab=orders';
  return {
    user_ids: [userId], category: event.type === 'filled' ? category(event.category) : 'limit_filled', server_track: true, title, body: `${body} Practice trade.`,
    data: { type: `fno_order_${event.type}`, order_id: event.orderId, dedupe_key: `fno_${event.type}:${event.orderId}`, url, deep_link: url },
  };
}

/** The trigger price was reached and the limit order it holds is now waiting. */
export function gttWaitingNotification(userId: string, gttId: string, label: string, limitPrice: number) {
  return {
    user_ids: [userId], category: 'limit_filled', server_track: true,
    title: `Trigger reached: ${label}`, body: `Your limit order at ${money(limitPrice)} is now waiting. Practice trade.`,
    data: { type: 'fno_gtt_triggered', order_id: gttId, dedupe_key: `fno_gtt:${gttId}`, url: '/fno?tab=orders', deep_link: '/fno?tab=orders' },
  };
}
