import { useEffect, useRef, useState } from 'react';

interface ConfidenceGaugeProps {
  /** Primary 0-1 confidence value. Used as the gauge fill UNLESS
   *  `modelConfidence` is supplied — in which case the gauge fill is
   *  driven by `modelConfidence` so the visual arc always equals the
   *  displayed percentage (truthful representation rule). */
  value: number;
  label?: string;
  size?: number;
  /** Direction of the AI's read on the market. Controls the color
   *  hierarchy (bullish=green, bearish=red, neutral=amber) and the
   *  bias chip text. */
  bias?: 'bullish' | 'bearish' | 'neutral';
  /** Optional raw model confidence (0-1 or 0-100). When provided, this
   *  is the number shown to the user AND the value the arc fills to. */
  modelConfidence?: number;
  /** NEW (v4): Direction label — e.g. "Strong Bullish", "Slightly Bearish".
   *  Replaces the legacy chip when supplied. */
  directionLabel?: string;
  /** NEW (v4): Confidence band — "Very Low" | "Low" | "Moderate" | "High" | "Very High". */
  confidenceLevel?: string;
  /** NEW (v4): Suggested trading stance shown beneath the gauge. */
  tradingStance?: string;
}

/**
 * Premium semicircular confidence gauge.
 *
 * Truthful representation contract:
 *   displayedPercentage === visualPercentage
 *
 * The arc is a semicircle (180°). A 31% confidence fills exactly 31%
 * of that 180° sweep (≈55.8°). Verified for 0/10/25/31/50/75/90/100.
 */
export default function ConfidenceGauge({
  value,
  label = 'Indicator Agreement',
  size = 130,
  bias,
  modelConfidence,
  directionLabel,
  confidenceLevel,
  tradingStance,
}: ConfidenceGaugeProps) {
  // Resolve the single source of truth for the displayed/visual percent.
  // Accept either 0..1 fractions or 0..100 percentages for both inputs.
  const toPct = (v: number) => (v > 1 ? v : v * 100);
  const rawPct =
    typeof modelConfidence === 'number' ? toPct(modelConfidence) : toPct(value);
  const target = Math.max(0, Math.min(100, Math.round(rawPct)));

  // Animate fill toward target.
  const [pct, setPct] = useState(target);
  const fromRef = useRef(target);
  const rafRef = useRef(0);
  useEffect(() => {
    const from = fromRef.current;
    const to = target;
    if (from === to) return;
    const start = performance.now();
    const duration = 800;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = from + (to - from) * eased;
      setPct(next);
      if (t < 1) rafRef.current = requestAnimationFrame(tick);
      else fromRef.current = to;
    };
    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [target]);

  const displayPct = Math.round(pct);

  // Color hierarchy. Prefer explicit bias from the AI; fall back to
  // percentage-tier coloring (0-30 red, 31-50 amber, 51-70 light green, 71-100 bright green).
  const tierColor =
    displayPct <= 30 ? '#ef4444'
    : displayPct <= 50 ? '#f59e0b'
    : displayPct <= 70 ? '#84cc16'
    : '#22c55e';
  const tierLabel =
    displayPct <= 30 ? 'BEARISH'
    : displayPct <= 50 ? 'NEUTRAL'
    : displayPct <= 70 ? 'BULLISH'
    : 'STRONG BULLISH';

  const biasMap = {
    bullish: { color: '#22c55e', label: 'BULLISH' },
    bearish: { color: '#ef4444', label: 'BEARISH' },
    neutral: { color: '#f59e0b', label: 'NEUTRAL' },
  } as const;
  const resolved = bias ? biasMap[bias] : { color: tierColor, label: tierLabel };
  const accent = resolved.color;
  const strengthLabel = resolved.label;

  // ── Geometry ───────────────────────────────────────────────────────
  // Pure semicircle (180°). Stroke-based fill so the arc length is
  // mathematically tied to circumference × percent.
  const W = size;
  const H = size * 0.72;
  const strokeW = Math.max(8, size * 0.085);
  const cx = W / 2;
  const cy = H - strokeW / 2 - 4;
  const r = (W / 2) - strokeW / 2 - 2;

  // Semicircle path from (cx - r, cy) → (cx + r, cy), sweeping over the top.
  const arcPath = `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`;

  // Arc length of a semicircle = π·r. dasharray drives the fill % exactly.
  const arcLen = Math.PI * r;
  const fillLen = (arcLen * displayPct) / 100;

  const bgFill = `${accent}1f`; // soft tinted card bg

  return (
    <div
      className="flex flex-col items-center rounded-2xl"
      style={{
        padding: '14px 16px 12px',
        background: bgFill,
        border: `1px solid ${accent}33`,
      }}
    >
      <span
        className="text-[9px] text-muted-foreground font-mono uppercase tracking-[0.14em] mb-1.5"
      >
        {label}
      </span>

      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block">
        <defs>
          <linearGradient id={`gauge-fill-${accent.replace('#', '')}`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor={accent} stopOpacity={0.7} />
            <stop offset="100%" stopColor={accent} stopOpacity={1} />
          </linearGradient>
        </defs>

        {/* Track — always-visible meter base */}
        <path
          d={arcPath}
          fill="none"
          stroke="hsl(var(--foreground))"
          strokeOpacity={0.12}
          strokeWidth={strokeW}
          strokeLinecap="round"
        />

        {/* Tick marks at 0 / 25 / 50 / 75 / 100 */}
        {[0, 25, 50, 75, 100].map((p) => {
          const angleDeg = 180 - (p / 100) * 180;
          const a = (angleDeg * Math.PI) / 180;
          const inner = r - strokeW / 2 - 2;
          const outer = r + strokeW / 2 + 2;
          const x1 = cx + inner * Math.cos(a);
          const y1 = cy - inner * Math.sin(a);
          const x2 = cx + outer * Math.cos(a);
          const y2 = cy - outer * Math.sin(a);
          return (
            <line
              key={p}
              x1={x1} y1={y1} x2={x2} y2={y2}
              stroke="hsl(var(--foreground))"
              strokeOpacity={0.28}
              strokeWidth={1.2}
              strokeLinecap="round"
            />
          );
        })}

        {/* Truthful fill — length === arcLen × (pct / 100). */}
        <path
          d={arcPath}
          fill="none"
          stroke={`url(#gauge-fill-${accent.replace('#', '')})`}
          strokeWidth={strokeW}
          strokeLinecap="round"
          strokeDasharray={`${fillLen} ${arcLen}`}
          style={{ filter: `drop-shadow(0 0 6px ${accent}66)` }}
        />


        {/* Needle — pivots from gauge center to current pct angle */}
        {(() => {
          const angleDeg = 180 - (pct / 100) * 180;
          const a = (angleDeg * Math.PI) / 180;
          const needleLen = r - strokeW / 2 - 2;
          const nx = cx + needleLen * Math.cos(a);
          const ny = cy - needleLen * Math.sin(a);
          const pivotR = Math.max(3, strokeW * 0.28);
          return (
            <>
              <line
                x1={cx} y1={cy} x2={nx} y2={ny}
                stroke={accent}
                strokeWidth={Math.max(1.5, strokeW * 0.18)}
                strokeLinecap="round"
                style={{ filter: `drop-shadow(0 0 4px ${accent}aa)` }}
              />
              <circle cx={cx} cy={cy} r={pivotR + 2} fill={accent} fillOpacity={0.25} />
              <circle cx={cx} cy={cy} r={pivotR} fill={accent} />
              <circle cx={cx} cy={cy} r={pivotR * 0.45} fill="#ffffff" fillOpacity={0.9} />
            </>
          );
        })()}

        {/* Premium endpoint indicator — follows the arc tip precisely. */}
        {pct > 0 && (() => {
          // Use the animated float `pct` so the dot glides smoothly with the arc.
          const angleDeg = 180 - (pct / 100) * 180;
          const a = (angleDeg * Math.PI) / 180;
          const dx = cx + r * Math.cos(a);
          const dy = cy - r * Math.sin(a);
          const haloR = Math.max(6, strokeW * 0.75);
          const dotR = Math.max(4, strokeW * 0.52);
          const coreR = Math.max(2, strokeW * 0.28);
          return (
            <>
              {/* Outer glow halo */}
              <circle
                cx={dx} cy={dy} r={haloR}
                fill={accent}
                fillOpacity={0.22}
                style={{ filter: `drop-shadow(0 0 8px ${accent}aa)` }}
              />
              {/* Main accent dot */}
              <circle
                cx={dx} cy={dy} r={dotR}
                fill={accent}
                style={{ filter: `drop-shadow(0 0 4px ${accent}cc)` }}
              />
              {/* Bright inner core */}
              <circle
                cx={dx} cy={dy} r={coreR}
                fill="#ffffff"
                fillOpacity={0.9}
                style={{ filter: `drop-shadow(0 0 2px ${accent}66)` }}
              />
            </>
          );
        })()}
      </svg>

      {/* Big number — represents CONFIDENCE only (not direction) */}
      <div
        className="font-mono font-extrabold leading-none mt-1"
        style={{ color: accent, fontSize: size * 0.26, letterSpacing: '-0.02em' }}
      >
        {displayPct}
        <span style={{ fontSize: size * 0.14, marginLeft: 2 }}>%</span>
      </div>

      {/* Direction chip — uses explicit directionLabel when available so a
          39% confidence is never re-labelled "BULLISH" by percentage alone. */}
      <span
        className="font-mono font-bold uppercase mt-1.5 px-2 py-0.5 rounded-full"
        style={{
          fontSize: size * 0.075,
          letterSpacing: '0.14em',
          color: accent,
          background: `${accent}1a`,
          border: `1px solid ${accent}40`,
        }}
      >
        {directionLabel ? directionLabel : strengthLabel}
      </span>

      {/* Confidence band line — "Confidence: 39% (Low)" */}
      <span
        className="text-foreground/80 font-mono mt-1.5"
        style={{ fontSize: size * 0.082, letterSpacing: '0.04em' }}
        title="Confidence is independent from direction."
      >
        Confidence:&nbsp;
        <span className="font-bold tabular-nums" style={{ color: accent }}>
          {displayPct}%
        </span>
        {confidenceLevel && (
          <span className="text-muted-foreground"> ({confidenceLevel})</span>
        )}
      </span>

      {/* Trading stance footer */}
      {tradingStance ? (
        <span
          className="text-muted-foreground/80 font-mono mt-1"
          style={{ fontSize: size * 0.072, letterSpacing: '0.06em' }}
        >
          Stance: <span className="text-foreground/80 font-semibold">{tradingStance}</span>
        </span>
      ) : (
        <span
          className="text-muted-foreground/70 font-mono uppercase mt-1"
          style={{ fontSize: size * 0.07, letterSpacing: '0.14em' }}
          title="Measures strength of supporting evidence, not probability of future price movement."
        >
          Signal Strength
        </span>
      )}

    </div>
  );
}
