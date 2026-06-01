CREATE TABLE public.strategy_definitions (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  market TEXT NOT NULL DEFAULT 'stocks',
  definition JSONB NOT NULL,
  is_public BOOLEAN NOT NULL DEFAULT false,
  source TEXT NOT NULL DEFAULT 'manual',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, name)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.strategy_definitions TO authenticated;
GRANT ALL ON public.strategy_definitions TO service_role;

ALTER TABLE public.strategy_definitions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Banned users blocked"
  ON public.strategy_definitions
  AS RESTRICTIVE
  FOR ALL
  TO authenticated
  USING (not_banned(auth.uid()) OR is_admin(auth.uid()))
  WITH CHECK (not_banned(auth.uid()) OR is_admin(auth.uid()));

CREATE POLICY "Users read own strategies"
  ON public.strategy_definitions
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Anyone reads public strategies"
  ON public.strategy_definitions
  FOR SELECT
  TO authenticated
  USING (is_public = true);

CREATE POLICY "Users insert own strategies"
  ON public.strategy_definitions
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users update own strategies"
  ON public.strategy_definitions
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users delete own strategies"
  ON public.strategy_definitions
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

CREATE INDEX idx_strategy_definitions_user ON public.strategy_definitions(user_id, updated_at DESC);
CREATE INDEX idx_strategy_definitions_public ON public.strategy_definitions(is_public, updated_at DESC) WHERE is_public = true;

CREATE TRIGGER update_strategy_definitions_updated_at
  BEFORE UPDATE ON public.strategy_definitions
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();