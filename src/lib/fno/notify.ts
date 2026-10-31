import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import type { OrderEvent } from '../../../supabase/functions/_shared/options/orders';

const URL = '/#/fno/market?tab=positions';

/** Same self-push path as equity limit notifications (category price_alert, dedupe keys). */
async function sendPush(title: string, body: string, data: Record<string, string>) {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user?.id) return;
    await supabase.functions.invoke('send-push', { body: { user_ids: [user.id], title, body, category: 'price_alert', ignore_daily_cap: true, data: { url: URL, ...data } } });
  } catch (e) { console.warn('[fno push] failed', e); }
}

const money = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function notifyFnoPlaced(label: string, kind: 'limit' | 'bracket', price: number | undefined, orderId: string) {
  const title = kind === 'bracket' ? `Bracket placed: ${label}` : `F&O limit placed: ${label}`;
  const body = kind === 'bracket' ? `Entered at ${price ? money(price) : 'market'} with stop-loss and target exits` : `Waiting for premium ${price ? money(price) : ''}`;
  toast.success(title, { description: body });
  void sendPush(title, body, { type: 'fno_order_placed', dedupe_key: `fno_placed:${orderId}` });
}

/** Toast + push for fills, rejections and cancellations reported by the server. */
export function notifyFnoEvents(events: OrderEvent[] | undefined, silentCancelReasons: string[] = ['user']) {
  for (const e of events ?? []) {
    if (e.type === 'filled') {
      const what = e.category === 'stop_loss' ? 'Stop-loss hit' : e.category === 'target' ? 'Target reached' : e.category === 'bracket_entry' ? 'Bracket entry filled' : 'Limit filled';
      const title = `${what}: ${e.label}`;
      const body = `Premium ${e.price !== undefined ? money(e.price) : ''}${e.realized !== undefined ? ` · realized ${e.realized >= 0 ? '+' : '-'}${money(Math.abs(e.realized))}` : ''} (virtual)`;
      toast.success(title, { description: body });
      if (e.category !== 'bracket_entry') void sendPush(title, body, { type: 'fno_order_filled', dedupe_key: `fno_fill:${e.orderId}` });
    } else if (e.type === 'rejected') {
      toast.error(`Order rejected: ${e.label}`, { description: e.reason });
      void sendPush(`F&O order rejected: ${e.label}`, e.reason ?? 'Order could not be filled', { type: 'fno_order_rejected', dedupe_key: `fno_reject:${e.orderId}` });
    } else if (e.type === 'cancelled' && !silentCancelReasons.includes(e.reason ?? '')) {
      const why = e.reason === 'day_expired' ? 'DAY order expired at session close' : e.reason === 'ioc_not_triggered' ? 'IOC not filled immediately' : e.reason === 'contract_expired' ? 'Contract expired' : 'Cancelled';
      toast.message(`${why}: ${e.label}`, { description: 'Locked funds released.' });
      void sendPush(`F&O order cancelled: ${e.label}`, `${why}. Locked funds released.`, { type: 'fno_order_cancelled', dedupe_key: `fno_cancel:${e.orderId}` });
    }
  }
}
