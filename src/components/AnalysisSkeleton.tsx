import { Loader2 } from 'lucide-react';

/**
 * Simple "AI is analyzing" loading state.
 * Spinner + status text + shimmering skeleton rows. No fancy animations.
 */
export default function AnalysisSkeleton() {
  return (
    <div className="space-y-4 animate-in fade-in-0 duration-200 py-2">
      {/* Status row */}
      <div className="flex items-center justify-center gap-2">
        <Loader2 className="w-3.5 h-3.5 text-primary animate-spin" />
        <span className="text-[12px] font-semibold text-foreground tracking-tight">
          AI is analyzing
        </span>
        <span className="text-[11px] text-muted-foreground">· a few seconds</span>
      </div>

      {/* Shimmer placeholder rows */}
      <div className="space-y-2 px-1">
        {[100, 92, 84, 76, 68].map((w, i) => (
          <div
            key={i}
            className="h-2.5 rounded-full overflow-hidden"
            style={{
              width: `${w}%`,
              background:
                'linear-gradient(90deg, hsl(var(--foreground) / 0.04) 0%, hsl(var(--foreground) / 0.12) 50%, hsl(var(--foreground) / 0.04) 100%)',
              backgroundSize: '200% 100%',
              animation: `shimmer 1.4s ease-in-out ${i * 0.12}s infinite`,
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
