import { useEffect, useState } from 'react';
import { Brain, Sparkles } from 'lucide-react';

/**
 * Live "Analyzing" state shown while insight loads.
 * - Animated sweeping speedometer needle (mimics confidence gauge)
 * - ChatGPT-style typewriter cycling through analysis steps
 * - Pulsing brand glow
 * Purely visual — no data dependency.
 */

const STEPS = [
  'Pulling live market data…',
  'Computing RSI, MACD & EMA confluence…',
  'Scanning Bollinger bands and ATR volatility…',
  'Reading sentiment from news & social signals…',
  'Mapping support and resistance zones…',
  'Cross-checking multi-indicator agreement…',
  'Drafting your insight…',
];

function AnimatedGauge() {
  const [val, setVal] = useState(10);
  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const tick = (t: number) => {
      const elapsed = (t - start) / 1000;
      const v = 50 + Math.sin(elapsed * 1.6) * 42;
      setVal(v);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const angle = -90 + (val / 100) * 180;
  const color = val > 60 ? 'hsl(142 71% 45%)' : val < 40 ? 'hsl(0 72% 51%)' : 'hsl(38 92% 50%)';

  // Geometry (large viewBox + geometricPrecision = no visible pixel steps when scaled)
  const VB = 400; // viewBox width
  const CX = 200;
  const CY = 200;
  const R = 150;
  const STROKE = 22;
  const ARC_LEN = Math.PI * R; // exact arc length for clean dash math
  const startX = CX + R * Math.cos(Math.PI); // 50
  const startY = CY + R * Math.sin(Math.PI); // 200
  const endX = CX + R * Math.cos(0); // 350
  const endY = CY + R * Math.sin(0); // 200
  const arcPath = `M ${startX} ${startY} A ${R} ${R} 0 0 1 ${endX} ${endY}`;

  return (
    <div className="relative mx-auto" style={{ width: 160, height: 96 }}>
      {/* Soft ambient glow behind gauge — removes the rectangular "box" feeling */}
      <div
        className="absolute inset-0 rounded-full blur-2xl opacity-40 pointer-events-none"
        style={{
          background:
            'radial-gradient(closest-side, hsl(var(--primary) / 0.35), transparent 70%)',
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
          <radialGradient id="hubGrad" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="hsl(0 0% 100% / 0.95)" />
            <stop offset="100%" stopColor={color} />
          </radialGradient>
        </defs>

        {/* Track */}
        <path
          d={arcPath}
          fill="none"
          stroke="hsl(var(--foreground) / 0.08)"
          strokeWidth={STROKE}
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
        {/* Gradient progress arc */}
        <path
          d={arcPath}
          fill="none"
          stroke="url(#gaugeArc)"
          strokeWidth={STROKE}
          strokeLinecap="round"
          strokeDasharray={ARC_LEN}
          strokeDashoffset={ARC_LEN - (val / 100) * ARC_LEN}
          style={{ transition: 'stroke-dashoffset 80ms linear' }}
        />
        {/* Needle */}
        <g
          transform={`rotate(${angle} ${CX} ${CY})`}
          style={{ transition: 'transform 80ms linear' }}
        >
          <line
            x1={CX}
            y1={CY}
            x2={CX}
            y2={CY - R + 14}
            stroke={color}
            strokeWidth="6"
            strokeLinecap="round"
          />
        </g>
        {/* Hub */}
        <circle cx={CX} cy={CY} r="14" fill="url(#hubGrad)" />
        <circle cx={CX} cy={CY} r="5" fill="hsl(var(--background))" />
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
      timeout = window.setTimeout(() => setCharIdx(c => c + 1), 28 + Math.random() * 30);
    } else if (!deleting && charIdx >= current.length) {
      timeout = window.setTimeout(() => setDeleting(true), 900);
    } else if (deleting && charIdx > 0) {
      timeout = window.setTimeout(() => setCharIdx(c => c - 1), 12);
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

export default function AnalysisSkeleton() {
  return (
    <div className="space-y-4 animate-in fade-in-0 duration-300 py-2">
      <div className="flex items-center justify-center gap-2">
        <div className="relative">
          <div className="w-7 h-7 rounded-lg bg-primary/15 flex items-center justify-center">
            <Brain className="w-3.5 h-3.5 text-primary" />
          </div>
          <div
            className="absolute inset-0 rounded-lg animate-ping"
            style={{ background: 'hsl(var(--primary) / 0.25)', animationDuration: '1.6s' }}
          />
        </div>
        <span className="text-[12px] font-bold text-foreground tracking-tight">
          Analyzing
        </span>
        <Sparkles className="w-3 h-3 text-primary animate-pulse" />
      </div>

      <AnimatedGauge />

      <Typewriter />

      <div className="space-y-2 px-1">
        {[100, 88, 72].map((w, i) => (
          <div
            key={i}
            className="h-2.5 rounded-full overflow-hidden"
            style={{
              width: `${w}%`,
              background:
                'linear-gradient(90deg, hsl(0 0% 100% / 0.04) 0%, hsl(0 0% 100% / 0.12) 50%, hsl(0 0% 100% / 0.04) 100%)',
              backgroundSize: '200% 100%',
              animation: `shimmer 1.6s ease-in-out ${i * 0.15}s infinite`,
            }}
          />
        ))}
      </div>

      <style>{`
        @keyframes shimmer {
          0% { background-position: 200% 0; }
          100% { background-position: -200% 0; }
        }
      `}</style>
    </div>
  );
}
