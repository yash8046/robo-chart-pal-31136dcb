interface ConfidenceGaugeProps {
  value: number; // 0-1
  label?: string;
  size?: number;
}

export default function ConfidenceGauge({ value, label = 'Indicator Agreement', size = 100 }: ConfidenceGaugeProps) {
  const pct = Math.round(value * 100);

  // Trend-based color: green=bullish, yellow=neutral, red=bearish
  const needleColor = pct >= 70 ? '#22c55e' : pct >= 50 ? '#eab308' : '#ef4444';
  const textColor = pct >= 70 ? 'text-gain' : pct >= 50 ? 'text-warning' : 'text-loss';
  const bgColor = pct >= 70 ? 'bg-gain/10' : pct >= 50 ? 'bg-warning/10' : 'bg-loss/10';
  const strengthLabel = pct >= 70 ? 'BULLISH' : pct >= 50 ? 'NEUTRAL' : 'BEARISH';

  const cx = size / 2;
  const cy = size / 2 + 4;
  const r = size / 2 - 12;
  const strokeW = 6;

  const startDeg = -210;
  const sweepDeg = 240;

  const toRad = (d: number) => (d * Math.PI) / 180;
  const ptOnArc = (deg: number) => ({
    x: cx + r * Math.cos(toRad(deg)),
    y: cy + r * Math.sin(toRad(deg)),
  });

  const arcPath = (from: number, to: number) => {
    const s = ptOnArc(from);
    const e = ptOnArc(to);
    const large = Math.abs(to - from) > 180 ? 1 : 0;
    return `M ${s.x} ${s.y} A ${r} ${r} 0 ${large} 1 ${e.x} ${e.y}`;
  };

  // Three colored segments: Red (0-40%), Yellow (40-65%), Green (65-100%)
  const seg1End = startDeg + 0.4 * sweepDeg;   // red zone
  const seg2End = startDeg + 0.65 * sweepDeg;  // yellow zone
  const seg3End = startDeg + sweepDeg;          // green zone

  const needleDeg = startDeg + (pct / 100) * sweepDeg;
  const needleLen = r - 4;
  const needleTip = {
    x: cx + needleLen * Math.cos(toRad(needleDeg)),
    y: cy + needleLen * Math.sin(toRad(needleDeg)),
  };

  const ticks = [0, 25, 50, 75, 100];

  return (
    <div className={`flex flex-col items-center rounded-lg p-2 ${bgColor}`}>
      <span className="text-[9px] text-muted-foreground font-mono uppercase tracking-wider mb-0.5">{label}</span>
      <svg width={size} height={size * 0.62} viewBox={`0 0 ${size} ${size * 0.62}`}>
        {/* Red segment (bearish) */}
        <path d={arcPath(startDeg, seg1End)} fill="none" stroke="#ef4444" strokeWidth={strokeW} strokeLinecap="round" opacity={0.35} />
        {/* Yellow segment (neutral) */}
        <path d={arcPath(seg1End, seg2End)} fill="none" stroke="#eab308" strokeWidth={strokeW} opacity={0.35} />
        {/* Green segment (bullish) */}
        <path d={arcPath(seg2End, seg3End)} fill="none" stroke="#22c55e" strokeWidth={strokeW} strokeLinecap="round" opacity={0.35} />

        {/* Filled arc up to current value with trend color */}
        {pct > 0 && (
          <path d={arcPath(startDeg, needleDeg)} fill="none" stroke={needleColor} strokeWidth={strokeW} strokeLinecap="round" className="transition-all duration-700" />
        )}

        {ticks.map(t => {
          const deg = startDeg + (t / 100) * sweepDeg;
          const inner = { x: cx + (r - 8) * Math.cos(toRad(deg)), y: cy + (r - 8) * Math.sin(toRad(deg)) };
          const outer = { x: cx + (r + 2) * Math.cos(toRad(deg)), y: cy + (r + 2) * Math.sin(toRad(deg)) };
          return (
            <line key={t} x1={inner.x} y1={inner.y} x2={outer.x} y2={outer.y} stroke="hsl(var(--muted-foreground))" strokeWidth={0.8} opacity={0.3} />
          );
        })}

        {/* Needle */}
        <line x1={cx} y1={cy} x2={needleTip.x} y2={needleTip.y} stroke={needleColor} strokeWidth={1.5} strokeLinecap="round" className="transition-all duration-700" />
        <circle cx={cx} cy={cy} r={2.5} fill={needleColor} className="transition-all duration-700" />

        {/* Label */}
        <text x={cx} y={cy - 2} textAnchor="middle" fill={needleColor} style={{ fontSize: size * 0.13, fontFamily: 'monospace', fontWeight: 700 }} className="transition-all duration-700">
          {strengthLabel}
        </text>
      </svg>
    </div>
  );
}
