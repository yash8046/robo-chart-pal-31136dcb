// One place that says how each notification behaves: which switch turns it off, which
// Android channel it uses, and whether the daily limit counts for it. No imports, so that
// the app can use it too.

export type NotificationChannel = 'orders' | 'alerts' | 'account' | 'market';

const PREF_COLUMN: Record<string, string> = {
  price_alert: 'price_alerts', sip: 'sip_updates', announcement: 'announcements',
  market_insight: 'market_insights', education: 'education', portfolio_update: 'portfolio_updates',
  market_session: 'market_open', market_open: 'market_open', market_close: 'market_close',
  watchlist: 'watchlist_alerts', top_gainers: 'market_insights', top_losers: 'market_insights',
  crypto_movers: 'market_insights', ai_insight: 'ai_insights', breaking_news: 'breaking_news',
  major_price_move: 'major_price_moves', daily_summary: 'daily_summary', limit_filled: 'limit_filled',
  stop_loss_hit: 'stop_loss_hit', take_profit_hit: 'take_profit_hit', sip_update: 'sip_updates',
  sip_sell_filled: 'sip_updates',
};
const CHANNEL: Record<string, NotificationChannel> = {
  limit_filled: 'orders', stop_loss_hit: 'orders', take_profit_hit: 'orders',
  sip: 'orders', sip_update: 'orders', sip_sell_filled: 'orders',
  price_alert: 'alerts', ai_analysis: 'alerts',
};
/** Messages about money or access. No switch turns them off, because the user must know. */
const ACCOUNT_TYPES = new Set(['payment', 'plan_ending', 'plan_ended', 'plan_expiry', 'plan_expired', 'security']);

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- free-form payload of the senders
type Data = Record<string, any> | null | undefined;

const isAccount = (data: Data) => ACCOUNT_TYPES.has(String(data?.type ?? ''));

/** Messages of the paid plans. send-push checks the plan, because a switch in the app is no protection. */
const PAID_CATEGORIES = new Set(['portfolio_update']);
/** The switches in Settings that a free account cannot turn on. */
export const PAID_SWITCHES = ['portfolio_updates'] as const;
export const needsPaidPlan = (category: string | undefined) => PAID_CATEGORIES.has(category ?? '');

/** Category under which the inbox keeps a message. A repeat is looked up under the same one. */
export function inboxCategory(category: string | undefined, data: Data): string {
  if (category === 'market_session' && ['market_open', 'market_close', 'daily_summary'].includes(data?.preference_category)) return data!.preference_category;
  return category || 'announcement';
}

/** Column of notification_preferences that must be true, or null when no switch applies. */
export function preferenceColumn(category: string | undefined, data: Data): string | null {
  if (!category || isAccount(data)) return null;
  if (category === 'market_session' && ['market_open', 'market_close', 'daily_summary'].includes(data?.preference_category)) {
    return data!.preference_category;
  }
  return PREF_COLUMN[category] ?? null;
}

export function notificationChannel(category: string | undefined, data: Data): NotificationChannel {
  if (isAccount(data)) return 'account';
  return CHANNEL[category ?? ''] ?? 'market';
}

/** The daily limit is there for news. It must never hold back something the user set up. */
export const countsForDailyCap = (category: string | undefined, data: Data) => notificationChannel(category, data) === 'market';
