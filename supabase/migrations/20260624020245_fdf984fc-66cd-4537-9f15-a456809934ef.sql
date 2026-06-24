
REVOKE EXECUTE ON FUNCTION public.recalc_achievement_profit(uuid, numeric, numeric) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.recalc_achievement_profit_all() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_force_unlock_achievement(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_reset_achievement(uuid, text) FROM PUBLIC, anon;
