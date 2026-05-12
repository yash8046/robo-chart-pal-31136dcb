CREATE OR REPLACE FUNCTION public.get_order_system_diagnostics()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public, cron, net
AS $$
DECLARE
  v_cron_jobs jsonb := '[]'::jsonb;
  v_cron_runs jsonb := '[]'::jsonb;
  v_http jsonb := '[]'::jsonb;
  v_orders jsonb := '{}'::jsonb;
  v_runs jsonb := '[]'::jsonb;
  v_dupes jsonb := '[]'::jsonb;
  v_tokens jsonb := '[]'::jsonb;
BEGIN
  BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('jobid', jobid, 'jobname', jobname, 'schedule', schedule, 'active', active, 'command', left(command, 220))), '[]'::jsonb)
    INTO v_cron_jobs FROM cron.job WHERE jobname ILIKE '%limit%';
  EXCEPTION WHEN OTHERS THEN v_cron_jobs := jsonb_build_array(jsonb_build_object('error', SQLERRM)); END;

  BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('jobid', jobid, 'status', status, 'return_message', left(COALESCE(return_message, ''), 260), 'start_time', start_time, 'end_time', end_time)), '[]'::jsonb)
    INTO v_cron_runs FROM (
      SELECT jobid, status, return_message, start_time, end_time
      FROM cron.job_run_details
      WHERE start_time > now() - interval '1 day'
        AND jobid IN (SELECT jobid FROM cron.job WHERE jobname ILIKE '%limit%')
      ORDER BY start_time DESC LIMIT 20
    ) r;
  EXCEPTION WHEN OTHERS THEN v_cron_runs := jsonb_build_array(jsonb_build_object('error', SQLERRM)); END;

  BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('status_code', status_code, 'created', created, 'timed_out', timed_out, 'error_msg', error_msg, 'content', left(COALESCE(content, ''), 240))), '[]'::jsonb)
    INTO v_http FROM (
      SELECT status_code, created, timed_out, error_msg, content
      FROM net._http_response
      WHERE created > now() - interval '6 hours'
      ORDER BY created DESC LIMIT 20
    ) h;
  EXCEPTION WHEN OTHERS THEN v_http := jsonb_build_array(jsonb_build_object('error', SQLERRM)); END;

  BEGIN
    SELECT jsonb_build_object(
      'active', count(*) FILTER (WHERE status IN ('pending','open','triggered','executing')),
      'pending', count(*) FILTER (WHERE status='pending'),
      'open', count(*) FILTER (WHERE status='open'),
      'executing', count(*) FILTER (WHERE status='executing'),
      'failed', count(*) FILTER (WHERE status='failed'),
      'filled', count(*) FILTER (WHERE status='filled'),
      'last_update', max(updated_at)
    ) INTO v_orders FROM public.limit_orders;
  EXCEPTION WHEN OTHERS THEN v_orders := jsonb_build_object('error', SQLERRM); END;

  BEGIN
    SELECT COALESCE(jsonb_agg(to_jsonb(x)), '[]'::jsonb) INTO v_runs FROM (
      SELECT id, started_at, finished_at, source, force, indian_market_open, us_market_open,
             pending_count, triggered_count, filled_count, failed_count, skipped_count, error_count, status, error
      FROM public.order_execution_runs ORDER BY started_at DESC LIMIT 10
    ) x;
  EXCEPTION WHEN OTHERS THEN v_runs := jsonb_build_array(jsonb_build_object('error', SQLERRM)); END;

  BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('token_prefix', left(token, 12), 'users', users, 'platforms', platforms, 'last_seen', last_seen)), '[]'::jsonb)
    INTO v_dupes FROM (
      SELECT token, count(distinct user_id) users, array_agg(distinct platform) platforms, max(last_seen_at) last_seen
      FROM public.device_tokens GROUP BY token HAVING count(distinct user_id) > 1
      ORDER BY users DESC LIMIT 20
    ) d;
  EXCEPTION WHEN OTHERS THEN v_dupes := jsonb_build_array(jsonb_build_object('error', SQLERRM)); END;

  BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('user_id', user_id, 'platform', platform, 'token_prefix', left(token, 12), 'last_seen_at', last_seen_at)), '[]'::jsonb)
    INTO v_tokens FROM (
      SELECT user_id, platform, token, last_seen_at FROM public.device_tokens
      ORDER BY last_seen_at DESC LIMIT 50
    ) t;
  EXCEPTION WHEN OTHERS THEN v_tokens := jsonb_build_array(jsonb_build_object('error', SQLERRM)); END;

  RETURN jsonb_build_object(
    'generated_at', now(),
    'cron_jobs', v_cron_jobs,
    'cron_recent_runs', v_cron_runs,
    'http_recent', v_http,
    'orders', v_orders,
    'recent_runs', v_runs,
    'duplicate_tokens', v_dupes,
    'token_mappings', v_tokens
  );
END;
$$;