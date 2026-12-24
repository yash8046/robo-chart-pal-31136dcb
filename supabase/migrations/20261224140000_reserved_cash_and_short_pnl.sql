-- Two repairs in functions that are the same on both backends. Safe to run twice on either.
--   1. A SIP purchase leaves reserved cash alone (waiting orders, short margin, F&O margin).
--      It compared the amount with the whole balance and could spend money held for an order.
--   2. The profit of an open short is counted the right way round in the admin leaderboards,
--      the admin user page and the portfolio milestones: a short gains when the price falls.
--      For the milestones a short adds only its profit or loss, because the shares are not owned.
-- No balance, order or position is changed here.

CREATE OR REPLACE FUNCTION pg_temp.swap(_sig text, _from text, _to text, _times integer) RETURNS void LANGUAGE plpgsql AS $swap$
DECLARE
  _def text := pg_get_functiondef(to_regprocedure(_sig));
BEGIN
  IF _def IS NULL THEN RAISE EXCEPTION '% does not exist. Nothing was changed.', _sig; END IF;
  IF position(_to IN _def) > 0 THEN RETURN; END IF; -- applied before
  IF (length(_def) - length(replace(_def, _from, ''))) / length(_from) <> _times THEN
    RAISE EXCEPTION '% differs from the version this migration changes. Nothing was changed.', _sig;
  END IF;
  EXECUTE replace(_def, _from, _to);
END $swap$;

DO $repairs$
DECLARE
  _sip text;
BEGIN
  FOREACH _sip IN ARRAY ARRAY[
    'public.execute_sip_allocation(uuid,uuid,text,text,text,numeric,numeric,numeric,text,timestamptz,text)',
    'public.execute_sip_allocation(uuid,uuid,text,text,text,numeric,numeric,numeric,text,timestamptz,date,text)'
  ] LOOP
    PERFORM pg_temp.swap(_sip, $a$IF _balance.balance < _amount THEN$a$,
      $b$IF _balance.balance - COALESCE(_balance.locked_balance, 0) < _amount THEN$b$, 1);
    PERFORM pg_temp.swap(_sip, $a$'available_balance', _balance.balance)$a$,
      $b$'available_balance', _balance.balance - COALESCE(_balance.locked_balance, 0))$b$, 1);
  END LOOP;

  PERFORM pg_temp.swap('public.admin_trading_leaderboards()',
    $a$SUM((pp.current_price - pp.entry_price) * pp.quantity)$a$,
    $b$SUM((pp.current_price - pp.entry_price) * pp.quantity * CASE WHEN pp.side = 'short' THEN -1 ELSE 1 END)$b$, 1);
  PERFORM pg_temp.swap('public.admin_user_detail(uuid)',
    $a$sum((current_price - entry_price) * quantity)$a$,
    $b$sum((current_price - entry_price) * quantity * CASE WHEN side = 'short' THEN -1 ELSE 1 END)$b$, 2);
  PERFORM pg_temp.swap('public.milestone_portfolio_candidates(uuid,integer)',
    $a$sum(coalesce(pp.current_price, pp.entry_price, 0) * coalesce(pp.quantity, 0))$a$,
    $b$sum(CASE WHEN pp.side = 'short' THEN coalesce(pp.entry_price - pp.current_price, 0) ELSE coalesce(pp.current_price, pp.entry_price, 0) END * coalesce(pp.quantity, 0))$b$, 1);
END $repairs$;
