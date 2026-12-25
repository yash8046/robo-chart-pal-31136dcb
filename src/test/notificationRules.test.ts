import { describe, expect, it, vi } from 'vitest';
import { countsForDailyCap, notificationChannel, preferenceColumn } from '../../supabase/functions/_shared/notifications/policy';
import { cryptoOrderPush } from '../../supabase/functions/_shared/notifications/cryptoOrderPush';
import { cryptoFillUsd, cryptoOrderHit, settleCryptoOrder, type CryptoOrder } from '../../supabase/functions/_shared/market/cryptoOrders';
import { alertCondition, alertReached } from '../../supabase/functions/_shared/market/priceAlerts';
import { orderNotification } from '../../supabase/functions/_shared/options/orderNotifications';
import { orderEndedCopy, orderFillCopy, planEndingCopy, planName, portfolioCopy, priceAlertCopy } from '../../supabase/functions/_shared/notificationCopy';
import { planReminders, type Entitlement } from '../../supabase/functions/notify-plan-expiry/planReminders';

const none = { cancelAtEnd: new Set<string>(), appleOff: new Set<string>() };

describe('which switch, channel and limit apply', () => {
  it('puts F&O order results on the order switches, not on price alerts', () => {
    const event = { orderId: 'o', type: 'filled' as const, category: 'stop_loss' as const, label: 'NIFTY 24000 CE', price: 12 };
    expect(orderNotification('u', event)).toMatchObject({ category: 'stop_loss_hit', server_track: true });
    expect(orderNotification('u', { ...event, category: 'target' }).category).toBe('take_profit_hit');
    expect(orderNotification('u', { ...event, category: 'limit' }).category).toBe('limit_filled');
    expect(orderNotification('u', { ...event, type: 'rejected', reason: 'no cash' }).category).toBe('limit_filled');
  });
  it('lets no switch and no limit hold back messages about payments and the plan', () => {
    for (const type of ['payment', 'plan_ending', 'plan_ended']) {
      expect(preferenceColumn('announcement', { type })).toBeNull();
      expect(notificationChannel('announcement', { type })).toBe('account');
      expect(countsForDailyCap('announcement', { type })).toBe(false);
    }
    expect(preferenceColumn('announcement', {})).toBe('announcements');
  });
  it('limits only news', () => {
    expect(['limit_filled', 'stop_loss_hit', 'take_profit_hit', 'sip', 'price_alert'].some((c) => countsForDailyCap(c, null))).toBe(false);
    expect(['market_session', 'education', 'watchlist', 'portfolio_update'].every((c) => countsForDailyCap(c, null))).toBe(true);
    expect(preferenceColumn('market_session', { preference_category: 'daily_summary' })).toBe('daily_summary');
  });
});

describe('words', () => {
  it('says what happened without emoji, greeting or pressure', () => {
    const fill = orderFillCopy({ category: 'stop_loss', symbol: 'TCS.NS', side: 'sell', quantity: 10, fillPriceText: '₹3,400.00', pnlText: '-₹120.00' });
    expect(fill).toEqual({ title: 'Stop-loss reached: TCS', body: 'Sold 10 at ₹3,400.00. Result -₹120.00. Practice trade.' });
    expect(orderEndedCopy({ symbol: 'AAPL', side: 'buy', quantity: 2, priceText: '$180.00', reason: 'expired_eod' }).body)
      .toBe('Buy 2 at $180.00. The price was not reached before the market closed.');
    expect(priceAlertCopy({ symbol: 'BTCUSDT', condition: 'below', label: '₹85,00,000.00', nowText: '$96,200.00' }).title).toBe('BTC fell to ₹85,00,000.00');
    const loss = portfolioCopy([{ display: 'INFY.NS', changePct: -4.2 }, { display: 'TCS', changePct: 3.1 }]);
    expect(loss).toEqual({ title: '2 big moves in your practice portfolio', body: 'INFY -4.20%, TCS +3.10%.' });
    expect(JSON.stringify([fill, loss, planEndingCopy('trader', 1)])).not.toMatch(/\p{Extended_Pictographic}|\{name\}|Hi /u);
  });
  it('uses the plan names customers know', () => {
    expect([planName('starter_plus'), planName('trader'), planName('pro'), planName('algo_299'), planName('pro_yearly'), planName('credits_25')])
      .toEqual(['Basic', 'Pro', 'Elite', 'Pro', 'Pro', null]);
    expect(planEndingCopy('pro', 3).title).toBe('Your Elite plan ends in 3 days');
  });
});

describe('plan reminders', () => {
  const now = Date.parse('2026-12-24T03:30:00Z');
  const row = (source: string, days: number): Entitlement => ({ user_id: source, plan: 'trader', source, current_period_end: new Date(now + days * 86_400_000).toISOString() });
  it('stays silent for a plan that renews by itself', () => {
    expect(planReminders([row('google_play', 2.5), row('razorpay', 0.5), row('apple_app_store', 2.5)], none, now)).toEqual([]);
  });
  it('reminds three days and one day before the end when the renewal is off', () => {
    const off = { cancelAtEnd: new Set(['google_play']), appleOff: new Set(['apple_app_store']) };
    const kinds = (days: number) => planReminders([row('google_play', days), row('apple_app_store', days), row('admin_grant', days)], off, now).map((r) => `${r.user_id}:${r.kind}:${r.daysLeft}`);
    expect(kinds(2.5)).toEqual(['google_play:ending:3', 'apple_app_store:ending:3', 'admin_grant:ending:3']);
    expect(kinds(1.5)).toEqual([]);
    expect(kinds(0.5)).toEqual(['google_play:ending:1', 'apple_app_store:ending:1', 'admin_grant:ending:1']);
    // Google reports the end itself.
    expect(kinds(-0.2)).toEqual(['apple_app_store:ended:0', 'admin_grant:ended:0']);
    expect(kinds(-2)).toEqual([]);
  });
});

describe('price alerts', () => {
  it('derives the direction from the price now and fires at the level', () => {
    expect([alertCondition(110, 100), alertCondition(90, 100)]).toEqual(['above', 'below']);
    expect(alertReached({ condition: 'above', price: '110' }, 110)).toBe(true);
    expect(alertReached({ condition: 'above', price: 110 }, 109.99)).toBe(false);
    expect(alertReached({ condition: 'below', price: 90 }, 0)).toBe(false);
  });
});

describe('waiting crypto orders', () => {
  const order = (over: Partial<CryptoOrder> = {}): CryptoOrder => ({
    id: 'o1', user_id: 'u1', pair: 'BTCUSDT', side: 'buy', order_category: 'limit', limit_price_usd: '100', account_price_inr: '8500', quantity: '2',
    display_currency: 'INR', status: 'pending', expires_at: '2099-01-01T00:00:00Z', ...over,
  });
  const tools = () => ({ rpc: vi.fn(async () => ({ result: 'success', order_id: 'o1' })), charges: vi.fn(() => ({ total: 5, breakdown: {} })) });

  it('fills a limit at the better price and a stop-loss at the market price', () => {
    expect([cryptoOrderHit(order(), 101), cryptoOrderHit(order(), 99)]).toEqual([false, true]);
    expect(cryptoFillUsd(order(), 99)).toBe(99);
    expect(cryptoFillUsd(order({ side: 'sell' }), 103)).toBe(103);
    const stop = order({ side: 'sell', order_category: 'stop_loss' });
    expect([cryptoOrderHit(stop, 100.5), cryptoOrderHit(stop, 95)]).toEqual([false, true]);
    expect(cryptoFillUsd(stop, 95)).toBe(95);
  });
  it('moves the account price with the dollar price and charges the traded amount', async () => {
    const t = tools();
    const done = await settleCryptoOrder(order(), 90, t);
    expect(t.charges).toHaveBeenCalledWith(8500 * 0.9 * 2);
    expect(t.rpc).toHaveBeenCalledWith('pt_crypto_fill_order', expect.objectContaining({ _order_id: 'o1', _fill_price_usd: 90, _fill_account_price_inr: 7650, _charges: 5 }));
    expect(done).toMatchObject({ result: 'success', fill_price_usd: 90, account_price_inr: 7650 });
  });
  it('leaves the order alone without a price, ends it after its time and never touches a final one', async () => {
    const t = tools();
    expect(await settleCryptoOrder(order(), null, t)).toEqual({ result: 'no_price' });
    expect(await settleCryptoOrder(order({ status: 'filled' }), 90, t)).toMatchObject({ result: 'already_final_or_not_found' });
    expect(t.rpc).not.toHaveBeenCalled();
    await settleCryptoOrder(order({ expires_at: '2020-01-01T00:00:00Z' }), 90, t);
    expect(t.rpc).toHaveBeenCalledExactlyOnceWith('pt_crypto_cancel_order', expect.objectContaining({ _status: 'expired' }));
  });
  it('writes the message in the currency of the order, with one key per order', () => {
    const inr = cryptoOrderPush(order(), { usd: 90, accountInr: 7650 });
    expect(inr).toMatchObject({ category: 'limit_filled', title: 'Order filled: BTC', body: 'Bought 2 at ₹7,650.00. Practice trade.', data: { dedupe_key: 'crypto_fill:o1' } });
    expect(cryptoOrderPush(order({ display_currency: 'USD' }), { usd: 90, accountInr: 9000 }).body).toContain('$90.00');
    expect(cryptoOrderPush(order({ side: 'sell', order_category: 'stop_loss' }), { usd: 90, accountInr: 7650 }).category).toBe('stop_loss_hit');
    expect(cryptoOrderPush(order(), null)).toMatchObject({ category: 'limit_filled', title: 'Order not filled: BTC' });
  });
});
