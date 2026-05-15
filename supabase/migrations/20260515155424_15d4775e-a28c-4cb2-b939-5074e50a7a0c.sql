
CREATE OR REPLACE FUNCTION public.admin_set_tester(_user_id uuid, _is_tester boolean, _note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := auth.uid();
BEGIN
  IF NOT is_admin(v_actor) THEN
    RAISE EXCEPTION 'unauthorized' USING ERRCODE = '42501';
  END IF;

  IF _is_tester THEN
    INSERT INTO public.purchase_testers (user_id, note, added_by)
    VALUES (_user_id, _note, v_actor)
    ON CONFLICT (user_id) DO UPDATE SET note = COALESCE(EXCLUDED.note, public.purchase_testers.note);

    UPDATE public.purchases
    SET environment = 'test',
        purchase_type = 'sandbox',
        is_test = true,
        verified_server_side = true,
        updated_at = now()
    WHERE user_id = _user_id;

    UPDATE public.google_play_purchases
    SET environment = 'test',
        purchase_type = 'sandbox',
        is_test = true,
        verified_server_side = true,
        updated_at = now()
    WHERE user_id = _user_id;
  ELSE
    DELETE FROM public.purchase_testers WHERE user_id = _user_id;
  END IF;

  INSERT INTO public.admin_audit_logs (actor_id, action, target_type, target_id, metadata)
  VALUES (v_actor, CASE WHEN _is_tester THEN 'mark_tester' ELSE 'unmark_tester' END,
          'user', _user_id::text, jsonb_build_object('note', _note));

  RETURN jsonb_build_object('ok', true, 'is_tester', _is_tester);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_set_tester(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_tester(uuid, boolean, text) TO authenticated;
