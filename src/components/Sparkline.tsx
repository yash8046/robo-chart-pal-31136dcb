import { memo } from 'react';

interface SparklineProps {
  data: number[];
  width?: number;
  height?: number;
  positive?: boolean; // override; otherwise inferred from first vs last
  strokeWidth?: number;
  className?: string;
}

/**
 * Tiny inline-SVG sparkline. No external charting deps. Used for explore cards.
 */
function SparklineImpl({ data, width = 80, height = 28, positive, strokeWidth = 1.5, className }: SparklineProps) {
  if (!data || data.length < 2) {
    return <div style={{ width, height }} className={className} aria-hidden />;
  }

  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;

  // Build path
  const stepX = data.length > 1 ? width / (data.length - 1) : width;
  const points = data.map((v, i) => {
    const x = i * stepX;
    // pad 2px top/bottom so stroke isn't clipped
    const y = height - 2 - ((v - min) / range) * (height - 4);
    return [x, y] as const;
  });

  const linePath = points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
  const areaPath = `${linePath} L${width.toFixed(2)},${height} L0,${height} Z`;

  const trendUp = positive ?? data[data.length - 1] >= data[0];
  const stroke = trendUp ? 'hsl(var(--gain))' : 'hsl(var(--loss))';
  const fill = trendUp ? 'hsl(var(--gain) / 0.18)' : 'hsl(var(--loss) / 0.18)';

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={className}
      aria-hidden
    >
      <path d={areaPath} fill={fill} />
      <path d={linePath} fill="none" stroke={stroke} strokeWidth={strokeWidth} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export const Sparkline = memo(SparklineImpl);
export default Sparkline;
