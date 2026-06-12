
-- =============================================================
-- Regional pricing system
-- =============================================================

-- 1) pricing_tiers --------------------------------------------------------
CREATE TABLE public.pricing_tiers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  description text,
  rank int NOT NULL,                  -- higher rank = more expensive
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.pricing_tiers TO anon, authenticated;
GRANT ALL ON public.pricing_tiers TO service_role;
ALTER TABLE public.pricing_tiers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "pricing_tiers public read" ON public.pricing_tiers FOR SELECT USING (true);
CREATE POLICY "pricing_tiers admin write" ON public.pricing_tiers FOR ALL TO authenticated
  USING (public.has_role(auth.uid(),'admin')) WITH CHECK (public.has_role(auth.uid(),'admin'));

-- 2) country_pricing_map --------------------------------------------------
CREATE TABLE public.country_pricing_map (
  country_code text PRIMARY KEY,              -- ISO 3166-1 alpha-2 uppercase
  country_name text NOT NULL,
  currency_code text NOT NULL,                -- ISO 4217
  currency_symbol text NOT NULL,
  tier_code text NOT NULL REFERENCES public.pricing_tiers(code) ON UPDATE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.country_pricing_map TO anon, authenticated;
GRANT ALL ON public.country_pricing_map TO service_role;
ALTER TABLE public.country_pricing_map ENABLE ROW LEVEL SECURITY;
CREATE POLICY "country_map public read" ON public.country_pricing_map FOR SELECT USING (true);
CREATE POLICY "country_map admin write" ON public.country_pricing_map FOR ALL TO authenticated
  USING (public.has_role(auth.uid(),'admin')) WITH CHECK (public.has_role(auth.uid(),'admin'));

-- 3) plan_prices ----------------------------------------------------------
-- plan_code internal mapping:
--   basic  -> existing 'starter_plus' (Basic, ₹99)
--   pro    -> existing 'trader'       (Pro, ₹299, most popular)
--   elite  -> existing 'pro'          (Elite, ₹499, best for serious)
CREATE TABLE public.plan_prices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_code text NOT NULL,                    -- 'basic' | 'pro' | 'elite'
  billing_period text NOT NULL,               -- 'monthly' | 'yearly'
  country_code text NOT NULL REFERENCES public.country_pricing_map(country_code) ON UPDATE CASCADE,
  currency_code text NOT NULL,
  amount numeric(12,2) NOT NULL,              -- price in major units (e.g. 299.00)
  play_product_id text,                       -- regional Google Play SKU, optional
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (plan_code, billing_period, country_code)
);
CREATE INDEX plan_prices_country_idx ON public.plan_prices(country_code);
CREATE INDEX plan_prices_plan_idx ON public.plan_prices(plan_code, billing_period);
GRANT SELECT ON public.plan_prices TO anon, authenticated;
GRANT ALL ON public.plan_prices TO service_role;
ALTER TABLE public.plan_prices ENABLE ROW LEVEL SECURITY;
CREATE POLICY "plan_prices public read" ON public.plan_prices FOR SELECT USING (active = true OR public.has_role(auth.uid(),'admin'));
CREATE POLICY "plan_prices admin write" ON public.plan_prices FOR ALL TO authenticated
  USING (public.has_role(auth.uid(),'admin')) WITH CHECK (public.has_role(auth.uid(),'admin'));

-- 4) pricing_country_audit -----------------------------------------------
CREATE TABLE public.pricing_country_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  account_country text,
  billing_country text,
  payment_country text,
  ip_country text,
  resolved_country text,
  resolved_tier text,
  mismatch boolean NOT NULL DEFAULT false,
  source text,                                -- 'pricing_page' | 'checkout' | 'webhook' ...
  notes jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pricing_audit_user_idx ON public.pricing_country_audit(user_id, created_at DESC);
CREATE INDEX pricing_audit_mismatch_idx ON public.pricing_country_audit(mismatch, created_at DESC) WHERE mismatch = true;
GRANT SELECT ON public.pricing_country_audit TO authenticated;
GRANT ALL ON public.pricing_country_audit TO service_role;
ALTER TABLE public.pricing_country_audit ENABLE ROW LEVEL SECURITY;
CREATE POLICY "audit owner read" ON public.pricing_country_audit FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR public.has_role(auth.uid(),'admin'));
CREATE POLICY "audit admin all" ON public.pricing_country_audit FOR ALL TO authenticated
  USING (public.has_role(auth.uid(),'admin')) WITH CHECK (public.has_role(auth.uid(),'admin'));

-- 5) profiles columns ----------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS account_country text,
  ADD COLUMN IF NOT EXISTS account_country_locked_at timestamptz,
  ADD COLUMN IF NOT EXISTS billing_country text,
  ADD COLUMN IF NOT EXISTS last_ip_country text;

-- Prevent users from changing their own account_country once set
CREATE OR REPLACE FUNCTION public.protect_account_country()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF OLD.account_country IS NOT NULL
     AND NEW.account_country IS DISTINCT FROM OLD.account_country
     AND NOT public.has_role(auth.uid(),'admin') THEN
    RAISE EXCEPTION 'account_country is locked and can only be changed by an admin';
  END IF;
  IF NEW.account_country IS NOT NULL AND OLD.account_country IS NULL THEN
    NEW.account_country_locked_at := now();
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_protect_account_country ON public.profiles;
CREATE TRIGGER trg_protect_account_country BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_account_country();

-- 6) updated_at triggers --------------------------------------------------
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'update_updated_at_column') THEN
    CREATE OR REPLACE FUNCTION public.update_updated_at_column() RETURNS TRIGGER AS $f$
    BEGIN NEW.updated_at = now(); RETURN NEW; END; $f$ LANGUAGE plpgsql SET search_path = public;
  END IF;
END $$;
CREATE TRIGGER trg_tiers_upd BEFORE UPDATE ON public.pricing_tiers FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_country_upd BEFORE UPDATE ON public.country_pricing_map FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_prices_upd BEFORE UPDATE ON public.plan_prices FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 7) RPC: resolve_user_price_country -------------------------------------
-- Returns the country code whose tier should be used to price the user,
-- applying "account country + billing override (higher tier wins)".
CREATE OR REPLACE FUNCTION public.resolve_user_price_country(
  _user_id uuid,
  _billing_country text DEFAULT NULL,
  _ip_country text DEFAULT NULL
) RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  acct text;
  acct_rank int;
  bill_rank int;
  ip_rank int;
  chosen text;
BEGIN
  SELECT account_country INTO acct FROM public.profiles WHERE id = _user_id;
  chosen := COALESCE(acct, _billing_country, _ip_country, 'US');

  SELECT t.rank INTO acct_rank
    FROM public.country_pricing_map m JOIN public.pricing_tiers t ON t.code = m.tier_code
    WHERE m.country_code = chosen;

  IF _billing_country IS NOT NULL THEN
    SELECT t.rank INTO bill_rank
      FROM public.country_pricing_map m JOIN public.pricing_tiers t ON t.code = m.tier_code
      WHERE m.country_code = _billing_country;
    IF bill_rank IS NOT NULL AND (acct_rank IS NULL OR bill_rank > acct_rank) THEN
      chosen := _billing_country; acct_rank := bill_rank;
    END IF;
  END IF;

  IF _ip_country IS NOT NULL THEN
    SELECT t.rank INTO ip_rank
      FROM public.country_pricing_map m JOIN public.pricing_tiers t ON t.code = m.tier_code
      WHERE m.country_code = _ip_country;
    -- IP only escalates if no account country at all (guest)
    IF acct IS NULL AND ip_rank IS NOT NULL AND (acct_rank IS NULL OR ip_rank > acct_rank) THEN
      chosen := _ip_country;
    END IF;
  END IF;

  RETURN chosen;
END;
$$;
GRANT EXECUTE ON FUNCTION public.resolve_user_price_country(uuid,text,text) TO authenticated, service_role;

-- =============================================================
-- SEED DATA
-- =============================================================
INSERT INTO public.pricing_tiers (code,name,description,rank) VALUES
  ('india','India','India domestic pricing',1),
  ('south_asia','South Asia','Pakistan, Bangladesh, Sri Lanka',2),
  ('emerging','Emerging Markets','SE Asia, LATAM, Africa, MENA-lower',3),
  ('developed','Developed Markets','US/CA/UK/EU/AU/JP/KR/SG/etc',4),
  ('premium','Premium Markets','Switzerland, Nordics',5)
ON CONFLICT (code) DO NOTHING;

-- Country map
INSERT INTO public.country_pricing_map (country_code,country_name,currency_code,currency_symbol,tier_code) VALUES
  ('IN','India','INR','₹','india'),
  ('PK','Pakistan','PKR','PKR','south_asia'),
  ('BD','Bangladesh','BDT','৳','south_asia'),
  ('LK','Sri Lanka','LKR','LKR','south_asia'),
  ('ID','Indonesia','IDR','Rp','emerging'),
  ('PH','Philippines','PHP','₱','emerging'),
  ('VN','Vietnam','VND','₫','emerging'),
  ('TH','Thailand','THB','฿','emerging'),
  ('MY','Malaysia','MYR','RM','emerging'),
  ('BR','Brazil','BRL','R$','emerging'),
  ('MX','Mexico','MXN','MX$','emerging'),
  ('ZA','South Africa','ZAR','R','emerging'),
  ('TW','Taiwan','TWD','NT$','emerging'),
  ('US','United States','USD','$','developed'),
  ('CA','Canada','CAD','C$','developed'),
  ('GB','United Kingdom','GBP','£','developed'),
  ('AU','Australia','AUD','A$','developed'),
  ('NZ','New Zealand','NZD','NZ$','developed'),
  ('JP','Japan','JPY','¥','developed'),
  ('KR','South Korea','KRW','₩','developed'),
  ('SG','Singapore','SGD','S$','developed'),
  ('IL','Israel','ILS','₪','developed'),
  ('HK','Hong Kong','HKD','HK$','developed'),
  ('AE','United Arab Emirates','AED','AED','developed'),
  ('SA','Saudi Arabia','SAR','SAR','developed'),
  ('DE','Germany','EUR','€','developed'),
  ('FR','France','EUR','€','developed'),
  ('IT','Italy','EUR','€','developed'),
  ('ES','Spain','EUR','€','developed'),
  ('NL','Netherlands','EUR','€','developed'),
  ('IE','Ireland','EUR','€','developed'),
  ('BE','Belgium','EUR','€','developed'),
  ('AT','Austria','EUR','€','developed'),
  ('PT','Portugal','EUR','€','developed'),
  ('FI','Finland','EUR','€','developed'),
  ('GR','Greece','EUR','€','developed'),
  ('LU','Luxembourg','EUR','€','developed'),
  ('CH','Switzerland','CHF','CHF','premium'),
  ('NO','Norway','NOK','NOK','premium'),
  ('SE','Sweden','SEK','SEK','premium'),
  ('DK','Denmark','DKK','DKK','premium')
ON CONFLICT (country_code) DO NOTHING;

-- Prices: basic / pro / elite, monthly + yearly
-- Helper macro pattern: insert one row per country per plan per period.
INSERT INTO public.plan_prices (plan_code,billing_period,country_code,currency_code,amount) VALUES
-- IN
('basic','monthly','IN','INR',99),('pro','monthly','IN','INR',299),('elite','monthly','IN','INR',499),
('basic','yearly','IN','INR',999),('pro','yearly','IN','INR',2999),('elite','yearly','IN','INR',4999),
-- PK
('basic','monthly','PK','PKR',299),('pro','monthly','PK','PKR',999),('elite','monthly','PK','PKR',1499),
('basic','yearly','PK','PKR',2999),('pro','yearly','PK','PKR',9999),('elite','yearly','PK','PKR',14999),
-- BD
('basic','monthly','BD','BDT',149),('pro','monthly','BD','BDT',499),('elite','monthly','BD','BDT',799),
('basic','yearly','BD','BDT',1499),('pro','yearly','BD','BDT',4999),('elite','yearly','BD','BDT',7999),
-- LK
('basic','monthly','LK','LKR',299),('pro','monthly','LK','LKR',999),('elite','monthly','LK','LKR',1499),
('basic','yearly','LK','LKR',2999),('pro','yearly','LK','LKR',9999),('elite','yearly','LK','LKR',14999),
-- ID
('basic','monthly','ID','IDR',49000),('pro','monthly','ID','IDR',149000),('elite','monthly','ID','IDR',249000),
('basic','yearly','ID','IDR',499000),('pro','yearly','ID','IDR',1499000),('elite','yearly','ID','IDR',2499000),
-- PH
('basic','monthly','PH','PHP',149),('pro','monthly','PH','PHP',399),('elite','monthly','PH','PHP',599),
('basic','yearly','PH','PHP',1499),('pro','yearly','PH','PHP',3999),('elite','yearly','PH','PHP',5999),
-- VN
('basic','monthly','VN','VND',79000),('pro','monthly','VN','VND',229000),('elite','monthly','VN','VND',379000),
('basic','yearly','VN','VND',799000),('pro','yearly','VN','VND',2299000),('elite','yearly','VN','VND',3799000),
-- TH
('basic','monthly','TH','THB',99),('pro','monthly','TH','THB',299),('elite','monthly','TH','THB',499),
('basic','yearly','TH','THB',999),('pro','yearly','TH','THB',2999),('elite','yearly','TH','THB',4999),
-- MY
('basic','monthly','MY','MYR',12.90),('pro','monthly','MY','MYR',39.90),('elite','monthly','MY','MYR',59.90),
('basic','yearly','MY','MYR',129.90),('pro','yearly','MY','MYR',399.90),('elite','yearly','MY','MYR',599.90),
-- BR
('basic','monthly','BR','BRL',14.90),('pro','monthly','BR','BRL',39.90),('elite','monthly','BR','BRL',59.90),
('basic','yearly','BR','BRL',149.90),('pro','yearly','BR','BRL',399.90),('elite','yearly','BR','BRL',599.90),
-- MX
('basic','monthly','MX','MXN',59),('pro','monthly','MX','MXN',179),('elite','monthly','MX','MXN',279),
('basic','yearly','MX','MXN',599),('pro','yearly','MX','MXN',1799),('elite','yearly','MX','MXN',2799),
-- ZA
('basic','monthly','ZA','ZAR',59),('pro','monthly','ZA','ZAR',179),('elite','monthly','ZA','ZAR',279),
('basic','yearly','ZA','ZAR',599),('pro','yearly','ZA','ZAR',1799),('elite','yearly','ZA','ZAR',2799),
-- TW
('basic','monthly','TW','TWD',99),('pro','monthly','TW','TWD',299),('elite','monthly','TW','TWD',499),
('basic','yearly','TW','TWD',999),('pro','yearly','TW','TWD',2999),('elite','yearly','TW','TWD',4999),
-- US
('basic','monthly','US','USD',3.99),('pro','monthly','US','USD',9.99),('elite','monthly','US','USD',14.99),
('basic','yearly','US','USD',39.99),('pro','yearly','US','USD',99.99),('elite','yearly','US','USD',149.99),
-- CA
('basic','monthly','CA','CAD',4.99),('pro','monthly','CA','CAD',12.99),('elite','monthly','CA','CAD',18.99),
('basic','yearly','CA','CAD',49.99),('pro','yearly','CA','CAD',129.99),('elite','yearly','CA','CAD',189.99),
-- GB
('basic','monthly','GB','GBP',2.99),('pro','monthly','GB','GBP',7.99),('elite','monthly','GB','GBP',11.99),
('basic','yearly','GB','GBP',29.99),('pro','yearly','GB','GBP',79.99),('elite','yearly','GB','GBP',119.99),
-- AU
('basic','monthly','AU','AUD',5.99),('pro','monthly','AU','AUD',14.99),('elite','monthly','AU','AUD',22.99),
('basic','yearly','AU','AUD',59.99),('pro','yearly','AU','AUD',149.99),('elite','yearly','AU','AUD',229.99),
-- NZ
('basic','monthly','NZ','NZD',6.99),('pro','monthly','NZ','NZD',15.99),('elite','monthly','NZ','NZD',24.99),
('basic','yearly','NZ','NZD',69.99),('pro','yearly','NZ','NZD',159.99),('elite','yearly','NZ','NZD',249.99),
-- JP
('basic','monthly','JP','JPY',480),('pro','monthly','JP','JPY',1280),('elite','monthly','JP','JPY',1980),
('basic','yearly','JP','JPY',4800),('pro','yearly','JP','JPY',12800),('elite','yearly','JP','JPY',19800),
-- KR
('basic','monthly','KR','KRW',4900),('pro','monthly','KR','KRW',12900),('elite','monthly','KR','KRW',19900),
('basic','yearly','KR','KRW',49000),('pro','yearly','KR','KRW',129000),('elite','yearly','KR','KRW',199000),
-- SG
('basic','monthly','SG','SGD',4.99),('pro','monthly','SG','SGD',12.99),('elite','monthly','SG','SGD',19.99),
('basic','yearly','SG','SGD',49.99),('pro','yearly','SG','SGD',129.99),('elite','yearly','SG','SGD',199.99),
-- IL
('basic','monthly','IL','ILS',14.90),('pro','monthly','IL','ILS',34.90),('elite','monthly','IL','ILS',54.90),
('basic','yearly','IL','ILS',149),('pro','yearly','IL','ILS',349),('elite','yearly','IL','ILS',549),
-- HK
('basic','monthly','HK','HKD',29),('pro','monthly','HK','HKD',78),('elite','monthly','HK','HKD',118),
('basic','yearly','HK','HKD',299),('pro','yearly','HK','HKD',780),('elite','yearly','HK','HKD',1180),
-- AE
('basic','monthly','AE','AED',12.99),('pro','monthly','AE','AED',34.99),('elite','monthly','AE','AED',54.99),
('basic','yearly','AE','AED',129.99),('pro','yearly','AE','AED',349.99),('elite','yearly','AE','AED',549.99),
-- SA
('basic','monthly','SA','SAR',14.99),('pro','monthly','SA','SAR',37.99),('elite','monthly','SA','SAR',59.99),
('basic','yearly','SA','SAR',149.99),('pro','yearly','SA','SAR',379.99),('elite','yearly','SA','SAR',599.99),
-- CH
('basic','monthly','CH','CHF',4.99),('pro','monthly','CH','CHF',9.99),('elite','monthly','CH','CHF',16.99),
('basic','yearly','CH','CHF',49.99),('pro','yearly','CH','CHF',99.99),('elite','yearly','CH','CHF',169.99),
-- NO
('basic','monthly','NO','NOK',39),('pro','monthly','NO','NOK',109),('elite','monthly','NO','NOK',169),
('basic','yearly','NO','NOK',399),('pro','yearly','NO','NOK',1099),('elite','yearly','NO','NOK',1699),
-- SE
('basic','monthly','SE','SEK',39),('pro','monthly','SE','SEK',99),('elite','monthly','SE','SEK',149),
('basic','yearly','SE','SEK',399),('pro','yearly','SE','SEK',999),('elite','yearly','SE','SEK',1499),
-- DK
('basic','monthly','DK','DKK',29),('pro','monthly','DK','DKK',69),('elite','monthly','DK','DKK',109),
('basic','yearly','DK','DKK',299),('pro','yearly','DK','DKK',699),('elite','yearly','DK','DKK',1099)
ON CONFLICT (plan_code,billing_period,country_code) DO NOTHING;

-- Seed Eurozone prices using DE as the reference (all EUR countries share the same price)
INSERT INTO public.plan_prices (plan_code,billing_period,country_code,currency_code,amount)
SELECT p.plan_code, p.billing_period, c.country_code, 'EUR',
  CASE
    WHEN p.plan_code='basic' AND p.billing_period='monthly' THEN 3.99
    WHEN p.plan_code='pro'   AND p.billing_period='monthly' THEN 8.99
    WHEN p.plan_code='elite' AND p.billing_period='monthly' THEN 14.99
    WHEN p.plan_code='basic' AND p.billing_period='yearly'  THEN 39.99
    WHEN p.plan_code='pro'   AND p.billing_period='yearly'  THEN 89.99
    WHEN p.plan_code='elite' AND p.billing_period='yearly'  THEN 149.99
  END
FROM (VALUES
  ('basic','monthly'),('pro','monthly'),('elite','monthly'),
  ('basic','yearly'),('pro','yearly'),('elite','yearly')
) p(plan_code,billing_period)
CROSS JOIN (VALUES ('DE'),('FR'),('IT'),('ES'),('NL'),('IE'),('BE'),('AT'),('PT'),('FI'),('GR'),('LU')) c(country_code)
ON CONFLICT (plan_code,billing_period,country_code) DO NOTHING;
