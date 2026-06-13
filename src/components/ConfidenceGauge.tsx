import { useEffect, useRef, useState } from 'react';

interface ConfidenceGaugeProps {
  value: number; // 0-1
  label?: string;
  size?: number;
  /** Direction of the AI's read on the market. When supplied, the needle
   *  swings to the matching half (bearish=left, bullish=right) with the
   *  confidence magnitude, and the strength label is forced to match. */
  bias?: 'bullish' | 'bearish' | 'neutral';
  /** Optional raw model confidence (0-1 or 0-100) shown numerically inside
   *  the gauge, colored to match the resolved bias. */
  modelConfidence?: number;
}

export default function ConfidenceGauge({ value, label = 'Indicator Agreement', size = 100, bias, modelConfidence }: ConfidenceGaugeProps) {
  const conf = Math.max(0, Math.min(1, value));
  // When bias is supplied, the gauge becomes directional: needle swings
  // to the bearish half (left/red) or bullish half (right/green) by the
  // confidence magnitude. Without bias, falls back to legacy full sweep.
  const target = Math.round(
    bias === 'bearish'
      ? (1 - conf) * 50
      : bias === 'bullish'
        ? 50 + conf * 50
        : bias === 'neutral'
          ? 50
          : conf * 100,
  );
  const [pct, setPct] = useState(target);
  const fromRef = useRef(target);
  const rafRef = useRef(0);

  useEffect(() => {
    const from = fromRef.current;
    const to = target;
    if (from === to) return;
    const start = performance.now();
    const duration = 700;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = from + (to - from) * eased;
      setPct(next);
      if (t < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        fromRef.current = to;
      }
    };
    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [target]);

  const displayPct = Math.round(pct);
  const resolvedBias: 'bullish' | 'bearish' | 'neutral' =
    bias ?? (displayPct >= 70 ? 'bullish' : displayPct >= 50 ? 'neutral' : 'bearish');
  const needleColor = resolvedBias === 'bullish' ? '#22c55e' : resolvedBias === 'neutral' ? '#eab308' : '#ef4444';
  const bgColor = resolvedBias === 'bullish' ? 'bg-gain/10' : resolvedBias === 'neutral' ? 'bg-warning/10' : 'bg-loss/10';
  const strengthLabel = resolvedBias === 'bullish' ? 'BULLISH' : resolvedBias === 'neutral' ? 'NEUTRAL' : 'BEARISH';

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

  const seg1End = startDeg + 0.4 * sweepDeg;
  const seg2End = startDeg + 0.65 * sweepDeg;
  const seg3End = startDeg + sweepDeg;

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
        <path d={arcPath(startDeg, seg1End)} fill="none" stroke="#ef4444" strokeWidth={strokeW} strokeLinecap="round" opacity={0.35} />
        <path d={arcPath(seg1End, seg2End)} fill="none" stroke="#eab308" strokeWidth={strokeW} opacity={0.35} />
        <path d={arcPath(seg2End, seg3End)} fill="none" stroke="#22c55e" strokeWidth={strokeW} strokeLinecap="round" opacity={0.35} />

        {pct > 0 && (
          <path d={arcPath(startDeg, needleDeg)} fill="none" stroke={needleColor} strokeWidth={strokeW} strokeLinecap="round" />
        )}

        {ticks.map(t => {
          const deg = startDeg + (t / 100) * sweepDeg;
          const inner = { x: cx + (r - 8) * Math.cos(toRad(deg)), y: cy + (r - 8) * Math.sin(toRad(deg)) };
          const outer = { x: cx + (r + 2) * Math.cos(toRad(deg)), y: cy + (r + 2) * Math.sin(toRad(deg)) };
          return (
            <line key={t} x1={inner.x} y1={inner.y} x2={outer.x} y2={outer.y} stroke="hsl(var(--muted-foreground))" strokeWidth={0.8} opacity={0.3} />
          );
        })}

        <line x1={cx} y1={cy} x2={needleTip.x} y2={needleTip.y} stroke={needleColor} strokeWidth={1.5} strokeLinecap="round" />
        <circle cx={cx} cy={cy} r={2.5} fill={needleColor} />

        <text x={cx} y={cy - 6} textAnchor="middle" fill={needleColor} style={{ fontSize: size * 0.11, fontFamily: 'monospace', fontWeight: 700 }}>
          {strengthLabel}
        </text>
        {typeof modelConfidence === 'number' && (
          <text x={cx} y={cy + size * 0.08} textAnchor="middle" fill={needleColor} style={{ fontSize: size * 0.14, fontFamily: 'monospace', fontWeight: 800 }}>
            {Math.round(modelConfidence > 1 ? modelConfidence : modelConfidence * 100)}%
          </text>
        )}
      </svg>
    </div>
  );
}
