
-- Rename mismatched keys to actual env var names (preserving any DB value already set)
UPDATE public.api_settings SET key = 'GOOGLE_AI_API_KEY', description = 'Google Gemini / Generative AI API key' WHERE key = 'GEMINI_API_KEY';
UPDATE public.api_settings SET key = 'FIREBASE_VAPID_PRIVATE_KEY' WHERE key = 'VAPID_PRIVATE_KEY';
UPDATE public.api_settings SET key = 'FIREBASE_VAPID_PUBLIC_KEY' WHERE key = 'VAPID_PUBLIC_KEY';
UPDATE public.api_settings SET key = 'FIREBASE_SERVICE_ACCOUNT_JSON', description = 'Firebase service account JSON used for FCM push' WHERE key = 'FCM_SERVER_KEY';

-- Drop rows that don't map to any real secret (defaults live in code)
DELETE FROM public.api_settings WHERE key IN (
  'FCM_PROJECT_ID',
  'MARKET_RATE_LIMIT_PER_MIN',
  'MARKET_REQUEST_TIMEOUT_MS',
  'BINANCE_BASE_URL',
  'YAHOO_FINANCE_BASE_URL',
  'AI_DEFAULT_MODEL'
);

-- Insert additional real secrets so admins can manage them too
INSERT INTO public.api_settings (key, category, is_secret, description) VALUES
  ('RAZORPAY_PLAN_99',  'razorpay', false, 'Razorpay Plan ID for ₹99 tier'),
  ('RAZORPAY_PLAN_299', 'razorpay', false, 'Razorpay Plan ID for ₹299 tier'),
  ('RAZORPAY_PLAN_499', 'razorpay', false, 'Razorpay Plan ID for ₹499 tier'),
  ('RESEND_API_KEY',    'email',    true,  'Resend API key for transactional email'),
  ('RESEND_FROM_ADDRESS','email',   false, 'Verified From address used by Resend'),
  ('GOOGLE_PLAY_SERVICE_ACCOUNT_JSON', 'push', true, 'Google Play service account JSON for IAP verification'),
  ('FIRECRAWL_API_KEY', 'market',   true,  'Firecrawl API key (managed via Connectors)')
ON CONFLICT (key) DO NOTHING;
