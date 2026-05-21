import { useEffect, useState } from 'react';
import { Brain, Sparkles } from 'lucide-react';

/**
 * Live "Analyzing" state — same animation used by Explain Chart and the
 * AI Market Insight on stock & crypto detail pages.
 *
 * Header: CSS-keyframed needle sweep (low → high) + typewriter status.
 * Body:   skeleton cards whose count/shape mirror the eventual result.
 *
 * - variant="compact" → Explain Chart sheet (a few paragraph rows).
 * - variant="insight" → AI Insight panel (5 cards matching the real layout:
 *   confidence gauge, signal banner, sentiment, support/resistance, factors).
 */

const STEPS = [
  'Pulling live market data…',
  'Computing RSI · MACD · EMA…',
  'Scanning Bollinger bands & ATR…',
  'Reading sentiment signals…',
  'Mapping support & resistance…',
  'Cross-checking confluence…',
  'Drafting your insight…',
];

const SWEEP_MS = 1400;

function AnimatedGauge() {
  const VB = 400;
  const CX = 200;
  const CY = 200;
  const R = 150;
  const STROKE = 22;
  const ARC_LEN = Math.PI * R;
  const arcPath = `M ${CX - R} ${CY} A ${R} ${R} 0 0 1 ${CX + R} ${CY}`;

  return (
    <div className="relative mx-auto" style={{ width: 168, height: 102 }}>
      <div
        className="absolute inset-0 rounded-full opacity-50 pointer-events-none"
        style={{
          background:
            'radial-gradient(closest-side, hsl(var(--primary) / 0.28), transparent 72%)',
          filter: 'blur(14px)',
        }}
      />
      <svg
        viewBox={`0 0 ${VB} 240`}
        className="relative w-full h-full"
        shapeRendering="geometricPrecision"
        style={{ overflow: 'visible' }}
      >
        <defs>
          <linearGradient id="gaugeArc" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="hsl(0 72% 55%)" />
            <stop offset="50%" stopColor="hsl(38 92% 55%)" />
            <stop offset="100%" stopColor="hsl(142 71% 50%)" />
          </linearGradient>
        </defs>

        <path
          d={arcPath}
          fill="none"
          stroke="hsl(var(--foreground) / 0.08)"
          strokeWidth={STROKE}
          strokeLinecap="round"
        />
        <path
          d={arcPath}
          fill="none"
          stroke="url(#gaugeArc)"
          strokeWidth={STROKE}
          strokeLinecap="round"
          strokeDasharray={ARC_LEN}
          style={{
            animation: `gaugeFill ${SWEEP_MS}ms cubic-bezier(0.4, 0, 0.2, 1) infinite`,
            ['--arc-len' as any]: `${ARC_LEN}`,
          }}
        />
        <g
          style={{
            transformOrigin: `${CX}px ${CY}px`,
            animation: `needleSweep ${SWEEP_MS}ms cubic-bezier(0.4, 0, 0.2, 1) infinite`,
          }}
        >
          <line
            x1={CX}
            y1={CY}
            x2={CX}
            y2={CY - R + 14}
            stroke="hsl(var(--primary))"
            strokeWidth="6"
            strokeLinecap="round"
          />
          <circle cx={CX} cy={CY} r="14" fill="hsl(var(--primary))" />
          <circle cx={CX} cy={CY} r="5" fill="hsl(var(--background))" />
        </g>
      </svg>
    </div>
  );
}

function Typewriter() {
  const [stepIdx, setStepIdx] = useState(0);
  const [charIdx, setCharIdx] = useState(0);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const current = STEPS[stepIdx];
    let timeout: number;

    if (!deleting && charIdx < current.length) {
      timeout = window.setTimeout(() => setCharIdx(c => c + 1), 16 + Math.random() * 18);
    } else if (!deleting && charIdx >= current.length) {
      timeout = window.setTimeout(() => setDeleting(true), 500);
    } else if (deleting && charIdx > 0) {
      timeout = window.setTimeout(() => setCharIdx(c => c - 1), 8);
    } else {
      setDeleting(false);
      setStepIdx(i => (i + 1) % STEPS.length);
    }
    return () => window.clearTimeout(timeout);
  }, [charIdx, deleting, stepIdx]);

  const text = STEPS[stepIdx].slice(0, charIdx);

  return (
    <div className="flex items-center justify-center gap-1.5 min-h-[18px] px-4">
      <span className="text-[11px] text-foreground/85 font-medium tracking-tight text-center leading-tight">
        {text}
        <span className="inline-block w-[2px] h-[11px] bg-primary ml-0.5 align-middle animate-pulse" />
      </span>
    </div>
  );
}

function ShimmerBar({ width, delay = 0, height = 10 }: { width: string; delay?: number; height?: number }) {
  return (
    <div
      className="rounded-full overflow-hidden"
      style={{
        width,
        height,
        background:
          'linear-gradient(90deg, hsl(var(--foreground) / 0.04) 0%, hsl(var(--foreground) / 0.13) 50%, hsl(var(--foreground) / 0.04) 100%)',
        backgroundSize: '200% 100%',
        animation: `shimmer 1.3s ease-in-out ${delay}s infinite`,
      }}
    />
  );
}

function SkeletonCard({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      className={`rounded-xl p-3 ${className}`}
      style={{
        background: 'hsl(var(--foreground) / 0.02)',
        border: '1px solid hsl(var(--foreground) / 0.06)',
      }}
    >
      {children}
    </div>
  );
}

function AnimatingHeader() {
  return (
    <>
      <div className="flex items-center justify-center gap-2">
        <div className="relative">
          <div className="w-7 h-7 rounded-lg bg-primary/15 flex items-center justify-center">
            <Brain className="w-3.5 h-3.5 text-primary" />
          </div>
          <div
            className="absolute inset-0 rounded-lg animate-ping"
            style={{ background: 'hsl(var(--primary) / 0.25)', animationDuration: '1.4s' }}
          />
        </div>
        <span className="text-[12px] font-bold text-foreground tracking-tight">Analyzing</span>
        <Sparkles className="w-3 h-3 text-primary animate-pulse" />
      </div>
      <SkeletonCard className="flex flex-col items-center gap-2 py-4">
        <AnimatedGauge />
        <Typewriter />
      </SkeletonCard>
    </>
  );
}

interface Props {
  /**
   * - "compact" → Explain Chart (paragraph rows only)
   * - "insight" → AI Insight panel (5 cards mirroring the real result layout)
   */
  variant?: 'compact' | 'insight';
}

export default function AnalysisSkeleton({ variant = 'compact' }: Props) {
  return (
    <div className="space-y-3 animate-in fade-in-0 duration-300 py-2">
      <AnimatingHeader />

      {variant === 'insight' ? (
        <>
          {/* Card 1 — Signal banner */}
          <SkeletonCard className="flex items-center gap-3">
            <div
              className="w-9 h-9 rounded-xl shrink-0"
              style={{
                background:
                  'linear-gradient(135deg, hsl(var(--primary) / 0.22), hsl(var(--primary) / 0.06))',
                animation: 'shimmer 1.3s ease-in-out infinite',
                backgroundSize: '200% 100%',
              }}
            />
            <div className="flex-1 space-y-1.5">
              <ShimmerBar width="42%" height={9} />
              <ShimmerBar width="68%" height={7} delay={0.1} />
            </div>
            <div
              className="h-5 w-12 rounded-full"
              style={{
                background:
                  'linear-gradient(90deg, hsl(var(--foreground) / 0.04), hsl(var(--foreground) / 0.12), hsl(var(--foreground) / 0.04))',
                backgroundSize: '200% 100%',
                animation: 'shimmer 1.3s ease-in-out 0.15s infinite',
              }}
            />
          </SkeletonCard>

          {/* Card 2 — Reasoning paragraph */}
          <SkeletonCard className="space-y-2">
            <ShimmerBar width="100%" height={8} />
            <ShimmerBar width="94%" height={8} delay={0.08} />
            <ShimmerBar width="88%" height={8} delay={0.16} />
            <ShimmerBar width="62%" height={8} delay={0.24} />
          </SkeletonCard>

          {/* Card 3 — Sentiment row (3 mini-cells) */}
          <SkeletonCard className="space-y-2">
            <ShimmerBar width="38%" height={7} />
            <div className="grid grid-cols-3 gap-2 pt-1">
              {[0, 0.08, 0.16].map((d, i) => (
                <div key={i} className="space-y-1.5">
                  <ShimmerBar width="60%" height={6} delay={d} />
                  <ShimmerBar width="100%" height={10} delay={d + 0.05} />
                </div>
              ))}
            </div>
          </SkeletonCard>

          {/* Card 4 — Support / Resistance */}
          <SkeletonCard className="space-y-2">
            <ShimmerBar width="44%" height={7} />
            <div className="flex items-center justify-between gap-3 pt-1">
              <div className="flex-1 space-y-1">
                <ShimmerBar width="30%" height={6} />
                <ShimmerBar width="70%" height={10} delay={0.08} />
              </div>
              <div className="flex-1 space-y-1">
                <ShimmerBar width="30%" height={6} delay={0.05} />
                <ShimmerBar width="70%" height={10} delay={0.13} />
              </div>
            </div>
          </SkeletonCard>

          {/* Card 5 — Factors (two columns) */}
          <div className="grid grid-cols-2 gap-2">
            <SkeletonCard className="space-y-1.5">
              <ShimmerBar width="50%" height={7} />
              <ShimmerBar width="86%" height={6} delay={0.1} />
              <ShimmerBar width="72%" height={6} delay={0.2} />
              <ShimmerBar width="80%" height={6} delay={0.3} />
            </SkeletonCard>
            <SkeletonCard className="space-y-1.5">
              <ShimmerBar width="50%" height={7} delay={0.05} />
              <ShimmerBar width="80%" height={6} delay={0.15} />
              <ShimmerBar width="64%" height={6} delay={0.25} />
              <ShimmerBar width="78%" height={6} delay={0.35} />
            </SkeletonCard>
          </div>
        </>
      ) : (
        // Compact variant: simple paragraph rows (Explain Chart)
        <SkeletonCard className="space-y-2">
          <ShimmerBar width="100%" height={8} />
          <ShimmerBar width="92%" height={8} delay={0.08} />
          <ShimmerBar width="84%" height={8} delay={0.16} />
          <ShimmerBar width="68%" height={8} delay={0.24} />
        </SkeletonCard>
      )}

      <style>{`
        @keyframes shimmer {
          0% { background-position: 200% 0; }
          100% { background-position: -200% 0; }
        }
        @keyframes needleSweep {
          0%   { transform: rotate(-90deg); }
          50%  { transform: rotate(90deg); }
          100% { transform: rotate(-90deg); }
        }
        @keyframes gaugeFill {
          0%   { stroke-dashoffset: var(--arc-len); }
          50%  { stroke-dashoffset: 0; }
          100% { stroke-dashoffset: var(--arc-len); }
        }
      `}</style>
    </div>
  );
}
