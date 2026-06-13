INSERT INTO public.feature_flags (key, name, description, category, enabled, rollout_percentage, value, target_roles, is_kill_switch)
VALUES ('model_confidence_gauge', 'AI Model Confidence Gauge', 'Show a speedometer with the underlying AI model''s own confidence in AI Insight panels (stocks & crypto).', 'ui', false, 100, '{}'::jsonb, ARRAY[]::text[], false)
ON CONFLICT (key) DO NOTHING;