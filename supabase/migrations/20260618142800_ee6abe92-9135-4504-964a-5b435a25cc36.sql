
-- Reverse-sync: when something writes legacy user_credits.credits, mirror into user_credit_balances as topup
CREATE OR REPLACE FUNCTION public.sync_user_credits_to_balance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _current integer;
BEGIN
  -- Skip if called from within our own canonical sync path
  IF current_setting('app.skip_legacy_sync', true) = 'on' THEN
    RETURN NEW;
  END IF;
  PERFORM public.ensure_credit_balance(NEW.user_id);
  SELECT (daily_credits + monthly_credits +
          CASE WHEN bonus_expires_at IS NULL OR bonus_expires_at > now() THEN bonus_credits ELSE 0 END
          + topup_credits)
    INTO _current
  FROM public.user_credit_balances WHERE user_id = NEW.user_id;

  -- Only react when legacy value is HIGHER than canonical (i.e. an external grant)
  IF NEW.credits > COALESCE(_current, 0) THEN
    UPDATE public.user_credit_balances
    SET topup_credits = topup_credits + (NEW.credits - COALESCE(_current, 0)),
        updated_at = now()
    WHERE user_id = NEW.user_id;

    INSERT INTO public.credit_ledger (user_id, delta, bucket, source, reference_id, balance_after, metadata)
    VALUES (NEW.user_id, NEW.credits - COALESCE(_current, 0), 'topup', 'legacy_user_credits_sync', NULL,
            NEW.credits, jsonb_build_object('reason', 'reverse_sync_from_user_credits'));
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_user_credits_to_balance ON public.user_credits;
CREATE TRIGGER trg_sync_user_credits_to_balance
AFTER INSERT OR UPDATE OF credits ON public.user_credits
FOR EACH ROW EXECUTE FUNCTION public.sync_user_credits_to_balance();

-- Reverse-sync: when something writes legacy user_subscriptions.bonus_credits, mirror into user_credit_balances
CREATE OR REPLACE FUNCTION public.sync_user_subscriptions_bonus_to_balance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _active_bonus integer;
BEGIN
  IF current_setting('app.skip_legacy_sync', true) = 'on' THEN
    RETURN NEW;
  END IF;
  IF COALESCE(NEW.bonus_credits, 0) = COALESCE(OLD.bonus_credits, 0) THEN
    RETURN NEW;
  END IF;
  PERFORM public.ensure_credit_balance(NEW.user_id);

  SELECT CASE WHEN bonus_expires_at IS NULL OR bonus_expires_at > now() THEN bonus_credits ELSE 0 END
    INTO _active_bonus
  FROM public.user_credit_balances WHERE user_id = NEW.user_id;

  IF COALESCE(NEW.bonus_credits, 0) > COALESCE(_active_bonus, 0) THEN
    UPDATE public.user_credit_balances
    SET bonus_credits = COALESCE(NEW.bonus_credits, 0),
        bonus_expires_at = COALESCE(NEW.bonus_credits_expiry, now() + interval '365 days'),
        updated_at = now()
    WHERE user_id = NEW.user_id;

    INSERT INTO public.credit_ledger (user_id, delta, bucket, source, reference_id, balance_after, metadata)
    VALUES (NEW.user_id,
            COALESCE(NEW.bonus_credits, 0) - COALESCE(_active_bonus, 0),
            'bonus', 'legacy_subscription_sync', NULL,
            COALESCE(NEW.bonus_credits, 0),
            jsonb_build_object('reason', 'reverse_sync_from_user_subscriptions'));
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_user_subscriptions_bonus_to_balance ON public.user_subscriptions;
CREATE TRIGGER trg_sync_user_subscriptions_bonus_to_balance
AFTER UPDATE OF bonus_credits ON public.user_subscriptions
FOR EACH ROW EXECUTE FUNCTION public.sync_user_subscriptions_bonus_to_balance();

-- Update canonical sync_legacy_credit_balance to set the skip flag so we don't loop
CREATE OR REPLACE FUNCTION public.sync_legacy_credit_balance(_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _b public.user_credit_balances%ROWTYPE;
  _active_bonus integer;
  _total integer;
BEGIN
  PERFORM set_config('app.skip_legacy_sync', 'on', true);
  SELECT * INTO _b FROM public.user_credit_balances WHERE user_id = _user_id;
  IF NOT FOUND THEN RETURN; END IF;
  _active_bonus := CASE WHEN _b.bonus_expires_at IS NULL OR _b.bonus_expires_at > now() THEN _b.bonus_credits ELSE 0 END;
  _total := _b.daily_credits + _b.monthly_credits + _active_bonus + _b.topup_credits;

  INSERT INTO public.user_credits (user_id, credits, updated_at)
  VALUES (_user_id, _total, now())
  ON CONFLICT (user_id) DO UPDATE SET credits = EXCLUDED.credits, updated_at = now();

  UPDATE public.user_subscriptions
  SET bonus_credits = _active_bonus,
      bonus_credits_expiry = _b.bonus_expires_at,
      updated_at = now()
  WHERE user_id = _user_id;
END;
$$;

COMMENT ON TABLE public.user_credit_balances IS 'CANONICAL source of truth for user credit balances. All reads should go here. user_credits and user_subscriptions.bonus_credits are legacy mirrors kept in sync by sync_legacy_credit_balance() and reverse-sync triggers.';
COMMENT ON TABLE public.user_credits IS 'LEGACY mirror of user_credit_balances. Do not write directly — use grant_credits_v2 / admin_grant_credits.';
