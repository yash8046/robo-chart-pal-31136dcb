import { useState } from 'react';

/**
 * Crypto asset logo with multi-CDN fallback chain → text initials.
 *
 * Chain:
 *   1. CryptoCompare CDN (covers 99% of listed assets, fast)
 *   2. CoinIcons GitHub mirror
 *   3. Gradient + ticker initials fallback
 */

interface Props {
  baseAsset: string;            // e.g. "BTC", "ETH"
  size?: number;                 // px, default 36
  className?: string;
}

const SOURCES = (asset: string) => {
  const lower = asset.toLowerCase();
  return [
    `https://www.cryptocompare.com/media/37746251/${lower}.png`,
    `https://raw.githubusercontent.com/spothq/cryptocurrency-icons/master/128/color/${lower}.png`,
    `https://cdn.jsdelivr.net/gh/atomiclabs/cryptocurrency-icons@1a63530be6e374711a8554f31b17e4cb92c25fa5/128/color/${lower}.png`,
  ];
};

const PALETTE = [
  ['#f7931a', '#ffb547'], // bitcoin orange
  ['#627eea', '#8aa1f5'], // ethereum blue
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

export default function CryptoLogo({ baseAsset, size = 36, className = '' }: Props) {
  const sources = SOURCES(baseAsset);
  const [stage, setStage] = useState(0);
  const [loaded, setLoaded] = useState(false);

  const showImage = stage < sources.length;
  const [from, to] = gradientFor(baseAsset);
  const dim = { width: size, height: size };

  return (
    <div
      className={`relative rounded-full overflow-hidden flex items-center justify-center flex-shrink-0 ring-1 ring-white/10 ${className}`}
      style={{
        ...dim,
        background: `linear-gradient(135deg, ${from} 0%, ${to} 100%)`,
      }}
    >
      {/* Always-rendered initials fallback (visible while loading + on error) */}
      <span
        className="absolute inset-0 flex items-center justify-center font-bold text-white tracking-tight select-none"
        style={{ fontSize: Math.max(9, Math.round(size * 0.32)) }}
      >
        {baseAsset.slice(0, 4)}
      </span>

      {showImage && (
        <img
          key={sources[stage]}
          src={sources[stage]}
          alt={baseAsset}
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          draggable={false}
          className={`relative w-full h-full object-contain transition-opacity duration-300 ${loaded ? 'opacity-100' : 'opacity-0'}`}
          onLoad={() => setLoaded(true)}
          onError={() => {
            setLoaded(false);
            setStage((s) => s + 1);
          }}
        />
      )}
    </div>
  );
}
