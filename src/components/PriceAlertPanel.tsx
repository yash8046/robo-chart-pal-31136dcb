import { useState } from 'react';
import { Bell, BellRing, Plus, Trash2, X, ChevronDown, TrendingUp, TrendingDown } from 'lucide-react';
import { createPortal } from 'react-dom';
import type { PriceAlert } from '@/hooks/usePriceAlerts';
import { haptics } from '@/lib/haptics';

interface Props {
  alerts: PriceAlert[];
  activeAlerts: PriceAlert[];
  triggeredAlerts: PriceAlert[];
  currentSymbol: string;
  currentPrice: number;
  onAdd: (symbol: string, price: number, condition: 'above' | 'below', message?: string) => void;
  onRemove: (id: string) => void;
  onClearTriggered: () => void;
  onRequestPermission: () => void;
  /** Controlled open state — when provided, internal trigger button is hidden. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Hide the built-in trigger button (use when controlled by external dock). */
  triggerless?: boolean;
}

export default function PriceAlertPanel({
  alerts, activeAlerts, triggeredAlerts,
  currentSymbol, currentPrice,
  onAdd, onRemove, onClearTriggered, onRequestPermission,
  open: openProp,
  onOpenChange,
  triggerless = false,
}: Props) {
  const [openState, setOpenState] = useState(false);
  const open = openProp ?? openState;
  const setOpen = (v: boolean | ((p: boolean) => boolean)) => {
    const next = typeof v === 'function' ? (v as any)(open) : v;
    if (openProp === undefined) setOpenState(next);
    onOpenChange?.(next);
  };
  const [price, setPrice] = useState('');
  const [condition, setCondition] = useState<'above' | 'below'>('above');

  const handleAdd = () => {
    const p = parseFloat(price);
    if (isNaN(p) || p <= 0) return;
    onAdd(currentSymbol, p, condition);
    onRequestPermission();
    haptics.medium();
    setPrice('');
  };

  const hasTriggered = triggeredAlerts.length > 0;

  return (
    <div className="relative">
      {!triggerless && (
        <button
          onClick={() => setOpen(o => !o)}
          className={`flex items-center gap-1 px-2 py-1.5 rounded text-[10px] sm:text-xs font-mono transition-colors min-h-[32px] active:scale-95 ${
            hasTriggered ? 'bg-warning/20 text-warning' : 'text-muted-foreground hover:text-foreground hover:bg-accent'
          }`}
          title="Price Alerts"
        >
          {hasTriggered ? <BellRing className="w-3.5 h-3.5 animate-pulse" /> : <Bell className="w-3.5 h-3.5" />}
          {alerts.length > 0 && (
            <span className="bg-primary/20 text-primary text-[9px] px-1 rounded">{activeAlerts.length}</span>
          )}
          <ChevronDown className={`w-3 h-3 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      )}
      {open && createPortal(
        <>
          {/* Soft backdrop for focus + tap-out close */}
          <div
            className="fixed inset-0 z-[9998] bg-foreground/20 backdrop-blur-[2px] animate-in fade-in duration-150"
            onClick={() => setOpen(false)}
          />
          <div
            className="fixed z-[9999] w-[88vw] max-w-[340px] max-h-[78dvh] overflow-y-auto scrollbar-thin rounded-2xl animate-in fade-in slide-in-from-top-2 duration-200"
            style={{
              top: 'max(env(safe-area-inset-top, 8px), 56px)',
              right: 12,
              background: 'linear-gradient(160deg, hsl(var(--card-bg) / 0.96), hsl(var(--background) / 0.98))',
              backdropFilter: 'blur(24px) saturate(140%)',
              WebkitBackdropFilter: 'blur(24px) saturate(140%)',
              border: '1px solid hsl(var(--border-color))',
              boxShadow:
                '0 20px 60px -10px hsl(var(--foreground) / 0.18), 0 0 0 1px hsl(var(--foreground) / 0.04) inset, 0 1px 0 hsl(var(--background) / 0.55) inset',
            }}
            onClick={e => e.stopPropagation()}
          >
            {/* Header */}
            <div className="sticky top-0 z-10 px-4 pt-3.5 pb-3 flex items-center justify-between"
              style={{
                background: 'linear-gradient(180deg, hsl(var(--card-bg) / 0.98), hsl(var(--card-bg) / 0.72))',
                backdropFilter: 'blur(16px)',
                borderBottom: '1px solid hsl(var(--border-color))',
              }}
            >
              <div className="flex items-center gap-2">
                <div
                  className="w-7 h-7 rounded-full flex items-center justify-center"
                  style={{
                    background: 'linear-gradient(135deg, hsl(172 66% 50% / 0.25), hsl(172 66% 50% / 0.05))',
                    border: '1px solid hsl(172 66% 50% / 0.3)',
                  }}
                >
                  {hasTriggered
                    ? <BellRing className="w-3.5 h-3.5 text-warning animate-pulse" />
                    : <Bell className="w-3.5 h-3.5 text-primary" />}
                </div>
                <div>
                  <div className="text-[13px] font-semibold text-foreground tracking-tight">Price Alerts</div>
                  <div className="text-[10px] text-muted-foreground font-mono">
                    {currentSymbol} · {currentPrice.toFixed(2)}
                  </div>
                </div>
              </div>
              <button
                onClick={() => setOpen(false)}
                className="w-7 h-7 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent active:scale-90 transition-all"
                aria-label="Close"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="px-4 pt-3 pb-4 space-y-3">
              {/* Add alert — segmented + input */}
              <div className="space-y-2">
                <div
                  className="grid grid-cols-2 gap-1 p-1 rounded-xl"
                  style={{
                    background: 'hsl(var(--bg-secondary) / 0.72)',
                    border: '1px solid hsl(var(--border-color))',
                  }}
                >
                  <button
                    onClick={() => setCondition('above')}
                    className={`flex items-center justify-center gap-1 py-1.5 rounded-lg text-[11px] font-medium transition-all min-h-[32px] active:scale-95 ${
                      condition === 'above' ? 'text-white shadow-lg' : 'text-muted-foreground'
                    }`}
                    style={condition === 'above' ? {
                      background: 'linear-gradient(135deg, hsl(142 71% 45%), hsl(142 71% 38%))',
                      boxShadow: '0 4px 12px hsl(142 71% 45% / 0.35)',
                    } : {}}
                  >
                    <TrendingUp className="w-3 h-3" /> Above
                  </button>
                  <button
                    onClick={() => setCondition('below')}
                    className={`flex items-center justify-center gap-1 py-1.5 rounded-lg text-[11px] font-medium transition-all min-h-[32px] active:scale-95 ${
                      condition === 'below' ? 'text-white shadow-lg' : 'text-muted-foreground'
                    }`}
                    style={condition === 'below' ? {
                      background: 'linear-gradient(135deg, hsl(0 72% 51%), hsl(0 72% 44%))',
                      boxShadow: '0 4px 12px hsl(0 72% 51% / 0.35)',
                    } : {}}
                  >
                    <TrendingDown className="w-3 h-3" /> Below
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <div className="flex-1 relative">
                    <input
                      type="number"
                      inputMode="decimal"
                      value={price}
                      onChange={e => setPrice(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter') handleAdd(); }}
                      placeholder={currentPrice.toFixed(2)}
                      className="w-full bg-transparent text-foreground text-[13px] font-mono px-3 py-2.5 rounded-xl min-h-[40px] focus:outline-none placeholder:text-muted-foreground/40"
                      style={{
                        background: 'hsl(var(--bg-secondary) / 0.72)',
                        border: '1px solid hsl(var(--border-color))',
                      }}
                    />
                  </div>
                  <button
                    onClick={handleAdd}
                    disabled={!price}
                    className="h-10 w-10 rounded-xl flex items-center justify-center text-white active:scale-90 transition-all disabled:opacity-40 disabled:active:scale-100"
                    style={{
                      background: 'linear-gradient(135deg, hsl(172 66% 50%), hsl(172 66% 40%))',
                      boxShadow: '0 4px 14px hsl(172 66% 50% / 0.4)',
                    }}
                    aria-label="Add alert"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Active alerts */}
              {activeAlerts.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 px-1">
                    <div className="w-1 h-1 rounded-full bg-primary animate-pulse" />
                    <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
                      Active · {activeAlerts.length}
                    </span>
                  </div>
                  {activeAlerts.map(alert => (
                    <div
                      key={alert.id}
                      className="flex items-center justify-between px-3 py-2.5 rounded-xl group transition-all hover:bg-white/[0.03]"
                      style={{
                        background: 'rgba(255,255,255,0.025)',
                        border: '1px solid rgba(255,255,255,0.05)',
                      }}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0"
                          style={{
                            background: alert.condition === 'above'
                              ? 'hsl(142 71% 45% / 0.15)'
                              : 'hsl(0 72% 51% / 0.15)',
                          }}
                        >
                          {alert.condition === 'above'
                            ? <TrendingUp className="w-3.5 h-3.5 text-gain" />
                            : <TrendingDown className="w-3.5 h-3.5 text-loss" />}
                        </div>
                        <div className="min-w-0">
                          <div className={`text-[13px] font-mono font-semibold ${alert.condition === 'above' ? 'text-gain' : 'text-loss'}`}>
                            {alert.price.toFixed(2)}
                          </div>
                          <div className="text-[10px] text-muted-foreground font-mono truncate">
                            {alert.symbol}
                          </div>
                        </div>
                      </div>
                      <button
                        onClick={() => onRemove(alert.id)}
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-muted-foreground hover:text-loss hover:bg-loss/10 active:scale-90 transition-all"
                        aria-label="Remove alert"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Triggered alerts */}
              {triggeredAlerts.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between px-1">
                    <div className="flex items-center gap-1.5">
                      <BellRing className="w-3 h-3 text-warning" />
                      <span className="text-[10px] uppercase tracking-wider text-warning font-semibold">
                        Triggered · {triggeredAlerts.length}
                      </span>
                    </div>
                    <button
                      onClick={onClearTriggered}
                      className="text-[10px] text-muted-foreground hover:text-foreground transition-colors px-2 py-0.5 rounded-md hover:bg-accent"
                    >
                      Clear
                    </button>
                  </div>
                  {triggeredAlerts.map(alert => (
                    <div
                      key={alert.id}
                      className="flex items-center justify-between px-3 py-2.5 rounded-xl"
                      style={{
                        background: 'linear-gradient(135deg, hsl(38 92% 50% / 0.12), hsl(38 92% 50% / 0.04))',
                        border: '1px solid hsl(38 92% 50% / 0.2)',
                      }}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0"
                          style={{ background: 'hsl(38 92% 50% / 0.2)' }}
                        >
                          <BellRing className="w-3.5 h-3.5 text-warning" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[13px] font-mono font-semibold text-warning">
                            {alert.condition === 'above' ? '↑' : '↓'} {alert.price.toFixed(2)}
                          </div>
                          <div className="text-[10px] text-muted-foreground font-mono truncate">
                            {alert.symbol}
                          </div>
                        </div>
                      </div>
                      <button
                        onClick={() => onRemove(alert.id)}
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-muted-foreground hover:text-loss hover:bg-loss/10 active:scale-90 transition-all"
                        aria-label="Dismiss"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {alerts.length === 0 && (
                <div className="text-center py-6 px-2">
                  <div
                    className="w-10 h-10 rounded-full flex items-center justify-center mx-auto mb-2"
                    style={{
                      background: 'rgba(255,255,255,0.03)',
                      border: '1px solid rgba(255,255,255,0.06)',
                    }}
                  >
                    <Bell className="w-4 h-4 text-muted-foreground/60" />
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    No alerts yet. Set a target above.
                  </p>
                </div>
              )}
            </div>
          </div>
        </>,
        document.body
      )}
    </div>
  );
}
