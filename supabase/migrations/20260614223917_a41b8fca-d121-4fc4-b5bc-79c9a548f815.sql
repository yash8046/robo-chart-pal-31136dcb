-- M3 FIX: Crypto reuses the market='stock' INR cash pool. Any market='crypto'
-- row in portfolio_balance is stale and never read. Delete + guard.

DELETE FROM public.portfolio_balance WHERE market = 'crypto';

CREATE OR REPLACE FUNCTION public.portfolio_balance_reject_crypto()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.market = 'crypto' THEN
    RAISE EXCEPTION 'portfolio_balance does not store a separate crypto cash pool — use market=stock';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_portfolio_balance_reject_crypto ON public.portfolio_balance;
CREATE TRIGGER trg_portfolio_balance_reject_crypto
  BEFORE INSERT OR UPDATE OF market ON public.portfolio_balance
  FOR EACH ROW EXECUTE FUNCTION public.portfolio_balance_reject_crypto();