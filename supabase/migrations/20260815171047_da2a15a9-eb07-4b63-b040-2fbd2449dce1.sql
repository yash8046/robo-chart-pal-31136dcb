ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_category_check;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_category_check
  CHECK (category = ANY (ARRAY[
    'market_insight'::text, 'education'::text, 'price_alert'::text, 'sip'::text,
    'announcement'::text, 'market_session'::text, 'top_gainers'::text, 'top_losers'::text,
    'crypto_movers'::text, 'portfolio_update'::text, 'watchlist'::text, 'ai_insight'::text,
    'ai_analysis'::text, 'limit_filled'::text, 'stop_loss_hit'::text, 'take_profit_hit'::text,
    'breaking_news'::text, 'major_price_move'::text, 'daily_summary'::text,
    'market_open'::text, 'market_close'::text
  ]));

ALTER TABLE public.broadcast_notifications
  DROP CONSTRAINT IF EXISTS broadcast_notifications_category_check;

ALTER TABLE public.broadcast_notifications
  ADD CONSTRAINT broadcast_notifications_category_check
  CHECK (category = ANY (ARRAY[
    'market_insight'::text, 'education'::text, 'price_alert'::text, 'sip'::text,
    'announcement'::text, 'market_session'::text, 'top_gainers'::text, 'top_losers'::text,
    'crypto_movers'::text, 'portfolio_update'::text, 'watchlist'::text, 'ai_insight'::text,
    'ai_analysis'::text, 'limit_filled'::text, 'stop_loss_hit'::text, 'take_profit_hit'::text,
    'breaking_news'::text, 'major_price_move'::text, 'daily_summary'::text,
    'market_open'::text, 'market_close'::text
  ]));