/**
 * AnalysisFreshness — generated-at / valid-until / live countdown strip shown
 * above every AI Analysis, plus the professional expired state.
 *
 * Three states: fresh · expiring soon · expired (see analysisExpiry.ts).
 * Purely presentational — validity is computed by the expiry engine.
 */
import { memo, useEffect, useState } from 'react';
import { Clock, AlertTriangle, RefreshCw, Info } from 'lucide-react';
import {
  formatClockTime,
  formatCountdown,
  formatLifetime,
  freshnessState,
  type FreshnessState,
} from '@/lib/analysisExpiry';

export const FRESHNESS_DISCLAIMER =
  'AI analysis reflects market conditions at the time it was generated. For the latest market context, generate a fresh analysis.';

function agoLabel(ms: number) {
  const min = Math.floor(ms / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h ${m}m ago` : `${h}h ago`;
}

const stateStyles: Record<FreshnessState, { dot: string; text: string; border: string; bg: string }> = {
  fresh: {
    dot: 'bg-gain',
    text: 'text-muted-foreground',
    border: 'border-border/40',
    bg: 'bg-muted/20',
  },
  expiring: {
    dot: 'bg-warning',
    text: 'text-warning',
    border: 'border-warning/30',
    bg: 'bg-warning/5',
  },
  expired: {
    dot: 'bg-loss',
    text: 'text-loss',
    border: 'border-loss/30',
    bg: 'bg-loss/5',
  },
};

interface Props {
  generatedAt: number;
  expiresAt: number;
  expirationReason?: string;
  onRegenerate?: () => void;
  regenerating?: boolean;
  className?: string;
}

function AnalysisFreshnessImpl({
  generatedAt,
  expiresAt,
  expirationReason,
  onRegenerate,
  regenerating,
  className = '',
}: Props) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const state = freshnessState(generatedAt, expiresAt, now);
  const s = stateStyles[state];
  const remaining = expiresAt - now;

  if (state === 'expired') {
    return (
      <div
        className={`rounded-2xl border ${s.border} ${s.bg} p-3.5 transition-all duration-300 ${className}`}
      >
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-loss shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <div className="text-[13px] font-semibold text-foreground">Analysis Expired</div>
            <p className="text-[11.5px] leading-relaxed text-muted-foreground mt-0.5">
              This analysis is no longer considered current because market conditions may have
              changed. Generated {agoLabel(now - generatedAt)}.
            </p>
            {onRegenerate && (
              <button
                onClick={onRegenerate}
                disabled={regenerating}
                className="mt-2.5 inline-flex items-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-[12px] font-semibold text-primary-foreground transition-transform active:scale-[0.97] disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${regenerating ? 'animate-spin' : ''}`} />
                Generate Fresh Analysis
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`rounded-2xl border ${s.border} ${s.bg} px-3 py-2.5 transition-all duration-300 ${className}`}>
      <div className="flex items-center gap-2 flex-wrap">
        <span className={`w-1.5 h-1.5 rounded-full ${s.dot} ${state === 'expiring' ? 'animate-pulse' : ''}`} />
        <span className="text-[11.5px] font-medium text-foreground">
          Generated {agoLabel(now - generatedAt)}
        </span>
        <span className="text-[11px] text-muted-foreground">·</span>
        <span className="text-[11.5px] text-muted-foreground inline-flex items-center gap-1">
          <Clock className="w-3 h-3" />
          Valid until {formatClockTime(expiresAt)}
        </span>
        <span className={`ml-auto text-[11.5px] font-semibold tabular-nums ${s.text}`}>
          Expires in {formatCountdown(remaining)}
        </span>
      </div>
      <div className="mt-1 text-[10.5px] text-muted-foreground/80">
        Fresh for {formatLifetime(generatedAt, expiresAt)} from generation
      </div>
      {state === 'expiring' && (
        <div className="mt-1.5 flex items-center justify-between gap-2">
          <span className="text-[11px] text-warning/90">
            Approaching expiry — consider generating a fresh analysis.
          </span>
          {onRegenerate && (
            <button
              onClick={onRegenerate}
              disabled={regenerating}
              className="inline-flex items-center gap-1 rounded-lg border border-warning/40 px-2 py-1 text-[10.5px] font-semibold text-warning transition-transform active:scale-[0.97] disabled:opacity-60"
            >
              <RefreshCw className={`w-3 h-3 ${regenerating ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          )}
        </div>
      )}
      <div className="mt-1.5 flex items-start gap-1.5 text-[10.5px] leading-relaxed text-muted-foreground/70">
        <Info className="w-3 h-3 shrink-0 mt-[1px]" />
        <span>{expirationReason ? `${expirationReason} ${FRESHNESS_DISCLAIMER}` : FRESHNESS_DISCLAIMER}</span>
      </div>
    </div>
  );
}

const AnalysisFreshness = memo(AnalysisFreshnessImpl);
export default AnalysisFreshness;

/** Compact "Analysis in progress" pill used while a background job runs. */
export function AnalysisInProgressBadge({ symbol }: { symbol?: string }) {
  return (
    <div className="rounded-2xl border border-primary/25 bg-primary/5 px-3 py-2.5 flex items-center gap-2">
      <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
      <span className="text-[12px] font-medium text-foreground">Analysis in progress</span>
      <span className="text-[11px] text-muted-foreground">
        {symbol ? `Generating insights for ${symbol}. ` : ''}You can keep browsing — we'll notify you when it's ready.
      </span>
    </div>
  );
}
