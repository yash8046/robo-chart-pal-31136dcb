CREATE TABLE public.tool_closed_trades (
 user_id uuid NOT NULL, journal_key text NOT NULL, market text NOT NULL CHECK(market IN ('stocks','crypto','fno')), source_trade_id uuid NOT NULL, symbol text NOT NULL,
 entry_price numeric, exit_price numeric, quantity numeric, realized_pnl numeric NOT NULL, currency text NOT NULL DEFAULT 'INR', opened_at timestamptz, closed_at timestamptz NOT NULL, initial_risk numeric, details jsonb NOT NULL DEFAULT '{}',
 PRIMARY KEY(user_id,journal_key));
GRANT SELECT ON public.tool_closed_trades TO authenticated;
GRANT ALL ON public.tool_closed_trades TO service_role;
ALTER TABLE public.tool_closed_trades ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_closed_trades ON public.tool_closed_trades FOR SELECT TO authenticated USING(user_id=auth.uid());
CREATE INDEX tool_closed_trades_feed ON public.tool_closed_trades(user_id,closed_at DESC);
CREATE TABLE public.trade_journals (
 user_id uuid NOT NULL, journal_key text NOT NULL, journal_key_type text NOT NULL CHECK(journal_key_type IN ('trade','day')), parent_trade_id uuid,
 note text NOT NULL DEFAULT '' CHECK(char_length(note)<=200), reflection text NOT NULL DEFAULT '' CHECK(char_length(reflection)<=1000), tags text[] NOT NULL DEFAULT '{}', setup_label text NOT NULL DEFAULT '' CHECK(char_length(setup_label)<=80),
 pattern_id text, pattern_data_id text, screenshot_path text, ai_review jsonb, reviewed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,journal_key));
GRANT SELECT,INSERT,UPDATE,DELETE ON public.trade_journals TO authenticated;
GRANT ALL ON public.trade_journals TO service_role;
ALTER TABLE public.trade_journals ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_journals ON public.trade_journals FOR ALL TO authenticated USING(user_id=auth.uid()) WITH CHECK(user_id=auth.uid());
CREATE INDEX trade_journals_parent ON public.trade_journals(user_id,parent_trade_id);
CREATE TABLE public.journal_tags(user_id uuid NOT NULL, name text NOT NULL CHECK(char_length(name) BETWEEN 1 AND 30), PRIMARY KEY(user_id,name));
GRANT SELECT,INSERT,DELETE ON public.journal_tags TO authenticated;
GRANT ALL ON public.journal_tags TO service_role;
ALTER TABLE public.journal_tags ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_tags ON public.journal_tags FOR ALL TO authenticated USING(user_id=auth.uid()) WITH CHECK(user_id=auth.uid());
CREATE FUNCTION public.validate_journal_tag() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text,0));
 IF NOT EXISTS(SELECT 1 FROM public.journal_tags WHERE user_id=NEW.user_id AND name=NEW.name) AND (SELECT count(*) FROM public.journal_tags WHERE user_id=NEW.user_id)>=20 THEN RAISE EXCEPTION 'Maximum 20 tags per user'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER journal_tag_cap BEFORE INSERT ON public.journal_tags FOR EACH ROW EXECUTE FUNCTION public.validate_journal_tag();
CREATE FUNCTION public.validate_trade_journal() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF NEW.journal_key_type='day' THEN
  IF NEW.journal_key !~ '^day:[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE EXCEPTION 'Invalid day journal'; END IF;
  PERFORM substring(NEW.journal_key from 5)::date;
 ELSE
  IF NOT EXISTS(SELECT 1 FROM public.tool_closed_trades WHERE user_id=NEW.user_id AND journal_key=NEW.journal_key) THEN RAISE EXCEPTION 'Closed trade not found'; END IF;
  SELECT source_trade_id INTO NEW.parent_trade_id FROM public.tool_closed_trades WHERE user_id=NEW.user_id AND journal_key=NEW.journal_key;
 END IF;
 IF cardinality(NEW.tags)>20 OR EXISTS(SELECT 1 FROM unnest(NEW.tags) t WHERE NOT EXISTS(SELECT 1 FROM public.journal_tags WHERE user_id=NEW.user_id AND name=t)) THEN RAISE EXCEPTION 'Choose your saved tags'; END IF;
 IF NEW.screenshot_path IS NOT NULL AND NEW.screenshot_path NOT LIKE NEW.user_id::text||'/%' THEN RAISE EXCEPTION 'Invalid screenshot owner'; END IF;
 IF auth.role()<>'service_role' THEN NEW.ai_review:=CASE WHEN TG_OP='UPDATE' THEN OLD.ai_review ELSE NULL END; END IF;
 NEW.updated_at:=now(); RETURN NEW;
END $$;
CREATE TRIGGER validate_trade_journal BEFORE INSERT OR UPDATE ON public.trade_journals FOR EACH ROW EXECUTE FUNCTION public.validate_trade_journal();
CREATE FUNCTION public.capture_paper_journal_trade() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF NEW.side='sell' AND NEW.market IN ('stock','crypto') THEN
 INSERT INTO public.tool_closed_trades(user_id,journal_key,market,source_trade_id,symbol,exit_price,quantity,realized_pnl,currency,closed_at,details)
 VALUES(NEW.user_id,NEW.market||':'||NEW.id,CASE WHEN NEW.market='stock' THEN 'stocks' ELSE 'crypto' END,NEW.id,NEW.symbol,NEW.price,NEW.quantity,COALESCE(NEW.realized_pnl,NEW.pnl,0),NEW.currency,NEW.created_at,jsonb_build_object('charges',NEW.charges,'entry_metadata','not_recorded')) ON CONFLICT DO NOTHING;
 END IF; RETURN NEW;
END $$;
CREATE TRIGGER capture_paper_journal_trade AFTER INSERT ON public.paper_trades FOR EACH ROW EXECUTE FUNCTION public.capture_paper_journal_trade();
CREATE FUNCTION public.capture_fno_journal_trade() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 INSERT INTO public.tool_closed_trades(user_id,journal_key,market,source_trade_id,symbol,realized_pnl,currency,opened_at,closed_at,details)
 VALUES(NEW.user_id,'fno:'||NEW.id,'fno',NEW.id,NEW.instrument,NEW.realized,'INR',NEW.opened_at,NEW.closed_at,jsonb_build_object('legs',NEW.legs,'exit_prices',NEW.exit_prices,'charges',NEW.charges,'expiry',NEW.expiry,'strategy',NEW.strategy_name)) ON CONFLICT DO NOTHING;
 RETURN NEW;
END $$;
CREATE TRIGGER capture_fno_journal_trade AFTER INSERT ON public.paper_fno_trades FOR EACH ROW EXECUTE FUNCTION public.capture_fno_journal_trade();
INSERT INTO public.tool_closed_trades(user_id,journal_key,market,source_trade_id,symbol,exit_price,quantity,realized_pnl,currency,closed_at,details)
SELECT user_id,market||':'||id,CASE WHEN market='stock' THEN 'stocks' ELSE 'crypto' END,id,symbol,price,quantity,COALESCE(realized_pnl,pnl,0),currency,created_at,jsonb_build_object('charges',charges,'entry_metadata','not_recorded') FROM public.paper_trades WHERE side='sell' AND market IN ('stock','crypto') ON CONFLICT DO NOTHING;
INSERT INTO public.tool_closed_trades(user_id,journal_key,market,source_trade_id,symbol,realized_pnl,currency,opened_at,closed_at,details)
SELECT user_id,'fno:'||id,'fno',id,instrument,realized,'INR',opened_at,closed_at,jsonb_build_object('legs',legs,'exit_prices',exit_prices,'charges',charges,'expiry',expiry,'strategy',strategy_name) FROM public.paper_fno_trades ON CONFLICT DO NOTHING;
REVOKE ALL ON FUNCTION public.validate_journal_tag(), public.validate_trade_journal(),public.capture_paper_journal_trade(),public.capture_fno_journal_trade() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.validate_journal_tag(),public.validate_trade_journal(),public.capture_paper_journal_trade(),public.capture_fno_journal_trade() TO service_role;