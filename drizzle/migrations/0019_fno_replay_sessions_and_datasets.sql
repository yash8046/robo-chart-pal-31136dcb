CREATE TABLE public.replay_datasets (id text PRIMARY KEY, version integer NOT NULL DEFAULT 1, trading_date date NOT NULL, source text NOT NULL, permission_evidence text NOT NULL, validated_at timestamptz NOT NULL, available_after timestamptz NOT NULL, min_plan text NOT NULL DEFAULT 'free' CHECK (min_plan IN ('free','pro')), payload jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
GRANT ALL ON public.replay_datasets TO service_role;
ALTER TABLE public.replay_datasets ENABLE ROW LEVEL SECURITY;
CREATE INDEX replay_datasets_date_idx ON public.replay_datasets(trading_date);
CREATE TABLE public.replay_sessions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE, dataset_id text NOT NULL, contract_id text NOT NULL, cursor integer NOT NULL DEFAULT 0 CHECK(cursor >= 0), speed numeric NOT NULL DEFAULT 1 CHECK(speed IN (0.5,1,2,4,8,12)), timeframe integer NOT NULL DEFAULT 60, initial_cash numeric NOT NULL CHECK(initial_cash > 0), state jsonb NOT NULL, version integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.replay_sessions TO authenticated;
GRANT ALL ON public.replay_sessions TO service_role;
ALTER TABLE public.replay_sessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY replay_sessions_owner_read ON public.replay_sessions FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE INDEX replay_sessions_owner_recent_idx ON public.replay_sessions(user_id, updated_at DESC);
CREATE OR REPLACE FUNCTION public.replay_commit_checkpoint(_session_id uuid, _user_id uuid, _expected_version integer, _cursor integer, _speed numeric, _timeframe integer, _contract_id text, _state jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE result public.replay_sessions;
BEGIN
 UPDATE public.replay_sessions SET cursor=_cursor, speed=_speed, timeframe=_timeframe, contract_id=_contract_id, state=_state, version=version+1, updated_at=now() WHERE id=_session_id AND user_id=_user_id AND version=_expected_version RETURNING * INTO result;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','session_conflict'); END IF;
 RETURN to_jsonb(result);
END;
$$;
REVOKE ALL ON FUNCTION public.replay_commit_checkpoint(uuid,uuid,integer,integer,numeric,integer,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.replay_commit_checkpoint(uuid,uuid,integer,integer,numeric,integer,text,jsonb) TO service_role;