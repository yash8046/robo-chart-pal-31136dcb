-- Seed api_settings row for the AI gateway failover panel.
-- The edge functions read this at runtime (60 s cache); admins swap
-- gateways from Admin → API Keys → AI Gateway without a redeploy.
INSERT INTO public.api_settings (key, value, category, description, is_secret)
VALUES
  (
    'AI_GATEWAY_BASE_URL',
    NULL, -- NULL → the shared helper falls back to Lovable's default
    'ai',
    'AI gateway base URL (OpenAI-compatible chat/completions endpoint). Empty = Lovable default. Admin-swappable failover.',
    FALSE
  ),
  (
    'AI_GATEWAY_AUTH_HEADER',
    NULL, -- NULL → defaults to "Lovable-API-Key"; set to "Authorization" for Bearer-style gateways
    'ai',
    'HTTP header name used to send the AI gateway API key. Default: "Lovable-API-Key". Use "Authorization" for OpenAI/OpenRouter (prefixed with "Bearer ").',
    FALSE
  )
ON CONFLICT (key) DO NOTHING;
