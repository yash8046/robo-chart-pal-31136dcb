
-- Add Nepal
INSERT INTO public.country_pricing_map (country_code, country_name, currency_code, currency_symbol, tier_code)
VALUES ('NP', 'Nepal', 'NPR', 'NPR', 'south_asia')
ON CONFLICT (country_code) DO NOTHING;

-- Insert credit pack prices for every country
WITH pack_prices(country_code, c25, c60, c150) AS (
  VALUES
    ('US',     1.99,    3.99,    7.99),
    ('CA',     2.49,    4.99,    9.99),
    ('GB',     1.49,    2.99,    5.99),
    ('AU',     2.99,    5.99,   11.99),
    ('NZ',     2.99,    6.99,   12.99),
    ('CH',     1.99,    3.99,    7.99),
    ('NO',    19.00,   39.00,   79.00),
    ('SE',    19.00,   39.00,   79.00),
    ('DK',    14.00,   29.00,   59.00),
    ('JP',   180.00,  390.00,  790.00),
    ('KR',  1900.00, 3900.00, 7900.00),
    ('SG',     2.99,    4.99,    9.99),
    ('AE',     6.99,   14.99,   29.99),
    ('SA',     7.99,   15.99,   29.99),
    ('IL',     6.90,   14.90,   29.90),
    ('HK',    14.00,   29.00,   59.00),
    ('TW',    59.00,  119.00,  239.00),
    ('MY',     6.90,   14.90,   29.90),
    ('TH',    49.00,   99.00,  199.00),
    ('ID', 24000.00,49000.00,99000.00),
    ('PH',    59.00,  119.00,  239.00),
    ('VN', 39000.00,79000.00,159000.00),
    ('ZA',    29.00,   59.00,  119.00),
    ('BR',     5.90,   14.90,   29.90),
    ('MX',    29.00,   59.00,  119.00),
    ('IN',    49.00,   99.00,  199.00),
    ('PK',   149.00,  299.00,  599.00),
    ('BD',    79.00,  149.00,  299.00),
    ('NP',    79.00,  149.00,  299.00),
    ('LK',   149.00,  299.00,  599.00),
    -- Eurozone (€1.99 / 3.99 / 7.99)
    ('AT',     1.99,    3.99,    7.99),
    ('BE',     1.99,    3.99,    7.99),
    ('DE',     1.99,    3.99,    7.99),
    ('ES',     1.99,    3.99,    7.99),
    ('FI',     1.99,    3.99,    7.99),
    ('FR',     1.99,    3.99,    7.99),
    ('GR',     1.99,    3.99,    7.99),
    ('IE',     1.99,    3.99,    7.99),
    ('IT',     1.99,    3.99,    7.99),
    ('LU',     1.99,    3.99,    7.99),
    ('NL',     1.99,    3.99,    7.99),
    ('PT',     1.99,    3.99,    7.99)
),
expanded AS (
  SELECT pp.country_code, cm.currency_code,
         v.plan_code, v.amount, v.play_product_id
  FROM pack_prices pp
  JOIN public.country_pricing_map cm ON cm.country_code = pp.country_code
  CROSS JOIN LATERAL (VALUES
    ('credits_25',  pp.c25,  'credits_25'),
    ('credits_60',  pp.c60,  'credits_60'),
    ('credits_150', pp.c150, 'credits_150')
  ) AS v(plan_code, amount, play_product_id)
)
INSERT INTO public.plan_prices
  (plan_code, billing_period, country_code, currency_code, amount, play_product_id, active)
SELECT plan_code, 'one_time', country_code, currency_code, amount, play_product_id, true
FROM expanded
ON CONFLICT (plan_code, billing_period, country_code)
DO UPDATE SET
  amount = EXCLUDED.amount,
  currency_code = EXCLUDED.currency_code,
  play_product_id = EXCLUDED.play_product_id,
  active = true,
  updated_at = now();
