/**
 * Remote asset catalog.
 *
 * Tradable assets (crypto pairs, commodities, stocks) live in the backend so
 * adding a new asset never requires a new Android/iOS release. The bundled
 * lists remain as an offline fallback; remote rows are merged on top at
 * runtime and cached in localStorage for instant availability on next launch.
 */
import { supabase } from '@/integrations/supabase/client';
import { applyRemoteCryptoPairs, cacheRemoteCryptoPairs, type RemoteCryptoPairRow } from '@/stores/cryptoStore';

export const ASSET_CATALOG_UPDATED_EVENT = 'algoinsight:asset-catalog-updated';

let lastRefresh = 0;
const MIN_REFRESH_INTERVAL_MS = 5 * 60 * 1000;

export async function refreshCryptoPairCatalog(force = false): Promise<void> {
  const now = Date.now();
  if (!force && now - lastRefresh < MIN_REFRESH_INTERVAL_MS) return;
  lastRefresh = now;

  try {
    const { data, error } = await supabase
      .from('crypto_pairs')
      .select('symbol, label, base_asset, quote_asset, sort_order, is_active')
      .order('sort_order', { ascending: true })
      .limit(2000);

    if (error || !data) return;

    const rows = data as RemoteCryptoPairRow[];
    cacheRemoteCryptoPairs(rows);
    applyRemoteCryptoPairs(rows);

    try {
      window.dispatchEvent(new CustomEvent(ASSET_CATALOG_UPDATED_EVENT));
    } catch { /* ignore */ }
  } catch { /* offline — cached catalog stays in effect */ }
}

/** Kick off a background catalog refresh; never blocks app startup. */
export function initAssetCatalog() {
  void refreshCryptoPairCatalog(true);

  const onVisible = () => {
    if (document.visibilityState === 'visible') void refreshCryptoPairCatalog();
  };
  document.addEventListener('visibilitychange', onVisible);
}
