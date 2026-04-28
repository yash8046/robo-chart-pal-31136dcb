CREATE OR REPLACE FUNCTION public.process_google_play_payment(
  _user_id uuid,
  _product_id text,
  _verified_product_id text,
  _product_type text,
  _purchase_token text,
  _order_id text,
  _purchase_state text,
  _acknowledged boolean,
  _consumed boolean,
  _expires_at timestamp with time zone,
  _credits integer,
  _plan text DEFAULT NULL::text,
  _monthly_credits integer DEFAULT NULL::integer,
  _daily_credits integer DEFAULT NULL::integer,
  _credit_type text DEFAULT 'topup'::text,
  _credit_bucket text DEFAULT 'topup'::text,
  _credit_source text DEFAULT 'google_play_topup'::text,
  _credit_reference_id text DEFAULT NULL::text,
  _raw_response jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  RETURN public.process_google_play_payment(
    _user_id,
    _product_id,
    _verified_product_id,
    _product_type,
    _purchase_token,
    _order_id,
    _purchase_state,
    _acknowledged,
    _consumed,
    _expires_at,
    _credits,
    _plan,
    _monthly_credits,
    _daily_credits,
    _credit_type,
    _credit_bucket,
    _credit_source,
    _credit_reference_id,
    _raw_response,
    now()
  );
END;
$$;