INSERT INTO public.api_settings (key, value, category, description, is_secret)
VALUES
  ('MODEL_AI_ANALYSIS',     'google/gemini-3-flash-preview', 'ai_models',
    'Model used by ai-analysis (LONG/SHORT insight on stocks & crypto).', false),
  ('MODEL_EXPLAIN_CHART',   'google/gemini-3-flash-preview', 'ai_models',
    'Model used by explain-chart (Explain Chart button).', false),
  ('MODEL_ALGO_BOT_CHAT',   'google/gemini-3-flash-preview', 'ai_models',
    'Model used by Algo Bot for normal chat replies.', false),
  ('MODEL_ALGO_BOT_REPORT', 'google/gemini-2.5-pro',         'ai_models',
    'Model used by Algo Bot for long-form reports (slower, deeper).', false),
  ('MODEL_NOTIFY_INSIGHT',  'google/gemini-2.5-flash-lite',  'ai_models',
    'Model used by hourly market notification copy.', false)
ON CONFLICT (key) DO NOTHING;