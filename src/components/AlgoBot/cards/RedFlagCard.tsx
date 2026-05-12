import { AlertTriangle, ShieldCheck } from 'lucide-react';
import type { RedFlag } from '@/lib/redFlagDetector';

export default function RedFlagCard({ flags }: { flags: RedFlag[] }) {
  if (!flags.length) {
    return (
      <div className="rounded-xl border border-border/60 bg-card/60 backdrop-blur p-3 flex items-center gap-2">
        <ShieldCheck className="w-4 h-4 text-emerald-500" />
        <div className="text-xs text-foreground">No red flags detected. Portfolio looks balanced.</div>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-border/60 bg-card/60 backdrop-blur p-3 space-y-2">
      <div className="flex items-center justify-between">
        <div className="text-xs uppercase tracking-wide text-muted-foreground flex items-center gap-1">
          <AlertTriangle className="w-3 h-3" /> Red Flags
        </div>
        <div className="text-[10px] text-muted-foreground">{flags.length} found</div>
      </div>
      <div className="space-y-1.5">
        {flags.map((f) => {
          const tone = f.severity === 'high'
            ? 'border-rose-500/40 bg-rose-500/10'
            : f.severity === 'medium'
            ? 'border-amber-500/40 bg-amber-500/10'
            : 'border-border/60 bg-muted/40';
          const dotColor = f.severity === 'high' ? 'bg-rose-500' : f.severity === 'medium' ? 'bg-amber-500' : 'bg-muted-foreground';
          return (
            <div key={f.id} className={`rounded-lg border p-2 ${tone}`}>
              <div className="flex items-center gap-2 mb-0.5">
                <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} />
                <div className="text-xs font-medium text-foreground">{f.title}</div>
                {f.symbol && <div className="text-[10px] text-muted-foreground ml-auto">{f.symbol}</div>}
              </div>
              <div className="text-[11px] text-muted-foreground leading-snug">{f.description}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
