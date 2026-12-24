// Smart Drawings + Bar Replay control panel.
// One sleek bottom-sheet that hosts: anchored VWAP toggle, auto S/R toggle,
// auto trendlines toggle, auto fib toggle, and a bar-replay slider with
// play/pause/step. Owns no state — pure controlled component.

import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  X, TrendingUp, Activity, GitBranch, Sparkles, Play, Pause,
  SkipBack, SkipForward, RotateCcw,
} from 'lucide-react';

export interface SmartToggles {
  vwap: boolean;
  sr: boolean;
  trendlines: boolean;
  fib: boolean;
}

export interface BarReplayState {
  enabled: boolean;
  index: number;     // last visible bar index (inclusive)
  total: number;     // total bars available
  playing: boolean;
  speed: number;     // bars/sec
}

interface Props {
  open: boolean;
  onClose: () => void;
  toggles: SmartToggles;
  onToggle: (key: keyof SmartToggles) => void;
  replay: BarReplayState;
  onReplayChange: (patch: Partial<Omit<BarReplayState, 'total'>>) => void;
  /** Symbol of the chart this panel will mutate (e.g. "RELIANCE" or "BTCUSDT"). */
  targetSymbol?: string;
  /** Which pane this targets when split-screen is active. Omit/undefined for single-pane. */
  paneLabel?: 'Main chart' | 'Compare pane' | string;
}

const ROWS: { key: keyof SmartToggles; label: string; desc: string; icon: any; tint: string }[] = [
  { key: 'vwap',       label: 'Anchored VWAP',  desc: 'Volume-weighted from first visible bar',     icon: Activity,   tint: '195 85% 55%' },
  { key: 'sr',         label: 'Auto S/R',       desc: 'Clustered swing levels (support & resist.)', icon: TrendingUp, tint: '142 70% 45%' },
  { key: 'trendlines', label: 'Auto Trendlines',desc: 'Lines through last two swing pivots',         icon: GitBranch,  tint: '38 92% 55%'  },
  { key: 'fib',        label: 'Auto Fibonacci', desc: 'Retracement from recent swing range',         icon: Sparkles,   tint: '280 70% 60%' },
];

export default function ChartSmartPanel({
  open, onClose, toggles, onToggle, replay, onReplayChange, targetSymbol, paneLabel,
}: Props) {
  // Auto-play tick — advance one bar at `speed` Hz.
  const rafRef = useRef<number | null>(null);
  const lastTickRef = useRef<number>(0);
  useEffect(() => {
    if (!replay.enabled || !replay.playing) return;
    const interval = 1000 / Math.max(0.1, replay.speed);
    const tick = (now: number) => {
      if (now - lastTickRef.current >= interval) {
        lastTickRef.current = now;
        if (replay.index >= replay.total - 1) {
          onReplayChange({ playing: false });
          return;
        }
        onReplayChange({ index: Math.min(replay.total - 1, replay.index + 1) });
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); };
  }, [replay.enabled, replay.playing, replay.index, replay.total, replay.speed, onReplayChange]);

  if (!open || typeof document === 'undefined') return null;

  const pct = replay.total > 0 ? (replay.index / Math.max(1, replay.total - 1)) * 100 : 100;

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div className="absolute inset-0 bg-background/40 backdrop-blur-[6px]" style={{ animation: 'glass-fade-in 200ms ease-out' }} />
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl overflow-hidden flex flex-col max-h-[88dvh]"
        style={{
          background: 'hsl(var(--card-bg) / 0.96)',
          backdropFilter: 'blur(24px) saturate(140%)',
          WebkitBackdropFilter: 'blur(24px) saturate(140%)',
          border: '1px solid hsl(var(--border-color))',
          boxShadow: '0 -8px 40px -8px hsl(var(--primary) / 0.22), inset 0 1px 0 hsl(0 0% 100% / 0.06)',
          animation: 'glass-slide-up 280ms cubic-bezier(0.16, 1, 0.3, 1)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border/30 flex-shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0"
              style={{ background: 'linear-gradient(135deg, hsl(var(--primary) / 0.25), hsl(280 70% 60% / 0.2))' }}>
              <Sparkles className="w-4 h-4 text-primary" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-foreground">Smart Tools</h2>
              <p className="text-[10px] text-muted-foreground">Auto drawings · Bar replay</p>
            </div>
          </div>
          <button aria-label="Close" onClick={onClose} className="p-2 rounded-lg hover:bg-accent/50 text-muted-foreground hover:text-foreground flex-shrink-0">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Target chip — shows which chart this panel will mutate when split-screen is active */}
        {paneLabel && (
          <div className="px-4 pt-3 pb-1 flex-shrink-0">
            <div
              className="flex items-center gap-2 rounded-xl px-3 py-2"
              style={{
                background: 'linear-gradient(135deg, hsl(280 85% 60% / 0.14) 0%, hsl(var(--primary) / 0.10) 100%)',
                border: '1px solid hsl(280 85% 60% / 0.32)',
                boxShadow: 'inset 0 1px 0 hsl(0 0% 100% / 0.04)',
              }}
            >
              <span
                className="w-6 h-6 rounded-md flex items-center justify-center flex-shrink-0"
                style={{ background: 'hsl(280 85% 60% / 0.22)', color: 'hsl(280 90% 80%)' }}
              >
                <Sparkles className="w-3 h-3" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground/80">
                  Applying to
                </div>
                <div className="text-[12px] font-semibold text-foreground truncate">
                  {paneLabel}{targetSymbol ? <span className="text-foreground/60"> · {targetSymbol}</span> : null}
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="overflow-y-auto flex-1">
          {/* Auto-drawing toggles */}
          <div className="px-3 pt-3 pb-2">
            <p className="px-1 pb-2 text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground/80">
              Auto drawings
            </p>
            <div className="flex flex-col gap-1.5">
              {ROWS.map((r) => {
                const active = toggles[r.key];
                const Icon = r.icon;
                return (
                  <button
                    key={r.key}
                    onClick={() => onToggle(r.key)}
                    className="group flex items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-all active:scale-[0.98]"
                    style={{
                      background: active
                        ? `linear-gradient(135deg, hsl(${r.tint} / 0.18), hsl(${r.tint} / 0.06))`
                        : 'hsl(var(--accent) / 0.25)',
                      border: `1px solid ${active ? `hsl(${r.tint} / 0.55)` : 'hsl(var(--border-color) / 0.6)'}`,
                      boxShadow: active ? `0 6px 20px -10px hsl(${r.tint} / 0.55)` : 'none',
                    }}
                  >
                    <span
                      className="w-9 h-9 flex items-center justify-center rounded-lg flex-shrink-0"
                      style={{
                        background: active
                          ? `linear-gradient(135deg, hsl(${r.tint}), hsl(${r.tint} / 0.7))`
                          : 'hsl(var(--accent) / 0.6)',
                        color: active ? 'white' : 'hsl(var(--muted-foreground))',
                      }}
                    >
                      <Icon className="w-4 h-4" />
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="text-[12.5px] font-semibold text-foreground">{r.label}</div>
                      <div className="text-[10.5px] text-muted-foreground truncate">{r.desc}</div>
                    </div>
                    <div
                      className="relative h-5 w-9 rounded-full transition-colors flex-shrink-0"
                      style={{ background: active ? `hsl(${r.tint})` : 'hsl(var(--muted) / 0.35)' }}
                    >
                      <span
                        className="absolute top-0.5 h-4 w-4 rounded-full bg-white transition-transform shadow"
                        style={{ left: 2, transform: active ? 'translateX(16px)' : 'translateX(0)' }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Bar replay */}
          <div className="px-3 pt-2 pb-4">
            <div className="px-1 pb-2 flex items-center justify-between">
              <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground/80">
                Bar replay
              </p>
              <button
                role="switch"
                aria-checked={replay.enabled}
                aria-label="Toggle bar replay"
                onClick={() => {
                  const turningOn = !replay.enabled;
                  // Start from bar 0 and auto-play when turning replay on; pause when turning off.
                  onReplayChange(
                    turningOn
                      ? { enabled: true, playing: true, index: 0 }
                      : { enabled: false, playing: false }
                  );
                }}
                className="relative h-6 w-11 rounded-full transition-colors flex-shrink-0"
                style={{
                  background: replay.enabled
                    ? 'linear-gradient(135deg, hsl(var(--primary)), hsl(205 78% 47%))'
                    : 'hsl(var(--muted) / 0.35)',
                  border: `1px solid ${replay.enabled ? 'hsl(var(--primary) / 0.55)' : 'hsl(var(--border-color))'}`,
                  boxShadow: replay.enabled ? '0 4px 14px -6px hsl(var(--primary) / 0.55)' : 'none',
                }}
              >
                <span
                  className="absolute top-0.5 h-[18px] w-[18px] rounded-full bg-white shadow transition-transform"
                  style={{ left: 2, transform: replay.enabled ? 'translateX(20px)' : 'translateX(0)' }}
                />
              </button>
            </div>

            <div
              className="rounded-xl p-3"
              style={{
                background: 'hsl(var(--accent) / 0.25)',
                border: '1px solid hsl(var(--border-color) / 0.6)',
                opacity: replay.enabled ? 1 : 0.5,
                pointerEvents: replay.enabled ? 'auto' : 'none',
              }}
            >
              {/* Progress */}
              <div className="flex items-center justify-between text-[10.5px] font-mono text-muted-foreground mb-2">
                <span>Bar {replay.index + 1} / {replay.total}</span>
                <span>{pct.toFixed(0)}%</span>
              </div>
              <input aria-label="Replay position"
                type="range"
                min={0}
                max={Math.max(0, replay.total - 1)}
                value={replay.index}
                onChange={(e) => onReplayChange({ index: Number(e.target.value) })}
                className="w-full accent-primary"
              />

              {/* Transport */}
              <div className="mt-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <TransportBtn label="Reset" onClick={() => onReplayChange({ index: 0, playing: false })}>
                    <RotateCcw className="w-3.5 h-3.5" />
                  </TransportBtn>
                  <TransportBtn label="-1" onClick={() => onReplayChange({ index: Math.max(0, replay.index - 1), playing: false })}>
                    <SkipBack className="w-3.5 h-3.5" />
                  </TransportBtn>
                  <TransportBtn
                    label={replay.playing ? 'Pause' : 'Play'}
                    primary
                    onClick={() => onReplayChange({ playing: !replay.playing })}
                  >
                    {replay.playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                  </TransportBtn>
                  <TransportBtn label="+1" onClick={() => onReplayChange({ index: Math.min(replay.total - 1, replay.index + 1), playing: false })}>
                    <SkipForward className="w-3.5 h-3.5" />
                  </TransportBtn>
                </div>

                {/* Speed */}
                <div className="flex items-center gap-1">
                  {[1, 2, 4, 10].map((s) => (
                    <button
                      key={s}
                      onClick={() => onReplayChange({ speed: s })}
                      className="text-[10px] font-bold px-2 py-1 rounded-md transition-colors"
                      style={{
                        background: replay.speed === s ? 'hsl(var(--primary) / 0.22)' : 'transparent',
                        color: replay.speed === s ? 'hsl(var(--primary))' : 'hsl(var(--muted-foreground))',
                        border: `1px solid ${replay.speed === s ? 'hsl(var(--primary) / 0.4)' : 'transparent'}`,
                      }}
                    >{s}×</button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function TransportBtn({
  children, onClick, label, primary,
}: { children: React.ReactNode; onClick: () => void; label: string; primary?: boolean }) {
  return (
    <button
      onClick={onClick}
      title={label}
      aria-label={label}
      className="rounded-lg flex items-center justify-center transition-transform active:scale-90"
      style={{
        width: primary ? 36 : 30,
        height: primary ? 36 : 30,
        background: primary
          ? 'linear-gradient(135deg, hsl(var(--primary)), hsl(205 78% 47%))'
          : 'hsl(var(--accent) / 0.5)',
        color: primary ? 'white' : 'hsl(var(--foreground))',
        boxShadow: primary ? '0 4px 14px -4px hsl(var(--primary) / 0.55)' : 'none',
        border: primary ? '1px solid hsl(var(--primary) / 0.5)' : '1px solid hsl(var(--border-color) / 0.6)',
      }}
    >
      {children}
    </button>
  );
}
