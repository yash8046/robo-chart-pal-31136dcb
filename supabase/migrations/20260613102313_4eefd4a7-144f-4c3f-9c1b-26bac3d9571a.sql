INSERT INTO public.feature_flags (key, name, description, category, enabled, rollout_percentage, value, target_roles, is_kill_switch)
VALUES ('multi_timeframe_analysis', 'Multi-Timeframe Analysis', 'Show consensus bias across 15m, 1H, 4H, 1D and 1W timeframes in AI Insight, with an investor-style guide.', 'ai', true, 100, '{}'::jsonb, ARRAY[]::text[], false)
ON CONFLICT (key) DO NOTHING;