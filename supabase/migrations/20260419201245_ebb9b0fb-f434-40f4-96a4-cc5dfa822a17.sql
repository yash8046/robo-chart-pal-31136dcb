-- Add next_run_at to sip_plans for flexible scheduling
ALTER TABLE public.sip_plans 
  ADD COLUMN IF NOT EXISTS next_run_at timestamptz;

-- Backfill existing active plans: set next_run_at to start_date 09:00 IST
UPDATE public.sip_plans
SET next_run_at = (start_date::text || ' 09:00:00+05:30')::timestamptz
WHERE next_run_at IS NULL AND status = 'active';

-- Index for fast cron lookup
CREATE INDEX IF NOT EXISTS idx_sip_plans_next_run 
  ON public.sip_plans (next_run_at) 
  WHERE status = 'active';