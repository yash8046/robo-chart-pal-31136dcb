import { SVGProps } from 'react';

/** Classic dartboard: concentric rings + bullseye + a dart sticking in. */
export default function DartboardIcon({
  className,
  size = 16,
  ...props
}: SVGProps<SVGSVGElement> & { size?: number }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      {...props}
    >
      <circle cx="11" cy="13" r="9" />
      <circle cx="11" cy="13" r="6" />
      <circle cx="11" cy="13" r="3" />
      <circle cx="11" cy="13" r="1" fill="currentColor" stroke="none" />
      {/* dart shaft + tip */}
      <line x1="13" y1="11" x2="21" y2="3" />
      <polyline points="17,3 21,3 21,7" />
    </svg>
  );
}
