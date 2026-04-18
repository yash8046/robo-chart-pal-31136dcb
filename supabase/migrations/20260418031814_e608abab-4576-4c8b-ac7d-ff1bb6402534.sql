-- 1. Lock down user_subscriptions: drop broad UPDATE, add narrow column-restricted policy
DROP POLICY IF EXISTS "Users can update own subscription" ON public.user_subscriptions;

-- Narrow policy: users can update their row but a trigger will block changes to sensitive columns
CREATE POLICY "Users can update own subscription daily counters"
  ON public.user_subscriptions
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Trigger that prevents authenticated users from changing plan/credit allowances/billing fields.
-- Service role bypasses RLS but also bypasses this trigger via the role check.
CREATE OR REPLACE FUNCTION public.protect_subscription_sensitive_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Allow service_role to change anything
  IF auth.role() = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF NEW.plan IS DISTINCT FROM OLD.plan
     OR NEW.monthly_credits IS DISTINCT FROM OLD.monthly_credits
     OR NEW.daily_credits IS DISTINCT FROM OLD.daily_credits
     OR NEW.bonus_credits IS DISTINCT FROM OLD.bonus_credits
     OR NEW.bonus_credits_expiry IS DISTINCT FROM OLD.bonus_credits_expiry
     OR NEW.billing_cycle_start IS DISTINCT FROM OLD.billing_cycle_start
     OR NEW.billing_cycle_end IS DISTINCT FROM OLD.billing_cycle_end
  THEN
    RAISE EXCEPTION 'Not allowed to modify subscription plan or credit allowances from client';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_subscription_fields ON public.user_subscriptions;
CREATE TRIGGER protect_subscription_fields
BEFORE UPDATE ON public.user_subscriptions
FOR EACH ROW EXECUTE FUNCTION public.protect_subscription_sensitive_fields();

-- 2. SIP tables: tighten role from public to authenticated
DROP POLICY IF EXISTS "Users insert own sip_plans" ON public.sip_plans;
DROP POLICY IF EXISTS "Users read own sip_plans" ON public.sip_plans;
DROP POLICY IF EXISTS "Users update own sip_plans" ON public.sip_plans;
DROP POLICY IF EXISTS "Users delete own sip_plans" ON public.sip_plans;

CREATE POLICY "Users insert own sip_plans" ON public.sip_plans
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users read own sip_plans" ON public.sip_plans
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users update own sip_plans" ON public.sip_plans
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users delete own sip_plans" ON public.sip_plans
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users insert own sip_holdings" ON public.sip_holdings;
DROP POLICY IF EXISTS "Users read own sip_holdings" ON public.sip_holdings;
DROP POLICY IF EXISTS "Users update own sip_holdings" ON public.sip_holdings;

CREATE POLICY "Users insert own sip_holdings" ON public.sip_holdings
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users read own sip_holdings" ON public.sip_holdings
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users update own sip_holdings" ON public.sip_holdings
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users insert own sip_transactions" ON public.sip_transactions;
DROP POLICY IF EXISTS "Users read own sip_transactions" ON public.sip_transactions;

CREATE POLICY "Users insert own sip_transactions" ON public.sip_transactions
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users read own sip_transactions" ON public.sip_transactions
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

-- 3. Fix mutable search_path on existing functions
CREATE OR REPLACE FUNCTION public.enqueue_email(queue_name text, payload jsonb)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pgmq
AS $function$
BEGIN
  RETURN pgmq.send(queue_name, payload);
EXCEPTION WHEN undefined_table THEN
  PERFORM pgmq.create(queue_name);
  RETURN pgmq.send(queue_name, payload);
END;
$function$;

CREATE OR REPLACE FUNCTION public.read_email_batch(queue_name text, batch_size integer, vt integer)
 RETURNS TABLE(msg_id bigint, read_ct integer, message jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pgmq
AS $function$
BEGIN
  RETURN QUERY SELECT r.msg_id, r.read_ct, r.message FROM pgmq.read(queue_name, vt, batch_size) r;
EXCEPTION WHEN undefined_table THEN
  PERFORM pgmq.create(queue_name);
  RETURN;
END;
$function$;

CREATE OR REPLACE FUNCTION public.delete_email(queue_name text, message_id bigint)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pgmq
AS $function$
BEGIN
  RETURN pgmq.delete(queue_name, message_id);
EXCEPTION WHEN undefined_table THEN
  RETURN FALSE;
END;
$function$;

CREATE OR REPLACE FUNCTION public.move_to_dlq(source_queue text, dlq_name text, message_id bigint, payload jsonb)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, pgmq
AS $function$
DECLARE new_id BIGINT;
BEGIN
  SELECT pgmq.send(dlq_name, payload) INTO new_id;
  PERFORM pgmq.delete(source_queue, message_id);
  RETURN new_id;
EXCEPTION WHEN undefined_table THEN
  BEGIN
    PERFORM pgmq.create(dlq_name);
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  SELECT pgmq.send(dlq_name, payload) INTO new_id;
  BEGIN
    PERFORM pgmq.delete(source_queue, message_id);
  EXCEPTION WHEN undefined_table THEN
    NULL;
  END;
  RETURN new_id;
END;
$function$;