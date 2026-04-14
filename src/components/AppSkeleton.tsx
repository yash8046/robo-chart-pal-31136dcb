import { Zap } from 'lucide-react';

/** Lightweight skeleton shown while auth initializes or lazy routes load */
export default function AppSkeleton() {
  return (
    <div className="min-h-screen bg-background flex flex-col">
      {/* Fake top bar */}
      <div className="flex items-center justify-between px-3 py-2.5 bg-card border-b border-border pt-[max(0.5rem,env(safe-area-inset-top))]">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-md bg-primary/20">
            <Zap className="w-5 h-5 text-primary" />
          </div>
          <span className="text-lg font-bold text-foreground tracking-tight">AlgoInsight</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-16 h-7 rounded-md bg-muted animate-pulse" />
          <div className="w-9 h-9 rounded-full bg-muted animate-pulse" />
        </div>
      </div>
      {/* Content skeleton */}
      <div className="flex-1 p-3 space-y-3">
        <div className="h-16 rounded-xl bg-muted/50 animate-pulse" />
        <div className="h-8 w-32 rounded-lg bg-muted/40 animate-pulse" />
        <div className="h-48 rounded-xl bg-muted/30 animate-pulse" />
        <div className="h-24 rounded-xl bg-muted/30 animate-pulse" />
      </div>
    </div>
  );
}
