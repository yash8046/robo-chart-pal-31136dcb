ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_category_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_category_check CHECK (category = ANY (ARRAY[
  'market_insight','education','price_alert','sip','announcement','market_session',
  'top_gainers','top_losers','crypto_movers','portfolio_update','watchlist','ai_insight',
  'limit_filled','stop_loss_hit','take_profit_hit','breaking_news','major_price_move',
  'daily_summary','market_open','market_close'
]));

ALTER TABLE public.broadcast_notifications DROP CONSTRAINT IF EXISTS broadcast_notifications_category_check;
ALTER TABLE public.broadcast_notifications ADD CONSTRAINT broadcast_notifications_category_check CHECK (category = ANY (ARRAY[
  'market_insight','education','price_alert','sip','announcement','market_session',
  'top_gainers','top_losers','crypto_movers','portfolio_update','watchlist','ai_insight',
  'limit_filled','stop_loss_hit','take_profit_hit','breaking_news','major_price_move',
  'daily_summary','market_open','market_close'
]));