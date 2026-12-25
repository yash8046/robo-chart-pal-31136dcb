import { toast } from 'sonner';
import type { OrderEvent } from '../../../supabase/functions/_shared/options/orders';
import { orderEventText } from '../../../supabase/functions/_shared/options/orderNotifications';
import { firstTime } from '@/lib/notificationEcho';
import { rupees } from './positions';

/** The user has just placed this order, so a message on the screen is enough. Fills are pushed by the server. */
export function notifyFnoPlaced(label: string, kind: 'limit' | 'bracket', price: number | undefined) {
  if (kind === 'bracket') toast.success(`Bracket order placed · ${label}`, { description: `${price ? `Entered at ${rupees(price)}. ` : ''}Stop-loss and target are waiting.` });
  else toast.success(`Limit order placed · ${label}`, { description: price ? `Waiting for ${rupees(price)}. See Orders to change or cancel it.` : 'See Orders to change or cancel it.' });
}

/** Messages for fills, rejections and cancellations the server reports, in the words the push uses. */
export function notifyFnoEvents(events: OrderEvent[] | undefined, silentCancelReasons: string[] = ['user']) {
  for (const e of events ?? []) {
    if (e.type === 'cancelled' && silentCancelReasons.includes(e.reason ?? '')) continue;
    if (!firstTime(`fno_${e.type}:${e.orderId}`)) continue; // the push of the same event was already shown
    const { title, body } = orderEventText(e);
    (e.type === 'filled' ? toast.success : e.type === 'rejected' ? toast.error : toast.message)(title, { description: body });
  }
}
