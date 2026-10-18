import { useRef, useState, useEffect } from 'react';
import { Sparkles, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import ExplainChartButton from './ExplainChartButton';

interface PaneInfo {
  symbol: string;
  mode: 'stocks' | 'crypto';
  timeframe?: string;
}

interface Props {
  pane1: PaneInfo;
  pane2: PaneInfo;
}

/**
 * Compare-mode Explain trigger. Shows a single Explain button.
 * On tap, asks the user which chart (1 or 2) they want explained,
 * then programmatically triggers the corresponding hidden ExplainChartButton.
 */
export default function ExplainChartChooser({ pane1, pane2 }: Props) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const pane1Ref = useRef<HTMLDivElement>(null);
  const pane2Ref = useRef<HTMLDivElement>(null);

  // Close picker on Escape
  useEffect(() => {
    if (!pickerOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPickerOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pickerOpen]);

  const triggerPane = (pane: 1 | 2) => {
    setPickerOpen(false);
    const root = (pane === 1 ? pane1Ref : pane2Ref).current;
    const btn = root?.querySelector('button') as HTMLButtonElement | null;
    btn?.click();
  };

  return (
    <>
      {/* Visible trigger — same styling as ExplainChartButton */}
      <button
        onClick={() => setPickerOpen(true)}
        className="group relative flex items-center justify-center gap-1.5 h-9 rounded-xl overflow-hidden transition-all duration-300 active:scale-95 hover:scale-[1.03] px-2.5 min-w-[76px]"
        style={{
          background: 'linear-gradient(135deg, hsl(var(--primary) / 0.18) 0%, hsl(var(--primary) / 0.08) 100%)',
          border: '1px solid hsl(var(--primary) / 0.35)',
          backdropFilter: 'blur(14px) saturate(160%)',
          WebkitBackdropFilter: 'blur(14px) saturate(160%)',
          boxShadow: '0 4px 16px -2px hsl(var(--primary) / 0.35), inset 0 1px 0 0 hsl(var(--background) / 0.18)',
        }}
        title="AI explains a chart"
      >
        <span className="pointer-events-none absolute inset-0 -translate-x-full group-hover:translate-x-full transition-transform duration-[1100ms] ease-out"
          style={{ background: 'linear-gradient(110deg, transparent 30%, hsl(var(--background) / 0.18) 50%, transparent 70%)' }}
        />
        <Sparkles className="relative w-3.5 h-3.5 text-primary drop-shadow-[0_0_6px_hsl(var(--primary)/0.8)]" />
        <span className="relative text-[11px] font-bold tracking-tight text-foreground">Explain</span>
      </button>

      {/* Hidden ExplainChartButton instances — clicked programmatically */}
      <div ref={pane1Ref} className="sr-only" aria-hidden="true">
        <ExplainChartButton symbol={pane1.symbol} mode={pane1.mode} timeframe={pane1.timeframe} compact />
      </div>
      <div ref={pane2Ref} className="sr-only" aria-hidden="true">
        <ExplainChartButton symbol={pane2.symbol} mode={pane2.mode} timeframe={pane2.timeframe} compact />
      </div>

      {/* Picker popup */}
      {pickerOpen && createPortal(
        <>
          <div
            className="fixed inset-0"
            style={{
              zIndex: 2147483646,
              background: 'hsl(var(--background) / 0.45)',
              backdropFilter: 'blur(3px)',
              animation: 'explain-pick-fade 180ms ease-out',
            }}
            onClick={() => setPickerOpen(false)}
          />
          <div
            role="dialog"
            data-native-ad-blocker
            aria-label="Choose chart to explain"
            className="fixed flex flex-col"
            style={{
              zIndex: 2147483647,
              left: '50%',
              top: '50%',
              transform: 'translate(-50%, -50%)',
              width: 'min(88vw, 340px)',
              background: 'hsl(var(--popover) / 0.96)',
              backdropFilter: 'blur(22px) saturate(140%)',
              WebkitBackdropFilter: 'blur(22px) saturate(140%)',
              border: '1px solid hsl(var(--border) / 0.7)',
              borderRadius: 18,
              boxShadow: '0 12px 48px -8px hsl(var(--primary) / 0.3)',
              animation: 'explain-pick-pop 220ms cubic-bezier(0.16, 1, 0.3, 1)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 pt-3.5 pb-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-primary" />
                <h3 className="text-[13px] font-semibold text-foreground tracking-tight">Explain which chart?</h3>
              </div>
              <button
                onClick={() => setPickerOpen(false)}
                className="w-7 h-7 rounded-lg flex items-center justify-center text-foreground/40 hover:text-foreground hover:bg-accent/60 active:scale-90 transition-all"
                aria-label="Close"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="px-4 text-[11px] text-foreground/50 leading-relaxed">
              Pick the pane you'd like the AI to analyze.
            </p>
            <div className="grid grid-cols-2 gap-2.5 p-4">
              <button
                onClick={() => triggerPane(1)}
                className="group relative flex flex-col items-start gap-1 p-3 rounded-xl text-left transition-all active:scale-[0.97] hover:scale-[1.02]"
                style={{
                  background: 'linear-gradient(135deg, hsl(var(--primary) / 0.15), hsl(var(--primary) / 0.04))',
                  border: '1px solid hsl(var(--primary) / 0.4)',
                  boxShadow: '0 4px 16px -4px hsl(var(--primary) / 0.3)',
                }}
              >
                <span
                  className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold text-white"
                  style={{ background: 'hsl(var(--primary))', boxShadow: '0 0 8px hsl(var(--primary) / 0.6)' }}
                >1</span>
                <span className="text-[12px] font-semibold text-foreground">Chart 1</span>
                <span className="text-[10px] text-foreground/55 truncate w-full">{pane1.symbol}</span>
              </button>
              <button
                onClick={() => triggerPane(2)}
                className="group relative flex flex-col items-start gap-1 p-3 rounded-xl text-left transition-all active:scale-[0.97] hover:scale-[1.02]"
                style={{
                  background: 'linear-gradient(135deg, hsl(280 80% 60% / 0.15), hsl(280 80% 60% / 0.04))',
                  border: '1px solid hsl(280 80% 60% / 0.4)',
                  boxShadow: '0 4px 16px -4px hsl(280 80% 60% / 0.3)',
                }}
              >
                <span
                  className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold text-white"
                  style={{ background: 'hsl(280 80% 60%)', boxShadow: '0 0 8px hsl(280 80% 60% / 0.6)' }}
                >2</span>
                <span className="text-[12px] font-semibold text-foreground">Chart 2</span>
                <span className="text-[10px] text-foreground/55 truncate w-full">{pane2.symbol}</span>
              </button>
            </div>
          </div>
          <style>{`
            @keyframes explain-pick-fade { from { opacity: 0; } to { opacity: 1; } }
            @keyframes explain-pick-pop {
              from { opacity: 0; transform: translate(-50%, -48%) scale(0.96); }
              to { opacity: 1; transform: translate(-50%, -50%) scale(1); }
            }
          `}</style>
        </>,
        document.body
      )}
    </>
  );
}
