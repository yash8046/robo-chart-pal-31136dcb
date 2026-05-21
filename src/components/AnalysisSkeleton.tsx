import { useEffect, useState } from 'react';
import { Brain, Sparkles } from 'lucide-react';

/**
 * Live "AI thinking" state shown while insight loads.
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
  'Drafting your AI insight…',
];

function AnimatedGauge() {
  // Sweep needle 0 → 100 → 0 forever
  const [val, setVal] = useState(10);
  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const tick = (t: number) => {
      const elapsed = (t - start) / 1000;
      // 2.4s period, ease via sine
      const v = 50 + Math.sin(elapsed * 1.6) * 42;
      setVal(v);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Map 0–100 to -90° → 90°
  const angle = -90 + (val / 100) * 180;
  const color = val > 60 ? 'hsl(142 71% 45%)' : val < 40 ? 'hsl(0 72% 51%)' : 'hsl(38 92% 50%)';

  return (
    <div className="relative w-32 h-20 mx-auto">
      <svg viewBox="0 0 120 70" className="w-full h-full overflow-visible">
        <defs>
          <linearGradient id="gaugeArc" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="hsl(0 72% 51%)" />
            <stop offset="50%" stopColor="hsl(38 92% 50%)" />
            <stop offset="100%" stopColor="hsl(142 71% 45%)" />
          </linearGradient>
          <filter id="needleGlow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="2" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        {/* Track */}
        <path
          d="M 12 60 A 48 48 0 0 1 108 60"
          fill="none"
          stroke="hsl(0 0% 100% / 0.08)"
          strokeWidth="6"
          strokeLinecap="round"
        />
        {/* Gradient arc */}
        <path
          d="M 12 60 A 48 48 0 0 1 108 60"
          fill="none"
          stroke="url(#gaugeArc)"
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray="160"
          strokeDashoffset={160 - (val / 100) * 160}
          style={{ transition: 'stroke-dashoffset 80ms linear' }}
        />
        {/* Needle */}
        <g
          transform={`rotate(${angle} 60 60)`}
          style={{ transition: 'transform 80ms linear' }}
          filter="url(#needleGlow)"
        >
          <line x1="60" y1="60" x2="60" y2="20" stroke={color} strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="60" cy="60" r="4" fill={color} />
        </g>
        {/* Center cap */}
        <circle cx="60" cy="60" r="2" fill="hsl(0 0% 100% / 0.9)" />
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
      // Typing
      timeout = window.setTimeout(() => setCharIdx(c => c + 1), 28 + Math.random() * 30);
    } else if (!deleting && charIdx >= current.length) {
      // Hold before erasing
      timeout = window.setTimeout(() => setDeleting(true), 900);
    } else if (deleting && charIdx > 0) {
      timeout = window.setTimeout(() => setCharIdx(c => c - 1), 12);
    } else {
      // Move to next step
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
      {/* Header pill */}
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
          AI is analyzing
        </span>
        <Sparkles className="w-3 h-3 text-primary animate-pulse" />
      </div>

      {/* Live gauge */}
      <AnimatedGauge />

      {/* Typewriter status */}
      <Typewriter />

      {/* Shimmer placeholder rows */}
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
