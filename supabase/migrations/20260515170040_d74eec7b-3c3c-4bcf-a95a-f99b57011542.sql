
CREATE OR REPLACE FUNCTION public.admin_assign_role(_user_id uuid, _role public.app_role)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inserted boolean := false;
BEGIN
  IF NOT public.has_role(auth.uid(), 'super_admin'::public.app_role) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  IF _user_id IS NULL THEN
    RAISE EXCEPTION 'user_id required';
  END IF;

  INSERT INTO public.user_roles (user_id, role)
  VALUES (_user_id, _role)
  ON CONFLICT (user_id, role) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  INSERT INTO public.admin_audit_logs (actor_id, action, target_type, target_id, metadata)
  VALUES (auth.uid(), 'role.assign', 'user', _user_id::text, jsonb_build_object('role', _role, 'inserted', v_inserted));

  RETURN jsonb_build_object('ok', true, 'inserted', v_inserted, 'role', _role);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_revoke_role(_user_id uuid, _role public.app_role)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted integer := 0;
BEGIN
  IF NOT public.has_role(auth.uid(), 'super_admin'::public.app_role) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  IF _user_id IS NULL THEN
    RAISE EXCEPTION 'user_id required';
  END IF;

  -- Prevent removing the last super_admin to avoid lockout
  IF _role = 'super_admin'::public.app_role THEN
    IF (SELECT COUNT(*) FROM public.user_roles WHERE role = 'super_admin'::public.app_role) <= 1
       AND EXISTS (SELECT 1 FROM public.user_roles WHERE role = 'super_admin'::public.app_role AND user_id = _user_id) THEN
      RAISE EXCEPTION 'cannot remove the last super_admin';
    END IF;
  END IF;

  DELETE FROM public.user_roles WHERE user_id = _user_id AND role = _role;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  INSERT INTO public.admin_audit_logs (actor_id, action, target_type, target_id, metadata)
  VALUES (auth.uid(), 'role.revoke', 'user', _user_id::text, jsonb_build_object('role', _role, 'deleted', v_deleted));

  RETURN jsonb_build_object('ok', true, 'deleted', v_deleted, 'role', _role);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_list_user_roles(_user_id uuid)
RETURNS SETOF public.app_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.user_roles
  WHERE user_id = _user_id
    AND public.is_admin(auth.uid())
  ORDER BY role;
$$;

REVOKE ALL ON FUNCTION public.admin_assign_role(uuid, public.app_role) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_revoke_role(uuid, public.app_role) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_list_user_roles(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_assign_role(uuid, public.app_role) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_revoke_role(uuid, public.app_role) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_user_roles(uuid) TO authenticated;
