ALTER TABLE public.fno_orders ADD COLUMN filled_qty integer NOT NULL DEFAULT 0;
ALTER TABLE public.fno_orders ADD COLUMN remaining_qty integer;
ALTER TABLE public.fno_orders ADD COLUMN avg_fill_price numeric;

CREATE TABLE public.executions (
  execution_id uuid PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES public.fno_orders(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  qty integer NOT NULL CHECK (qty > 0),
  price numeric NOT NULL CHECK (price > 0),
  snapshot_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX exec_order_idx ON public.executions (order_id, created_at);
CREATE INDEX exec_user_idx ON public.executions (user_id, created_at DESC);
GRANT SELECT ON public.executions TO authenticated;
GRANT ALL ON public.executions TO service_role;
ALTER TABLE public.executions ENABLE ROW LEVEL SECURITY;
CREATE POLICY exec_owner_select ON public.executions FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE TABLE public.processed_executions (execution_id uuid PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now());
GRANT ALL ON public.processed_executions TO service_role;
ALTER TABLE public.processed_executions ENABLE ROW LEVEL SECURITY;

ALTER PUBLICATION supabase_realtime ADD TABLE public.fno_orders;
ALTER PUBLICATION supabase_realtime ADD TABLE public.executions;