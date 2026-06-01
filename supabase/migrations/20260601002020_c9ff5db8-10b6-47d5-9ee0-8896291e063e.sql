ALTER TABLE public.strategy_definitions
  ADD COLUMN IF NOT EXISTS preset_id text,
  ADD COLUMN IF NOT EXISTS preset_version integer;

CREATE INDEX IF NOT EXISTS idx_strategy_definitions_preset
  ON public.strategy_definitions (preset_id, preset_version)
  WHERE preset_id IS NOT NULL;