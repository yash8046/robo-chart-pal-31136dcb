import type { OrderEvent } from './orders.ts';

const money = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
export function orderNotification(userId: string, event: OrderEvent) {
  const what = event.type === 'filled'
    ? event.category === 'stop_loss' ? 'Stop-loss hit' : event.category === 'target' ? 'Target reached' : 'Limit filled'
    : event.type === 'rejected' ? 'Order rejected' : 'Order cancelled';
  const key = `fno_${event.type}:${event.orderId}`;
  return {
    user_ids: [userId], category: 'price_alert', ignore_daily_cap: true, server_track: true,
    title: `${what}: ${event.label}`,
    body: event.type === 'filled'
      ? `Premium ${money(event.price ?? 0)}${event.realized !== undefined ? ` · realized ${event.realized >= 0 ? '+' : '-'}${money(Math.abs(event.realized))}` : ''} (virtual). Locked funds reconciled.`
      : `${event.reason ?? 'Order closed'}. Locked funds released.`,
    data: { type: `fno_order_${event.type}`, order_id: event.orderId, dedupe_key: key,
      url: '/fno/market?tab=positions', deep_link: '/fno/market?tab=positions' },
  };
}