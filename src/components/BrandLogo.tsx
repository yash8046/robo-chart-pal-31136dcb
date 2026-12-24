interface BrandLogoProps {
  className?: string;
  alt?: string;
  priority?: boolean;
}

export default function BrandLogo({
  className = 'h-8 w-8',
  alt = 'AlgoInsight logo',
  priority = false,
}: BrandLogoProps) {
  return (
    <img
      src="/app-icon.png"
      alt={alt}
      className={`shrink-0 object-contain ${className}`}
      loading={priority ? 'eager' : 'lazy'}
      // Priority renders (splash) decode SYNCHRONOUSLY so the <img>'s first
      // paint IS the bitmap. With async decoding the browser lays out the
      // element one frame before the pixels arrive, so the splash showed
      // an empty rounded frame for a beat before the logo popped in.
      decoding={priority ? 'sync' : 'async'}
      // React 18 only forwards the lowercase attribute to the DOM.
      {...{ fetchpriority: priority ? 'high' : 'auto' }}
    />
  );
}