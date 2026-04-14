import { Skeleton } from '@/components/ui/skeleton';

export default function AnalysisSkeleton() {
  return (
    <div className="space-y-3 animate-in fade-in-0 duration-300">
      {/* Gauge placeholder */}
      <div className="flex justify-center py-4">
        <Skeleton className="w-28 h-28 rounded-full" />
      </div>

      {/* Signal badge */}
      <Skeleton className="h-16 w-full rounded-lg" />

      {/* Technical summary */}
      <div className="space-y-2">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-10 w-full rounded-lg" />
        <Skeleton className="h-1.5 w-full rounded-full" />
      </div>

      {/* Sentiment */}
      <div className="space-y-1.5 p-2.5 rounded-md border border-border">
        <Skeleton className="h-3 w-36" />
        <Skeleton className="h-1 w-full rounded-full" />
        <Skeleton className="h-1 w-full rounded-full" />
        <Skeleton className="h-1 w-full rounded-full" />
      </div>

      {/* Support/Resistance */}
      <div className="space-y-1.5 p-2.5 rounded-md border border-border">
        <Skeleton className="h-3 w-44" />
        <Skeleton className="h-12 w-full rounded" />
        <Skeleton className="h-12 w-full rounded" />
      </div>

      {/* Raw indicators */}
      <div className="grid grid-cols-2 gap-1.5">
        {[1, 2, 3, 4].map(i => (
          <Skeleton key={i} className="h-7 w-full rounded" />
        ))}
      </div>
    </div>
  );
}
