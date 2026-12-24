-- SUPERSEDED: do not run. Replaced by supabase/migrations/20261223130000_close_client_writes.sql.
-- Apply ONLY after app build 57 is live in the stores and app_releases.minimum_supported_build = 57.
-- Blocks the app from editing cash, holdings and trade history directly; all changes go through paper-trade.
REVOKE INSERT, UPDATE, DELETE ON public.portfolio_balance FROM authenticated, anon;
REVOKE INSERT, UPDATE, DELETE ON public.paper_trades FROM authenticated, anon;
REVOKE INSERT, UPDATE, DELETE ON public.paper_positions FROM authenticated, anon;
GRANT UPDATE (current_price) ON public.paper_positions TO authenticated; -- live price display refresh only
REVOKE EXECUTE ON FUNCTION public.execute_limit_buy_order(uuid,uuid,numeric,text) FROM authenticated, anon;
REVOKE EXECUTE ON FUNCTION public.execute_limit_sell_order(uuid,uuid,numeric,text) FROM authenticated, anon;
REVOKE EXECUTE ON FUNCTION public.execute_bracket_leg(uuid,uuid,numeric,text) FROM authenticated, anon;
REVOKE EXECUTE ON FUNCTION public.sell_sip_units(uuid,uuid,numeric,numeric) FROM authenticated, anon;
REVOKE EXECUTE ON FUNCTION public.place_bracket_order(uuid,text,text,text,numeric,numeric,numeric,numeric,text) FROM authenticated, anon;
