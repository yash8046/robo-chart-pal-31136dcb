// Side-by-side AI comparison panel — opens when the Smart wand is clicked
// while Split Screen is active. Calls the `compare-charts` edge function
// and renders a clean, glassmorphic markdown-style result.

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, GitCompareArrows, Sparkles, RefreshCw, AlertTriangle } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import AnalysisSkeleton from '@/components/AnalysisSkeleton';
import { toast } from 'sonner';
import { isGuestMode } from '@/lib/guestMode';

export interface CompareSide {
  symbol: string;
  mode: 'stocks' | 'crypto';
  label: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  a: CompareSide;
  b: CompareSide;
  timeframe?: string;
}

function RichText({ text }: { text: string }) {
  const stripped = text.replace(/^[-*]\s+/, '').replace(/`([^`]+)`/g, '$1').trim();
  const boldParts = stripped.split(/(\*\*[^*]+\*\*)/g);
  const colorize = (s: string, key: string) => {
    const parts = s.split(/(bullish|bearish|support|resistance|uptrend|downtrend|breakout|breakdown|long|short|stronger|weaker|strong|weak)/gi);
    return parts.map((part, i) => {
      const isBull = /^(bullish|support|uptrend|breakout|long|stronger|strong)$/i.test(part);
      const isBear = /^(bearish|resistance|downtrend|breakdown|short|weaker|weak)$/i.test(part);
      if (isBull || isBear) return <span key={`${key}-${i}`} className={`font-semibold ${isBull ? 'text-gain' : 'text-loss'}`}>{part}</span>;
      return <span key={`${key}-${i}`}>{part}</span>;
    });
  };
  return (
    <>
      {boldParts.map((seg, i) => {
        const m = seg.match(/^\*\*([^*]+)\*\*$/);
        if (m) return <span key={i} className="font-bold text-foreground">{colorize(m[1], `b${i}`)}</span>;
        return <span key={i}>{colorize(seg, `t${i}`)}</span>;
      })}
    </>
  );
}

function Section({ heading, body }: { heading: string; body: string }) {
  const lines = body.split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return null;
  return (
    <div className="rounded-xl p-3" style={{ background: 'hsl(var(--accent) / 0.22)', border: '1px solid hsl(var(--border-color) / 0.6)' }}>
      <div className="text-[11px] font-bold uppercase tracking-[0.1em] text-primary/90 mb-1.5">{heading}</div>
      <div className="space-y-1.5 text-[12.5px] leading-relaxed text-foreground/90">
        {lines.map((line, i) => {
          const isBullet = /^[-*]\s+/.test(line);
          if (isBullet) {
            return (
              <div key={i} className="flex items-start gap-2">
                <span className="mt-[7px] w-1 h-1 rounded-full bg-primary/70 flex-shrink-0" />
                <p className="flex-1"><RichText text={line} /></p>
              </div>
            );
          }
          return <p key={i}><RichText text={line} /></p>;
        })}
      </div>
    </div>
  );
}

function parseSections(md: string): { heading: string; body: string }[] {
  // Split on bold headings like **Trend Comparison**.
  const out: { heading: string; body: string }[] = [];
  const re = /\*\*([^*]+)\*\*/g;
  const matches = [...md.matchAll(re)];
  if (!matches.length) return [{ heading: 'Comparison', body: md }];
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    const start = (m.index ?? 0) + m[0].length;
    const end = i + 1 < matches.length ? (matches[i + 1].index ?? md.length) : md.length;
    out.push({ heading: m[1].trim().replace(/[—:-]\s*$/, ''), body: md.slice(start, end).trim() });
  }
  return out;
}

export default function CompareAnalysisModal({ open, onClose, a, b, timeframe }: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [explanation, setExplanation] = useState<string | null>(null);

  const run = async () => {
    setLoading(true);
    setError(null);
    setExplanation(null);
    try {
      // The compare-charts edge function requires authentication; guests get a
      // 401 which surfaces as "non-2xx status code". Guide them to sign in.
      const { data: sessionData } = await supabase.auth.getSession();
      if (isGuestMode() || !sessionData?.session) {
        setError('Sign in to use AI Comparison. It uses your account credits.');
        return;
      }
      {
        const { gateAi } = await import('@/lib/aiGate');
        if (!gateAi('Compare Charts')) { setLoading(false); return; }
      }
      const { data, error } = await supabase.functions.invoke('compare-charts', {
        body: {
          a: { symbol: a.symbol, mode: a.mode },
          b: { symbol: b.symbol, mode: b.mode },
          timeframe,
        },
      });
      if (error) throw error;
      if (data?.error === 'INSUFFICIENT_CREDITS') {
        setError('You are out of AI credits. Top up to run a comparison.');
        return;
      }
      if (data?.error === 'AI_CREDITS_EXHAUSTED') {
        setError('AI provider credits exhausted. Please try again later.');
        return;
      }
      if (typeof data?.explanation !== 'string') throw new Error('No comparison returned');
      setExplanation(data.explanation);
    } catch (e: any) {
      const raw = e?.message || '';
      const msg = /non-2xx|FunctionsHttpError|401|Unauthorized/i.test(raw)
        ? 'Sign in to use AI Comparison, or check your credits and try again.'
        : (raw || 'Failed to load comparison');
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  // Auto-run on open.
  useEffect(() => {
    if (open) run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, a.symbol, b.symbol, timeframe]);

  if (!open || typeof document === 'undefined') return null;
  const sections = explanation ? parseSections(explanation) : [];

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-background/40 backdrop-blur-[6px]" style={{ animation: 'glass-fade-in 200ms ease-out' }} />
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl overflow-hidden flex flex-col max-h-[88dvh]"
        style={{
          background: 'hsl(var(--card-bg) / 0.96)',
          backdropFilter: 'blur(24px) saturate(140%)',
          WebkitBackdropFilter: 'blur(24px) saturate(140%)',
          border: '1px solid hsl(var(--border-color))',
          boxShadow: '0 -8px 40px -8px hsl(280 70% 60% / 0.28), inset 0 1px 0 hsl(0 0% 100% / 0.06)',
          animation: 'glass-slide-up 280ms cubic-bezier(0.16, 1, 0.3, 1)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border/30 flex-shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0"
              style={{ background: 'linear-gradient(135deg, hsl(280 80% 60% / 0.3), hsl(var(--primary) / 0.25))' }}>
              <GitCompareArrows className="w-4 h-4 text-primary" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-foreground truncate">AI Comparison</h2>
              <p className="text-[10.5px] text-muted-foreground truncate">
                <span className="text-foreground/80 font-semibold">{a.label}</span>
                <span className="px-1 opacity-50">vs</span>
                <span className="text-foreground/80 font-semibold">{b.label}</span>
                {timeframe ? <span className="opacity-60"> · {timeframe}</span> : null}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 flex-shrink-0">
            <button
              onClick={run}
              disabled={loading}
              className="p-2 rounded-lg hover:bg-accent/50 text-muted-foreground hover:text-foreground disabled:opacity-50"
              title="Refresh"
              aria-label="Refresh comparison"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button onClick={onClose} className="p-2 rounded-lg hover:bg-accent/50 text-muted-foreground hover:text-foreground">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="overflow-y-auto flex-1 px-3 py-3 flex flex-col gap-2.5">
          {loading && <AnalysisSkeleton />}
          {!loading && error && (
            <div className="rounded-xl p-4 flex items-start gap-3"
              style={{ background: 'hsl(var(--destructive) / 0.08)', border: '1px solid hsl(var(--destructive) / 0.3)' }}>
              <AlertTriangle className="w-4 h-4 text-destructive mt-0.5 flex-shrink-0" />
              <div className="text-[12.5px] text-foreground/90">{error}</div>
            </div>
          )}
          {!loading && !error && sections.map((s, i) => (
            <Section key={i} heading={s.heading} body={s.body} />
          ))}
          {!loading && !error && explanation && (
            <p className="text-[10px] text-muted-foreground/70 text-center px-2 py-1">
              <Sparkles className="w-3 h-3 inline mr-1 -mt-0.5" />
              AI Insight · Educational, not financial advice
            </p>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
