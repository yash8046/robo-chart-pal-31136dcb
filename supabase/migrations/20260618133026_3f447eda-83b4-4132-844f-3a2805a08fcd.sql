UPDATE public.app_releases
SET store_url = REPLACE(store_url, 'id=in.algoinsight.app', 'id=com.algo.insight'),
    updated_at = now()
WHERE store_url LIKE '%id=in.algoinsight.app%';