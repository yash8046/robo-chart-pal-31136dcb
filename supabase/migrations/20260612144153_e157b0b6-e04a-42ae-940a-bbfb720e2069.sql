
UPDATE public.plan_prices SET play_product_id = CASE
  WHEN plan_code = 'basic' AND billing_period = 'monthly' THEN 'algo_99'
  WHEN plan_code = 'pro'   AND billing_period = 'monthly' THEN 'algo_299'
  WHEN plan_code = 'elite' AND billing_period = 'monthly' THEN 'algo_499'
  WHEN plan_code = 'basic' AND billing_period = 'yearly'  THEN 'algo_99_yearly'
  WHEN plan_code = 'pro'   AND billing_period = 'yearly'  THEN 'algo_299_yearly'
  WHEN plan_code = 'elite' AND billing_period = 'yearly'  THEN 'algo_499_yearly'
  ELSE play_product_id
END;
