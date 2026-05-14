
-- Metadata for notification jobs (friendly labels)
CREATE TABLE IF NOT EXISTS public.notification_job_meta (
  job_name text PRIMARY KEY,
  label text NOT NULL,
  description text,
  category text NOT NULL DEFAULT 'general',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.notification_job_meta ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Super admins read notification_job_meta"
  ON public.notification_job_meta FOR SELECT TO authenticated
  USING (has_role(auth.uid(), 'super_admin'::app_role));

CREATE POLICY "Super admins write notification_job_meta"
  ON public.notification_job_meta FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'super_admin'::app_role))
  WITH CHECK (has_role(auth.uid(), 'super_admin'::app_role));

CREATE POLICY "Service role manages notification_job_meta"
  ON public.notification_job_meta FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

INSERT INTO public.notification_job_meta (job_name, label, description, category) VALUES
  ('notify-opening-bell',           'India Opening Bell',          'Push at Indian market open (9:30 IST).', 'market'),
  ('notify-closing-bell',           'India Closing Bell',          'Push at Indian market close (3:30 IST).', 'market'),
  ('notify-us-opening-bell',        'US Opening Bell',             'Push at US market open.', 'market'),
  ('notify-us-closing-bell',        'US Closing Bell',             'Push at US market close.', 'market'),
  ('hourly-market-notifications',   'Hourly Market Notifications', 'Top gainers / movers digest, weekdays.', 'market'),
  ('notify-crypto-movers-weekday',  'Crypto Movers (Weekday)',     'Crypto movers digest on weekdays.', 'crypto'),
  ('notify-crypto-movers-weekend',  'Crypto Movers (Weekend)',     'Crypto movers digest on weekends.', 'crypto'),
  ('notify-education-daily',        'Daily Education Tip',         'Daily learning push.', 'education'),
  ('notify-plan-expiry-daily',      'Plan Expiry Reminder',        'Reminds users their plan is expiring.', 'lifecycle')
ON CONFLICT (job_name) DO UPDATE
  SET label = EXCLUDED.label, description = EXCLUDED.description, category = EXCLUDED.category, updated_at = now();

-- List notification cron jobs (super admin only)
CREATE OR REPLACE FUNCTION public.admin_list_notification_jobs()
RETURNS TABLE (
  jobid bigint,
  jobname text,
  schedule text,
  active boolean,
  command text,
  label text,
  description text,
  category text,
  managed boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, cron
AS $$
BEGIN
  IF NOT has_role(auth.uid(), 'super_admin'::app_role) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  RETURN QUERY
  SELECT j.jobid, j.jobname, j.schedule, j.active, j.command,
         COALESCE(m.label, j.jobname) AS label,
         m.description,
         COALESCE(m.category, 'other') AS category,
         (m.job_name IS NOT NULL) AS managed
  FROM cron.job j
  LEFT JOIN public.notification_job_meta m ON m.job_name = j.jobname
  WHERE m.job_name IS NOT NULL
     OR j.jobname ILIKE 'notify-%'
     OR j.jobname ILIKE '%notification%'
  ORDER BY COALESCE(m.category,'zz'), j.jobname;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_notification_jobs() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_list_notification_jobs() TO authenticated;

-- Update schedule / active for a managed job
CREATE OR REPLACE FUNCTION public.admin_update_notification_job(
  p_jobname text,
  p_schedule text DEFAULT NULL,
  p_active boolean DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, cron
AS $$
DECLARE
  v_jobid bigint;
  v_old_schedule text;
  v_old_active boolean;
BEGIN
  IF NOT has_role(auth.uid(), 'super_admin'::app_role) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- Validate cron expression: 5 whitespace-separated fields
  IF p_schedule IS NOT NULL THEN
    IF array_length(regexp_split_to_array(btrim(p_schedule), '\s+'), 1) <> 5 THEN
      RAISE EXCEPTION 'invalid cron expression: %', p_schedule;
    END IF;
  END IF;

  SELECT jobid, schedule, active INTO v_jobid, v_old_schedule, v_old_active
  FROM cron.job WHERE jobname = p_jobname;

  IF v_jobid IS NULL THEN
    RAISE EXCEPTION 'job not found: %', p_jobname;
  END IF;

  PERFORM cron.alter_job(
    job_id => v_jobid,
    schedule => COALESCE(p_schedule, v_old_schedule),
    active => COALESCE(p_active, v_old_active)
  );

  INSERT INTO public.admin_audit_logs (actor_id, action, target_type, target_id, metadata)
  VALUES (
    auth.uid(),
    'notification_job.update',
    'cron_job',
    p_jobname,
    jsonb_build_object(
      'old_schedule', v_old_schedule,
      'new_schedule', COALESCE(p_schedule, v_old_schedule),
      'old_active', v_old_active,
      'new_active', COALESCE(p_active, v_old_active)
    )
  );

  RETURN jsonb_build_object('ok', true, 'jobid', v_jobid);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_notification_job(text, text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_update_notification_job(text, text, boolean) TO authenticated;
