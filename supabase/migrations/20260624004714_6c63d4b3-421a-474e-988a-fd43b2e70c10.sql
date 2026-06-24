
-- 1. Extend user_bans with auto-ban metadata
ALTER TABLE public.user_bans
  ADD COLUMN IF NOT EXISTS auto_banned boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ban_source text NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS detection_signals jsonb NOT NULL DEFAULT '{}'::jsonb;

-- 2. user_ip_log — track which IPs each user has used
CREATE TABLE IF NOT EXISTS public.user_ip_log (
  user_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  ip_hash    text NOT NULL,
  ua_hash    text,
  country    text,
  first_seen timestamptz NOT NULL DEFAULT now(),
  last_seen  timestamptz NOT NULL DEFAULT now(),
  hit_count  integer NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id, ip_hash)
);
CREATE INDEX IF NOT EXISTS idx_user_ip_log_ip ON public.user_ip_log(ip_hash, last_seen DESC);
CREATE INDEX IF NOT EXISTS idx_user_ip_log_user ON public.user_ip_log(user_id, last_seen DESC);

GRANT SELECT ON public.user_ip_log TO authenticated;
GRANT ALL ON public.user_ip_log TO service_role;
ALTER TABLE public.user_ip_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins read ip log" ON public.user_ip_log;
CREATE POLICY "Admins read ip log" ON public.user_ip_log FOR SELECT TO authenticated
  USING (public.is_admin(auth.uid()));
DROP POLICY IF EXISTS "Service role manages ip log" ON public.user_ip_log;
CREATE POLICY "Service role manages ip log" ON public.user_ip_log FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

-- 3. log_user_ip — RPC used by edge functions to upsert IP usage
CREATE OR REPLACE FUNCTION public.log_user_ip(
  _user_id uuid,
  _ip_hash text,
  _ua_hash text DEFAULT NULL,
  _country text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF _user_id IS NULL OR _ip_hash IS NULL OR length(_ip_hash) = 0 THEN RETURN; END IF;
  INSERT INTO public.user_ip_log (user_id, ip_hash, ua_hash, country)
  VALUES (_user_id, _ip_hash, _ua_hash, _country)
  ON CONFLICT (user_id, ip_hash) DO UPDATE
    SET last_seen = now(),
        hit_count = public.user_ip_log.hit_count + 1,
        ua_hash = COALESCE(EXCLUDED.ua_hash, public.user_ip_log.ua_hash),
        country = COALESCE(EXCLUDED.country, public.user_ip_log.country);
END $$;
REVOKE ALL ON FUNCTION public.log_user_ip(uuid,text,text,text) FROM public;
GRANT EXECUTE ON FUNCTION public.log_user_ip(uuid,text,text,text) TO service_role;

-- 4. auto_ban_user — places a 24h ban, skips admins, notifies all admins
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
  v_expires timestamptz := now() + interval '24 hours';
  v_payload jsonb;
  v_supabase_url text;
  v_service_key text;
BEGIN
  IF _user_id IS NULL THEN RETURN jsonb_build_object('ok', false, 'reason', 'no_user'); END IF;

  -- Never ban admins / super_admins
  IF public.is_admin(_user_id) OR public.has_role(_user_id, 'super_admin') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'is_admin');
  END IF;

  -- Skip if already actively banned
  SELECT * INTO v_existing FROM public.user_bans
   WHERE user_id = _user_id
     AND (expires_at IS NULL OR expires_at > now())
   LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'already_banned');
  END IF;

  -- Resolve identity for notification
  SELECT email, full_name INTO v_email, v_name FROM public.profiles WHERE id = _user_id;
  IF v_email IS NULL THEN
    SELECT email::text INTO v_email FROM auth.users WHERE id = _user_id;
  END IF;

  -- Insert ban
  INSERT INTO public.user_bans (user_id, reason, banned_by, expires_at, auto_banned, ban_source, detection_signals)
  VALUES (_user_id, _reason, NULL, v_expires, true, _source, COALESCE(_signals, '{}'::jsonb));

  -- Audit
  INSERT INTO public.admin_audit_logs (admin_id, action, target_type, target_id, metadata)
  VALUES (NULL, 'auto_ban_user', 'user', _user_id::text,
          jsonb_build_object('source', _source, 'reason', _reason, 'signals', _signals, 'expires_at', v_expires))
  ON CONFLICT DO NOTHING;

  -- Notify every admin via in-app notifications
  FOR v_admin IN
    SELECT DISTINCT ur.user_id FROM public.user_roles ur
    WHERE ur.role IN ('admin','super_admin')
  LOOP
    INSERT INTO public.notifications (user_id, title, body, category, data)
    VALUES (
      v_admin.user_id,
      'Auto-ban placed',
      format('%s (%s) was auto-banned for 24h — %s', COALESCE(v_name,'User'), COALESCE(v_email,'unknown'), _reason),
      'announcement',
      jsonb_build_object(
        'type', 'auto_ban',
        'banned_user_id', _user_id,
        'banned_user_email', v_email,
        'banned_user_name', v_name,
        'source', _source,
        'reason', _reason,
        'signals', _signals,
        'expires_at', v_expires
      )
    );
  END LOOP;

  -- Queue email for each admin
  v_payload := jsonb_build_object(
    'templateName', 'admin-auto-ban-alert',
    'idempotencyKey', format('auto-ban-%s-%s', _user_id, extract(epoch from now())::bigint),
    'templateData', jsonb_build_object(
      'bannedEmail', v_email,
      'bannedName',  v_name,
      'reason',      _reason,
      'source',      _source,
      'signals',     _signals,
      'expiresAt',   v_expires
    )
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
  EXCEPTION WHEN OTHERS THEN
    -- email infra optional; never fail the ban
    NULL;
  END;

  -- Fire-and-forget pg_net call to follow-up function (auth lockout + push)
  BEGIN
    SELECT decrypted_secret INTO v_supabase_url  FROM vault.decrypted_secrets WHERE name = 'project_url' LIMIT 1;
    SELECT decrypted_secret INTO v_service_key  FROM vault.decrypted_secrets WHERE name = 'service_role_key' LIMIT 1;
    IF v_supabase_url IS NOT NULL AND v_service_key IS NOT NULL THEN
      PERFORM net.http_post(
        url := v_supabase_url || '/functions/v1/auto-ban-followup',
        headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer ' || v_service_key),
        body := jsonb_build_object('user_id', _user_id, 'reason', _reason, 'source', _source, 'signals', _signals, 'email', v_email, 'name', v_name)
      );
    END IF;
  EXCEPTION WHEN OTHERS THEN NULL; END;

  RETURN jsonb_build_object('ok', true, 'expires_at', v_expires);
END $$;
REVOKE ALL ON FUNCTION public.auto_ban_user(uuid,text,text,jsonb) FROM public;
GRANT EXECUTE ON FUNCTION public.auto_ban_user(uuid,text,text,jsonb) TO service_role;

-- 5. Detector: rapid trades
CREATE OR REPLACE FUNCTION public.detect_rapid_trades() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_30s integer;
  v_5m  integer;
BEGIN
  IF NEW.user_id IS NULL THEN RETURN NEW; END IF;
  IF public.is_admin(NEW.user_id) OR public.has_role(NEW.user_id,'super_admin') THEN RETURN NEW; END IF;

  SELECT count(*) INTO v_30s FROM public.paper_trades
   WHERE user_id = NEW.user_id AND created_at > now() - interval '30 seconds';
  IF v_30s > 12 THEN
    PERFORM public.auto_ban_user(NEW.user_id,
      format('Rapid-fire trading: %s trades in 30 seconds', v_30s),
      'rapid_trades',
      jsonb_build_object('trades_30s', v_30s, 'last_symbol', NEW.symbol));
    RETURN NEW;
  END IF;

  SELECT count(*) INTO v_5m FROM public.paper_trades
   WHERE user_id = NEW.user_id AND created_at > now() - interval '5 minutes';
  IF v_5m > 30 THEN
    PERFORM public.auto_ban_user(NEW.user_id,
      format('Trade flood: %s trades in 5 minutes', v_5m),
      'rapid_trades',
      jsonb_build_object('trades_5m', v_5m, 'last_symbol', NEW.symbol));
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_detect_rapid_trades ON public.paper_trades;
CREATE TRIGGER trg_detect_rapid_trades
  AFTER INSERT ON public.paper_trades
  FOR EACH ROW EXECUTE FUNCTION public.detect_rapid_trades();

-- 6. Detector: credit/XP abuse + multi-account on same IP
CREATE OR REPLACE FUNCTION public.detect_abuse_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_hits integer;
  v_distinct_users integer;
  v_other record;
BEGIN
  -- Skip privileged users
  IF NEW.user_id IS NOT NULL AND (public.is_admin(NEW.user_id) OR public.has_role(NEW.user_id,'super_admin')) THEN
    RETURN NEW;
  END IF;

  -- Credit / XP / rate-limit / token-cap abuse
  IF NEW.user_id IS NOT NULL AND NEW.event_type IN ('rate_limit_hit','token_cap_hit','suspicious_burst','invalid_payload') THEN
    SELECT count(*) INTO v_hits FROM public.abuse_events
     WHERE user_id = NEW.user_id
       AND event_type IN ('rate_limit_hit','token_cap_hit','suspicious_burst','invalid_payload')
       AND created_at > now() - interval '5 minutes';
    IF v_hits > 6 THEN
      PERFORM public.auto_ban_user(NEW.user_id,
        format('Abuse pattern: %s abuse signals in 5 min (%s)', v_hits, NEW.event_type),
        CASE WHEN NEW.event_type='token_cap_hit' THEN 'credit_abuse' ELSE 'rate_limit' END,
        jsonb_build_object('hits_5m', v_hits, 'last_event', NEW.event_type, 'fn', NEW.function_name));
    END IF;
  END IF;

  -- Multi-account on same IP
  IF NEW.ip_hash IS NOT NULL THEN
    SELECT count(DISTINCT user_id) INTO v_distinct_users
      FROM public.abuse_events
     WHERE ip_hash = NEW.ip_hash
       AND user_id IS NOT NULL
       AND created_at > now() - interval '24 hours';
    IF v_distinct_users > 4 THEN
      -- Ban the current offender (most recent on that IP); leave others to admin review
      IF NEW.user_id IS NOT NULL THEN
        PERFORM public.auto_ban_user(NEW.user_id,
          format('Multiple accounts (%s) detected on the same network in 24h', v_distinct_users),
          'multi_account',
          jsonb_build_object('distinct_users_24h', v_distinct_users, 'ip_hash', NEW.ip_hash));
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_detect_abuse_event ON public.abuse_events;
CREATE TRIGGER trg_detect_abuse_event
  AFTER INSERT ON public.abuse_events
  FOR EACH ROW EXECUTE FUNCTION public.detect_abuse_event();

-- 7. Surface ban metadata to admin_user_detail (additive helper)
CREATE OR REPLACE FUNCTION public.admin_ban_info(_user_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'user_id', user_id,
    'reason', reason,
    'banned_at', banned_at,
    'expires_at', expires_at,
    'auto_banned', auto_banned,
    'ban_source', ban_source,
    'detection_signals', detection_signals,
    'banned_by', banned_by
  )
  FROM public.user_bans WHERE user_id = _user_id LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.admin_ban_info(uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.admin_ban_info(uuid) TO authenticated;
