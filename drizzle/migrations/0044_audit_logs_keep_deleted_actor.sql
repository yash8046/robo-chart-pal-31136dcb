-- Audit logs are immutable; keep the actor UUID as plain history so deleting an account is not blocked.
ALTER TABLE public.admin_audit_logs DROP CONSTRAINT IF EXISTS admin_audit_logs_actor_id_fkey;