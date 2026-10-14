import { useEffect, useMemo, useRef, useState, memo } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { LOGO_ASSET_VERSION } from '@/components/StockLogo';

// Module-level in-memory cache — keeps decoded bitmaps alive across navigations.
const cryptoImageMemoryCache = new Map<string, HTMLImageElement>();
function pinCryptoImage(url: string) {
  if (cryptoImageMemoryCache.has(url)) return;
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  cryptoImageMemoryCache.set(url, img);
}

/**
 * Crypto asset logo with Cloud storage first, then CDN fallback.
 * Missing/remote logos are background-seeded to Cloud through seed-logo.
 */

interface Props {
  baseAsset: string;            // e.g. "BTC", "ETH"
  size?: number;                 // px, default 36
  className?: string;
  neutralBackground?: boolean;
}

const BUCKET = 'stock-logos';
const STORAGE_KEY = 'crypto-logo-resolved-v1';
const STORAGE_STAGE_COUNT = 4;
/** Version marker stored alongside the asset→URL entries under STORAGE_KEY. */
const VERSION_FIELD = '__logoVersion';

// Same invalidation contract as StockLogo: the persisted map remembers which
// logo asset version produced it, and is dropped when that version changes.
const resolved: Record<string, string> = (() => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== 'object') return { [VERSION_FIELD]: LOGO_ASSET_VERSION };
    if (parsed[VERSION_FIELD] !== LOGO_ASSET_VERSION) {
      const fresh = { [VERSION_FIELD]: LOGO_ASSET_VERSION };
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh)); } catch {}
      return fresh;
    }
    return parsed;
  } catch { return { [VERSION_FIELD]: LOGO_ASSET_VERSION }; }
})();

const serverSeedRequested = new Set<string>();
let persistTimer: ReturnType<typeof setTimeout> | null = null;

function persist() {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(resolved)); } catch {}
  }, 500);
}

function cleanAsset(asset: string) {
  return asset.replace(/[^A-Z0-9]/gi, '').toUpperCase();
}

function storageUrlsFor(asset: string) {
  return ['png', 'svg', 'jpg', 'webp'].map(
    ext => `${supabase.storage.from(BUCKET).getPublicUrl(`crypto/${asset}.${ext}`).data.publicUrl}?v=${encodeURIComponent(`${LOGO_ASSET_VERSION}-${asset}`)}`
  );
}

const cdnSources = (asset: string) => {
  const lower = asset.toLowerCase();
  return [
    `https://raw.githubusercontent.com/spothq/cryptocurrency-icons/master/128/color/${lower}.png`,
    `https://cdn.jsdelivr.net/gh/atomiclabs/cryptocurrency-icons@1a63530be6e374711a8554f31b17e4cb92c25fa5/128/color/${lower}.png`,
    `https://www.cryptocompare.com/media/37746251/${lower}.png`,
  ];
};

const SOURCES = (asset: string) => [...storageUrlsFor(asset), ...cdnSources(asset)];

async function requestServerSeed(asset: string, sourceUrls: string[]) {
  if (serverSeedRequested.has(asset)) return;
  serverSeedRequested.add(asset);
  try {
    // seed-logo requires a valid signed-in session; skip silently otherwise
    // so signed-out/expired visitors never trigger 401 runtime errors.
    const { data: sess } = await supabase.auth.getSession();
    const token = sess?.session?.access_token;
    const exp = sess?.session?.expires_at ?? 0;
    if (!token || exp * 1000 < Date.now() + 5000) {
      serverSeedRequested.delete(asset);
      return;
    }
    const { data, error } = await supabase.functions.invoke('seed-logo', {
      body: { symbol: asset, assetType: 'crypto', sourceUrls },
    });
    if (error) return;
    if (data?.success) {
      delete resolved[asset];
      persist();
      window.dispatchEvent(new CustomEvent('crypto-logo-seeded', { detail: { asset } }));
    }
  } catch {
    // best-effort
  }
}

const PALETTE = [
  ['#f7931a', '#ffb547'],
  ['#627eea', '#8aa1f5'],
  ['#2775ca', '#4f96e0'],
  ['#14b8a6', '#34d4c2'],
  ['#8b5cf6', '#a78bfa'],
  ['#ec4899', '#f472b6'],
  ['#22c55e', '#4ade80'],
  ['#0ea5e9', '#38bdf8'],
];

function gradientFor(asset: string) {
  let h = 0;
  for (let i = 0; i < asset.length; i++) h = (asset.charCodeAt(i) + ((h << 5) - h)) | 0;
  return PALETTE[Math.abs(h) % PALETTE.length];
}

function CryptoLogoBase({ baseAsset, size = 36, className = '', neutralBackground = false }: Props) {
  const asset = cleanAsset(baseAsset);
  const sources = useMemo(() => SOURCES(asset), [asset]);
  const cached = resolved[asset];
  const cachedIsFallback = cached === '__fallback__';
  const cachedIndex = cached && !cachedIsFallback ? sources.indexOf(cached) : -1;
  const hasResolvedUrl = cachedIndex >= 0;
  const [stage, setStage] = useState(cachedIsFallback ? sources.length : (hasResolvedUrl ? cachedIndex : 0));
  const [loaded, setLoaded] = useState(hasResolvedUrl);
  const [reloadKey, setReloadKey] = useState(0);
  const mounted = useRef(true);

  useEffect(() => () => { mounted.current = false; }, []);

  useEffect(() => {
    if (hasResolvedUrl) pinCryptoImage(sources[cachedIndex]);
  }, [hasResolvedUrl, cachedIndex, sources]);

  useEffect(() => {
    const onSeeded = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.asset === asset) {
        setStage(0);
        setLoaded(false);
        setReloadKey(k => k + 1);
      }
    };
    window.addEventListener('crypto-logo-seeded', onSeeded);
    return () => window.removeEventListener('crypto-logo-seeded', onSeeded);
  }, [asset]);

  useEffect(() => {
    if (cachedIsFallback) requestServerSeed(asset, sources.slice(STORAGE_STAGE_COUNT));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const showImage = stage < sources.length;
  const [from, to] = gradientFor(asset);
  const dim = { width: size, height: size };
  const currentSrc = showImage ? sources[stage] : '';
  const isKnownGood = hasResolvedUrl && currentSrc === cached;
  const imgVisible = loaded || isKnownGood;

  return (
    <div
      className={`relative rounded-full overflow-hidden flex items-center justify-center flex-shrink-0 ring-1 ring-white/10 ${className}`}
      style={{
        ...dim,
        background: neutralBackground ? 'hsl(var(--card) / 0.55)' : `linear-gradient(135deg, ${from} 0%, ${to} 100%)`,
      }}
    >
      {!imgVisible && (
        <span
          className="absolute inset-0 flex items-center justify-center font-bold text-white tracking-tight select-none"
          style={{ fontSize: Math.max(9, Math.round(size * 0.32)) }}
        >
          {asset.slice(0, 4)}
        </span>
      )}

      {showImage && (
        <img
          key={`${sources[stage]}-${reloadKey}`}
          // Storage URLs already carry the ?v= asset version, so the retry
          // counter is appended as an extra param instead of a second "?".
          src={stage < STORAGE_STAGE_COUNT ? `${sources[stage]}${sources[stage].includes('?') ? '&' : '?'}r=${reloadKey}` : sources[stage]}
          alt={asset}
          width={size}
          height={size}
          loading="eager"
          decoding={isKnownGood ? 'sync' : 'async'}
          fetchPriority={isKnownGood ? 'high' : 'auto'}
          draggable={false}
          className={`relative w-full h-full object-contain ${isKnownGood ? '' : 'transition-opacity duration-300'} ${imgVisible ? 'opacity-100' : 'opacity-0'}`}
          onLoad={() => {
            if (!mounted.current) return;
            setLoaded(true);
            resolved[asset] = sources[stage];
            pinCryptoImage(sources[stage]);
            persist();
            if (stage >= STORAGE_STAGE_COUNT) requestServerSeed(asset, sources.slice(STORAGE_STAGE_COUNT));
          }}
          onError={() => {
            if (!mounted.current) return;
            setLoaded(false);
            const next = stage + 1;
            setStage(next);
            if (next >= sources.length) {
              resolved[asset] = '__fallback__';
              persist();
              requestServerSeed(asset, sources.slice(STORAGE_STAGE_COUNT));
            }
          }}
        />
      )}
    </div>
  );
}

export default memo(CryptoLogoBase);
