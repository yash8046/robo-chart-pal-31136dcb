CREATE OR REPLACE FUNCTION public.claim_daily_mission_bonus()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_date date;
  v_total int;
  v_done int;
  v_key text;
  v_balance public.user_credit_balances%ROWTYPE;
  v_total_balance integer;
BEGIN
  IF v_user IS NULL THEN
    RETURN jsonb_build_object('error', 'not_authenticated');
  END IF;

  SELECT max(mission_date) INTO v_date
  FROM public.daily_missions
  WHERE user_id = v_user
    AND mission_date <= ((now() + interval '5 hours 30 minutes')::date + 1);

  IF v_date IS NULL THEN
    RETURN jsonb_build_object('error', 'no_missions');
  END IF;

  SELECT count(*), count(*) FILTER (WHERE completed)
    INTO v_total, v_done
  FROM public.daily_missions
  WHERE user_id = v_user
    AND mission_date = v_date;

  IF v_total < 3 OR v_done < v_total THEN
    RETURN jsonb_build_object('error', 'missions_incomplete', 'completed', v_done, 'total', v_total);
  END IF;

  v_key := 'mission_bonus:' || v_user::text || ':' || v_date::text;
  PERFORM pg_advisory_xact_lock(public._uuid_advisory_key(v_user));

  SELECT balance_after INTO v_total_balance
  FROM public.credit_ledger
  WHERE user_id = v_user AND idempotency_key = v_key;

  IF FOUND THEN
    RETURN jsonb_build_object('success', true, 'awarded', 2, 'replayed', true, 'mission_date', v_date, 'balance_after', v_total_balance);
  END IF;

  PERFORM public.ensure_credit_balance(v_user);
  UPDATE public.user_credit_balances
  SET bonus_credits = COALESCE(bonus_credits, 0) + 2,
      updated_at = now()
  WHERE user_id = v_user;

  SELECT * INTO v_balance
  FROM public.user_credit_balances
  WHERE user_id = v_user;

  v_total_balance := COALESCE(v_balance.daily_credits, 0)
    + COALESCE(v_balance.monthly_credits, 0)
    + COALESCE(v_balance.topup_credits, 0)
    + COALESCE(v_balance.bonus_credits, 0);

  INSERT INTO public.credit_ledger(
    user_id, delta, bucket, kind, source, reference_id,
    idempotency_key, request_hash, metadata, balance_after
  ) VALUES (
    v_user, 2, 'bonus', 'grant', 'daily_mission_bonus',
    'mission_bonus:' || v_date::text, v_key, v_key,
    jsonb_build_object('mission_date', v_date), v_total_balance
  );

  PERFORM public.sync_legacy_credit_balance(v_user);

  RETURN jsonb_build_object('success', true, 'awarded', 2, 'replayed', false, 'mission_date', v_date, 'balance_after', v_total_balance);
END;
$$;

REVOKE ALL ON FUNCTION public.claim_daily_mission_bonus() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.claim_daily_mission_bonus() TO authenticated;