
-- Trigger: when a limit_orders row transitions to status='filled', ensure a
-- notification row exists in public.notifications for the user. This is a
-- defense-in-depth backstop for the client-side notifyLimitFill() fetch which
-- can be aborted if the user navigates away or backgrounds a WebView.

CREATE OR REPLACE FUNCTION public.log_limit_order_fill_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_dedupe_key TEXT;
  v_exists BOOLEAN;
  v_title TEXT;
  v_body TEXT;
  v_side_label TEXT;
  v_leg_label TEXT;
  v_fill NUMERIC;
  v_category TEXT;
  v_first_name TEXT;
BEGIN
  IF NEW.status <> 'filled' THEN
    RETURN NEW;
  END IF;
  IF OLD.status = 'filled' THEN
    RETURN NEW;
  END IF;

  -- Decide dedupe key + category based on order_category (limit / stop_loss / target)
  IF NEW.order_category IN ('stop_loss', 'target') THEN
    v_dedupe_key := 'bracket_fill:' || NEW.id::text;
    v_category := CASE WHEN NEW.order_category = 'stop_loss' THEN 'stop_loss_hit' ELSE 'take_profit_hit' END;
    v_leg_label := CASE WHEN NEW.order_category = 'stop_loss' THEN 'Stop Loss' ELSE 'Target Profit' END;
  ELSE
    v_dedupe_key := 'limit_fill:' || NEW.id::text;
    v_category := 'limit_filled';
  END IF;

  -- Idempotency: skip if a notification row with this dedupe_key already exists.
  SELECT EXISTS (
    SELECT 1 FROM public.notifications
    WHERE user_id = NEW.user_id
      AND data->>'dedupe_key' = v_dedupe_key
  ) INTO v_exists;
  IF v_exists THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(NULLIF(split_part(COALESCE(full_name, ''), ' ', 1), ''), 'there')
    INTO v_first_name FROM public.profiles WHERE id = NEW.user_id;

  v_side_label := CASE WHEN NEW.side = 'sell' THEN 'Sell' ELSE 'Buy' END;
  v_fill := COALESCE(NEW.avg_fill_price, NEW.executed_price, NEW.limit_price);

  IF NEW.order_category IN ('stop_loss', 'target') THEN
    v_title := 'Hi ' || v_first_name || ', ' || v_leg_label || ' triggered: ' || COALESCE(NEW.stock_name, NEW.symbol);
    v_body := NEW.quantity::text || ' share' || CASE WHEN NEW.quantity = 1 THEN '' ELSE 's' END
              || ' exited @ ₹' || to_char(v_fill, 'FM999,999,990.00');
  ELSE
    v_title := 'Hi ' || v_first_name || ', limit ' || lower(v_side_label) || ' filled: ' || COALESCE(NEW.stock_name, NEW.symbol);
    v_body := NEW.quantity::text || ' ' || v_side_label || ' @ ₹' || to_char(v_fill, 'FM999,999,990.00')
              || ' (target ₹' || to_char(NEW.limit_price, 'FM999,999,990.00') || ')';
  END IF;

  INSERT INTO public.notifications (user_id, category, title, body, data)
  VALUES (
    NEW.user_id,
    v_category,
    v_title,
    v_body,
    jsonb_build_object(
      'type', CASE WHEN NEW.order_category IN ('stop_loss', 'target') THEN
        (CASE WHEN NEW.order_category = 'stop_loss' THEN 'stop_loss_triggered' ELSE 'target_triggered' END)
        ELSE 'limit_order_filled' END,
      'symbol', NEW.symbol,
      'orderId', NEW.id::text,
      'price', v_fill::text,
      'dedupe_key', v_dedupe_key,
      'url', '/#/stocks/' || NEW.symbol
    )
  )
  ON CONFLICT DO NOTHING;

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- Never block the order update because of notification logging.
  RAISE WARNING 'log_limit_order_fill_notification failed: %', SQLERRM;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_log_limit_order_fill_notification ON public.limit_orders;
CREATE TRIGGER trg_log_limit_order_fill_notification
AFTER UPDATE OF status ON public.limit_orders
FOR EACH ROW
WHEN (NEW.status = 'filled' AND OLD.status IS DISTINCT FROM 'filled')
EXECUTE FUNCTION public.log_limit_order_fill_notification();

-- Backfill: insert the missing INFY fill notification for the affected user
INSERT INTO public.notifications (user_id, category, title, body, data)
SELECT
  lo.user_id,
  'limit_filled',
  'Hi Yash, limit buy filled: INFY',
  lo.quantity::text || ' Buy @ ₹' || to_char(COALESCE(lo.avg_fill_price, lo.executed_price, lo.limit_price), 'FM999,999,990.00')
    || ' (target ₹' || to_char(lo.limit_price, 'FM999,999,990.00') || ')',
  jsonb_build_object(
    'type', 'limit_order_filled',
    'symbol', lo.symbol,
    'orderId', lo.id::text,
    'price', COALESCE(lo.avg_fill_price, lo.executed_price, lo.limit_price)::text,
    'dedupe_key', 'limit_fill:' || lo.id::text,
    'url', '/#/stocks/' || lo.symbol
  )
FROM public.limit_orders lo
WHERE lo.id = '31f65d9a-d390-4c50-a7cf-5eb49f997eb3'
  AND NOT EXISTS (
    SELECT 1 FROM public.notifications n
    WHERE n.user_id = lo.user_id
      AND n.data->>'dedupe_key' = 'limit_fill:' || lo.id::text
  );
