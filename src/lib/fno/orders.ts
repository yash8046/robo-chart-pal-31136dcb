// How the order lists are split and what each status is called. Pure, shared by the F&O orders
// screen, the portfolio and the tests.
import { reasonText } from '../../../supabase/functions/_shared/options/orderNotifications';
import { contractLabel } from '../../../supabase/functions/_shared/options/orders';
import type { FnoOrder, GttOrder } from './api';

export type OrdersTab = 'open' | 'gtt' | 'amo' | 'history';
/** A bracket's two exits are one thing to the user. */
export interface BracketGroup { id: string; stop: FnoOrder; target: FnoOrder }
export type HistoryItem = { id: string; at: number } & ({ kind: 'order'; order: FnoOrder } | { kind: 'gtt'; gtt: GttOrder });
export interface OrderLists { limits: FnoOrder[]; brackets: BracketGroup[]; amo: FnoOrder[]; gtt: GttOrder[][]; history: HistoryItem[] }

const active = (o: FnoOrder) => o.status === 'pending' || o.status === 'open';
const time = (...stamps: (string | null | undefined)[]) => { for (const s of stamps) { const t = s ? Date.parse(s) : NaN; if (t) return t; } return 0; };

export function splitOrders(orders: FnoOrder[], gtts: GttOrder[], historyLimit = 50): OrderLists {
  const groups = new Map<string, FnoOrder[]>();
  const limits: FnoOrder[] = [], amo: FnoOrder[] = [], history: HistoryItem[] = [];
  for (const o of orders) {
    if (active(o)) {
      if (o.amo_status === 'parked') amo.push(o);
      else if (o.order_category === 'limit') limits.push(o);
      else if (o.bracket_group_id) groups.set(o.bracket_group_id, [...(groups.get(o.bracket_group_id) ?? []), o]);
      continue;
    }
    // The half of a bracket that was not needed says nothing the filled half does not say.
    if (o.status === 'cancelled' && (o.order_category === 'stop_loss' || o.order_category === 'target')) continue;
    history.push({ kind: 'order', id: o.id, at: time(o.executed_at, o.cancelled_at, o.created_at), order: o });
  }
  const brackets: BracketGroup[] = [];
  for (const [id, group] of groups) {
    const stop = group.find(o => o.order_category === 'stop_loss'), target = group.find(o => o.order_category === 'target');
    if (stop && target) brackets.push({ id, stop, target });
  }
  const byGroup = new Map<string, GttOrder[]>();
  for (const g of gtts) {
    if (g.status === 'active') byGroup.set(g.group_id, [...(byGroup.get(g.group_id) ?? []), g]);
    else if (g.last_reason !== 'oco_sibling_filled' && g.last_reason !== 'oco_sibling_cancelled') history.push({ kind: 'gtt', id: g.id, at: time(g.triggered_at, g.created_at), gtt: g });
  }
  history.sort((a, b) => b.at - a.at);
  return { limits, brackets, amo, gtt: [...byGroup.values()], history: history.slice(0, historyLimit) };
}

export const openCount = (l: OrderLists) => l.limits.length + l.brackets.length;

export function historyText(item: HistoryItem): { name: string; side: 'buy' | 'sell'; lots: number; expiry: string; status: string; price: number | null; reason: string; tone: 'gain' | 'loss' | 'muted' } {
  if (item.kind === 'gtt') {
    const g = item.gtt;
    const status = g.status === 'triggered' ? 'Triggered' : g.status === 'rejected' ? 'Rejected' : g.status === 'expired' ? 'Expired' : 'Cancelled';
    return { name: contractLabel(g), side: g.side, lots: g.lots, expiry: g.expiry, status: `GTT ${status.toLowerCase()}`, price: g.status === 'triggered' ? g.trigger_price : null, reason: g.status === 'triggered' ? '' : reasonText(g.last_reason), tone: g.status === 'triggered' ? 'gain' : g.status === 'rejected' ? 'loss' : 'muted' };
  }
  const o = item.order;
  const filled = o.status === 'filled' || o.status === 'partially_filled';
  const status = filled
    ? o.order_category === 'stop_loss' ? 'Stop-loss' : o.order_category === 'target' ? 'Target' : o.status === 'filled' ? 'Filled' : 'Partly filled'
    : o.status === 'rejected' || o.amo_status === 'rejected' ? 'Rejected' : o.cancel_reason && o.cancel_reason !== 'user' ? 'Not filled' : 'Cancelled';
  return { name: contractLabel(o), side: o.side, lots: o.lots, expiry: o.expiry, status, price: filled ? o.executed_price : null, reason: filled ? '' : reasonText(o.cancel_reason), tone: filled ? 'gain' : status === 'Rejected' ? 'loss' : 'muted' };
}
