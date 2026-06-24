
-- Add followup tracking so we can force auth sign-out later
ALTER TABLE public.user_bans
  ADD COLUMN IF NOT EXISTS auth_lockout_at timestamptz;

-- Rewrite auto_ban_user to also insert push rows directly
CREATE OR REPLACE FUNCTION public.auto_ban_user(
  _user_id uuid,
  _reason text,
  _source text,
  _signals jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_existing record;
  v_email text;
  v_name  text;
  v_admin record;
  v_dev record;
  v_expires timestamptz := now() + interval '24 hours';
  v_payload jsonb;
  v_supabase_url text;
  v_service_key text;
  v_title text;
  v_body text;
BEGIN
  IF _user_id IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'no_user'); END IF;

  IF public.is_admin(_user_id) OR public.has_role(_user_id, 'super_admin') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'is_admin');
  END IF;

  SELECT * INTO v_existing FROM public.user_bans
   WHERE user_id = _user_id
     AND (expires_at IS NULL OR expires_at > now())
   LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'already_banned');
  END IF;

  SELECT email, full_name INTO v_email, v_name FROM public.profiles WHERE id = _user_id;
  IF v_email IS NULL THEN
    SELECT email::text INTO v_email FROM auth.users WHERE id = _user_id;
  END IF;

  INSERT INTO public.user_bans (user_id, reason, banned_by, expires_at, auto_banned, ban_source, detection_signals)
  VALUES (_user_id, _reason, NULL, v_expires, true, _source, COALESCE(_signals, '{}'::jsonb));

  INSERT INTO public.admin_audit_logs (admin_id, action, target_type, target_id, metadata)
  VALUES (NULL, 'auto_ban_user', 'user', _user_id::text,
          jsonb_build_object('source', _source, 'reason', _reason, 'signals', _signals, 'expires_at', v_expires));

  v_title := 'Auto-ban placed';
  v_body  := format('%s (%s) auto-banned 24h — %s',
                    COALESCE(v_name,'User'), COALESCE(v_email,'unknown'), _reason);

  -- In-app notifications for every admin/super_admin
  FOR v_admin IN
    SELECT DISTINCT ur.user_id FROM public.user_roles ur
    WHERE ur.role IN ('admin','super_admin')
  LOOP
    INSERT INTO public.notifications (user_id, title, body, category, data)
    VALUES (v_admin.user_id, v_title, v_body, 'announcement',
      jsonb_build_object(
        'type','auto_ban','banned_user_id',_user_id,'banned_user_email',v_email,
        'banned_user_name',v_name,'source',_source,'reason',_reason,
        'signals',_signals,'expires_at',v_expires));
  END LOOP;

  -- Push notifications for every admin device
  FOR v_dev IN
    SELECT dt.id FROM public.device_tokens dt
    JOIN public.user_roles ur ON ur.user_id = dt.user_id
    WHERE ur.role IN ('admin','super_admin')
  LOOP
    INSERT INTO public.pending_push_notifications (token_id, title, body, data)
    VALUES (v_dev.id, v_title, v_body,
      jsonb_build_object('type','auto_ban','banned_user_id',_user_id::text,
                         'banned_user_email',COALESCE(v_email,''),'source',_source,'reason',_reason));
  END LOOP;

  -- Email queue
  v_payload := jsonb_build_object(
    'templateName','admin-auto-ban-alert',
    'idempotencyKey', format('auto-ban-%s-%s', _user_id, extract(epoch from now())::bigint),
    'templateData', jsonb_build_object(
      'bannedEmail', v_email,'bannedName', v_name,'reason', _reason,
      'source', _source,'signals', _signals,'expiresAt', v_expires)
  );
  BEGIN
    FOR v_admin IN
      SELECT DISTINCT p.email FROM public.user_roles ur
      JOIN public.profiles p ON p.id = ur.user_id
      WHERE ur.role IN ('admin','super_admin') AND p.email IS NOT NULL
    LOOP
      PERFORM public.enqueue_email('transactional_emails',
        v_payload || jsonb_build_object('recipientEmail', v_admin.email));
    END LOOP;
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  RETURN jsonb_build_object('ok', true, 'expires_at', v_expires, 'email', v_email, 'name', v_name);
END $$;
REVOKE ALL ON FUNCTION public.auto_ban_user(uuid,text,text,jsonb) FROM public;
GRANT EXECUTE ON FUNCTION public.auto_ban_user(uuid,text,text,jsonb) TO service_role;
