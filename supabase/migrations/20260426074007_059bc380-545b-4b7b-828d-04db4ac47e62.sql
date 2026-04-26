ALTER TABLE public.user_credit_balances
ADD COLUMN IF NOT EXISTS id uuid DEFAULT gen_random_uuid();

UPDATE public.user_credit_balances
SET id = gen_random_uuid()
WHERE id IS NULL;

ALTER TABLE public.user_credit_balances
ALTER COLUMN id SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'user_credit_balances_pkey'
      AND conrelid = 'public.user_credit_balances'::regclass
  ) THEN
    ALTER TABLE public.user_credit_balances
    ADD CONSTRAINT user_credit_balances_pkey PRIMARY KEY (id);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS user_credit_balances_user_id_key
ON public.user_credit_balances (user_id);