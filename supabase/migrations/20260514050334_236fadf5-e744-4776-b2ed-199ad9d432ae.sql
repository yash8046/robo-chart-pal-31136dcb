CREATE OR REPLACE FUNCTION public.set_api_settings_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TABLE public.api_settings (
  key text PRIMARY KEY,
  value text,
  category text NOT NULL DEFAULT 'general',
  description text,
  is_secret boolean NOT NULL DEFAULT true,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.api_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Super admins read api_settings"
ON public.api_settings FOR SELECT TO authenticated
USING (has_role(auth.uid(), 'super_admin'::app_role));

CREATE POLICY "Super admins insert api_settings"
ON public.api_settings FOR INSERT TO authenticated
WITH CHECK (has_role(auth.uid(), 'super_admin'::app_role));

CREATE POLICY "Super admins update api_settings"
ON public.api_settings FOR UPDATE TO authenticated
USING (has_role(auth.uid(), 'super_admin'::app_role))
WITH CHECK (has_role(auth.uid(), 'super_admin'::app_role));

CREATE POLICY "Super admins delete api_settings"
ON public.api_settings FOR DELETE TO authenticated
USING (has_role(auth.uid(), 'super_admin'::app_role));

CREATE POLICY "Service role manages api_settings"
ON public.api_settings FOR ALL TO public
USING (auth.role() = 'service_role')
WITH CHECK (auth.role() = 'service_role');

CREATE TRIGGER update_api_settings_updated_at
BEFORE UPDATE ON public.api_settings
FOR EACH ROW EXECUTE FUNCTION public.set_api_settings_updated_at();

INSERT INTO public.api_settings (key, category, description, is_secret) VALUES
  ('RAZORPAY_KEY_ID', 'razorpay', 'Razorpay public Key ID (rzp_test_... or rzp_live_...)', false),
  ('RAZORPAY_KEY_SECRET', 'razorpay', 'Razorpay Key Secret', true),
  ('RAZORPAY_WEBHOOK_SECRET', 'razorpay', 'Razorpay webhook signing secret', true),
  ('RAZORPAY_MODE', 'razorpay', 'Either "test" or "live"', false),
  ('LOVABLE_API_KEY', 'ai', 'Lovable AI Gateway key', true),
  ('GEMINI_API_KEY', 'ai', 'Google Gemini API key', true),
  ('OPENAI_API_KEY', 'ai', 'OpenAI API key', true),
  ('AI_DEFAULT_MODEL', 'ai', 'Default AI model identifier (e.g. google/gemini-2.5-flash)', false),
  ('YAHOO_FINANCE_BASE_URL', 'market', 'Yahoo Finance base URL', false),
  ('BINANCE_BASE_URL', 'market', 'Binance API base URL', false),
  ('MARKET_REQUEST_TIMEOUT_MS', 'market', 'Request timeout in ms for market data calls', false),
  ('MARKET_RATE_LIMIT_PER_MIN', 'market', 'Max requests per minute per user', false),
  ('FCM_SERVER_KEY', 'push', 'Firebase Cloud Messaging server key', true),
  ('FCM_PROJECT_ID', 'push', 'Firebase project ID', false),
  ('VAPID_PUBLIC_KEY', 'push', 'Web Push VAPID public key', false),
  ('VAPID_PRIVATE_KEY', 'push', 'Web Push VAPID private key', true)
ON CONFLICT (key) DO NOTHING;