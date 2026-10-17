interface BrandLogoProps {
  className?: string;
  alt?: string;
  priority?: boolean;
}

export default function BrandLogo({
  className = 'h-8 w-8',
  alt = 'Algo Insight logo',
  priority = false,
}: BrandLogoProps) {
  return (
    <img
      src="/app-icon.png"
      alt={alt}
      className={`shrink-0 object-contain ${className}`}
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      fetchPriority={priority ? 'high' : 'auto'}
    />
  );
}