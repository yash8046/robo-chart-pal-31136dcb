import { useEffect, useRef, useState } from 'react';
import { Copy, Trash2, X, Lock, Unlock, Eye, EyeOff, Droplet, Pencil, Star } from 'lucide-react';

const PALETTE = [
  '#22c55e', '#10b981', '#06b6d4', '#3b82f6', '#8b5cf6',
  '#ec4899', '#ef4444', '#f59e0b', '#eab308', '#ffffff',
];
const LINE_WIDTHS = [1, 1.5, 2, 3, 4, 5, 6];
const FAV_KEY = 'drawing_toolbar_favs';

function loadFavs(): string[] {
  try { return JSON.parse(localStorage.getItem(FAV_KEY) || '[]'); } catch { return []; }
}
function saveFavs(favs: string[]) {
  try { localStorage.setItem(FAV_KEY, JSON.stringify(favs)); } catch {}
}

interface DrawingToolbarProps {
  color: string;
  lineWidth: number;
  opacity?: number;
  locked?: boolean;
  visible?: boolean;
  onUpdate?: (updates: Record<string, unknown>) => void;
  onColorChange: (color: string) => void;
  onLineWidthChange: (w: number) => void;
  onDelete: () => void;
  onClone: () => void;
  onClose: () => void;
  /** Only for drawings with a text. */
  onEditText?: () => void;
  style?: React.CSSProperties;
}

type Panel = null | 'color' | 'width' | 'opacity';

export default function DrawingToolbar({
  color, lineWidth, opacity = 1, locked = false, visible = true,
  onUpdate, onColorChange, onLineWidthChange,
  onDelete, onClone, onClose, onEditText, style,
}: DrawingToolbarProps) {
  const [panel, setPanel] = useState<Panel>(null);
  const [favs, setFavs] = useState<string[]>(() => loadFavs());
  const rootRef = useRef<HTMLDivElement>(null);

  // Close panels on outside tap
  useEffect(() => {
    if (!panel) return;
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setPanel(null);
      }
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [panel]);

  const update = (patch: Record<string, unknown>) => onUpdate?.(patch);

  const toggleFav = (c: string) => {
    setFavs(prev => {
      const next = prev.includes(c) ? prev.filter(x => x !== c) : [...prev, c].slice(-6);
      saveFavs(next);
      return next;
    });
  };

  return (
    <div
      ref={rootRef}
      className="relative animate-in fade-in slide-in-from-bottom-2 duration-200"
      style={style}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* === POPOVER PANELS (rendered above toolbar, outside scroll area) === */}
      {panel === 'color' && (
        <FloatPanel anchor="left">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-semibold tracking-wider text-foreground/60 uppercase">Color</span>
            <button
              onClick={() => toggleFav(color)}
              className="flex items-center gap-1 text-[10px] text-foreground/60 hover:text-[#22c55e] transition-colors"
              title={favs.includes(color) ? 'Unpin color' : 'Pin to favorites'}
            >
              <Star className="w-3 h-3" fill={favs.includes(color) ? '#22c55e' : 'none'} />
            </button>
          </div>
          <div className="grid grid-cols-5 gap-2">
            {PALETTE.map(c => (
              <Swatch key={c} c={c} active={c === color} onClick={() => { onColorChange(c); }} />
            ))}
          </div>
          {favs.length > 0 && (
            <>
              <div className="text-[10px] font-semibold tracking-wider text-foreground/60 uppercase mt-3 mb-2">Favorites</div>
              <div className="grid grid-cols-6 gap-2">
                {favs.map(c => (
                  <Swatch key={c} c={c} active={c === color} onClick={() => onColorChange(c)} small />
                ))}
              </div>
            </>
          )}
        </FloatPanel>
      )}

      {panel === 'width' && (
        <FloatPanel anchor="center">
          <div className="text-[10px] font-semibold tracking-wider text-foreground/60 uppercase mb-2">
            Thickness · {lineWidth}px
          </div>
          <div className="flex items-center gap-1.5">
            {LINE_WIDTHS.map(w => (
              <button aria-label={`Line width ${w}`}
                key={w}
                onClick={() => onLineWidthChange(w)}
                className={[
                  'flex-1 h-9 rounded-md flex items-center justify-center transition-all active:scale-95',
                  w === lineWidth
                    ? 'bg-[#22c55e]/15 ring-1 ring-[#22c55e]/60'
                    : 'hover:bg-foreground/10',
                ].join(' ')}
              >
                <div
                  className="rounded-full"
                  style={{
                    width: 22,
                    height: Math.max(1.5, w),
                    background: w === lineWidth ? '#22c55e' : 'hsl(var(--foreground) / 0.7)',
                  }}
                />
              </button>
            ))}
          </div>
        </FloatPanel>
      )}

      {panel === 'opacity' && (
        <FloatPanel anchor="center">
          <div className="text-[10px] font-semibold tracking-wider text-foreground/60 uppercase mb-2">
            Opacity · {Math.round(opacity * 100)}%
          </div>
          <div className="flex items-center gap-3">
            <Droplet className="w-3.5 h-3.5 text-foreground/50" />
            <input aria-label="Opacity"
              type="range"
              min={5} max={100} step={5}
              value={Math.round(opacity * 100)}
              onChange={(e) => update({ opacity: Number(e.target.value) / 100 })}
              className="flex-1 accent-[#22c55e] h-1"
              style={{ accentColor: '#22c55e' }}
            />
            <span className="text-[11px] font-mono text-foreground/70 w-9 text-right">{Math.round(opacity * 100)}%</span>
          </div>
        </FloatPanel>
      )}

      {/* === MAIN TOOLBAR === */}
      <div
        className="flex items-center gap-0.5 overflow-x-auto px-1.5 py-1.5 rounded-2xl scrollbar-none"
        style={{
          background: 'linear-gradient(180deg, hsl(var(--card-bg) / 0.92), hsl(var(--background) / 0.95))',
          backdropFilter: 'blur(20px) saturate(160%)',
          WebkitBackdropFilter: 'blur(20px) saturate(160%)',
          border: '1px solid hsl(var(--border-color))',
          boxShadow: '0 8px 32px -8px hsl(var(--foreground) / 0.18), 0 0 0 0.5px hsl(var(--background) / 0.4) inset, 0 0 24px -10px hsl(142 76% 45% / 0.18)',
          maxWidth: '100%',
        }}
      >
        {onEditText && <IconBtn onClick={onEditText} title="Change the text"><Pencil className="w-4 h-4" /></IconBtn>}

        {/* Color */}
        <button
          onClick={() => setPanel(panel === 'color' ? null : 'color')}
          title="Color"
          className={`relative w-9 h-9 rounded-lg flex items-center justify-center shrink-0 transition-all active:scale-90 ${panel === 'color' ? 'bg-foreground/10' : 'hover:bg-foreground/10'}`}
        >
          <div
            className="w-5 h-5 rounded-full ring-2 ring-foreground/15"
            style={{
              background: color,
              boxShadow: `0 0 10px -2px ${color}90`,
            }}
          />
        </button>

        {/* Thickness */}
        <button
          onClick={() => setPanel(panel === 'width' ? null : 'width')}
          title="Thickness"
          className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 transition-all active:scale-90 ${panel === 'width' ? 'bg-foreground/10 text-foreground' : 'text-foreground/70 hover:text-foreground hover:bg-foreground/10'}`}
        >
          <div className="rounded-full bg-current" style={{ width: 16, height: Math.max(1.5, Math.min(lineWidth, 5)) }} />
        </button>

        {/* Opacity */}
        <IconBtn onClick={() => setPanel(panel === 'opacity' ? null : 'opacity')} active={panel === 'opacity'} title="Opacity">
          <Droplet className="w-4 h-4" />
        </IconBtn>

        <Sep />

        {/* Lock */}
        <IconBtn
          onClick={() => update({ locked: !locked })}
          active={locked}
          title={locked ? 'Unlock' : 'Lock'}
        >
          {locked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
        </IconBtn>

        {/* Visibility */}
        <IconBtn
          onClick={() => update({ visible: visible === false ? true : false })}
          active={visible === false}
          title={visible === false ? 'Show' : 'Hide'}
        >
          {visible === false ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </IconBtn>

        {/* Clone */}
        <IconBtn onClick={onClone} title="Duplicate">
          <Copy className="w-4 h-4" />
        </IconBtn>

        {/* Delete */}
        <IconBtn onClick={onDelete} title="Delete" danger>
          <Trash2 className="w-4 h-4" />
        </IconBtn>

        <Sep />

        {/* Close */}
        <IconBtn onClick={onClose} title="Close">
          <X className="w-4 h-4" />
        </IconBtn>
      </div>
    </div>
  );
}

/* ---------- subcomponents ---------- */

function FloatPanel({
  children, anchor = 'center',
}: { children: React.ReactNode; anchor?: 'left' | 'center' | 'right' }) {
  const pos =
    anchor === 'left' ? 'left-0' :
    anchor === 'right' ? 'right-0' :
    'left-1/2 -translate-x-1/2';
  return (
    <div
      className={`absolute bottom-full mb-2 ${pos} z-[70] animate-in fade-in zoom-in-95 slide-in-from-bottom-1 duration-150`}
      style={{
        minWidth: 220,
        padding: 12,
        borderRadius: 14,
        background: 'linear-gradient(180deg, hsl(var(--card-bg) / 0.97), hsl(var(--background) / 0.99))',
        backdropFilter: 'blur(24px) saturate(160%)',
        WebkitBackdropFilter: 'blur(24px) saturate(160%)',
        border: '1px solid hsl(var(--border-color))',
        boxShadow: '0 14px 40px -10px hsl(var(--foreground) / 0.22), 0 0 0 0.5px hsl(var(--background) / 0.4) inset',
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {children}
    </div>
  );
}

function Swatch({
  c, active, onClick, small,
}: { c: string; active: boolean; onClick: () => void; small?: boolean }) {
  const size = small ? 24 : 30;
  return (
    <button
      onClick={onClick}
      className="relative rounded-full transition-transform active:scale-90 hover:scale-110"
      style={{ width: size, height: size }}
      aria-label={`Color ${c}`}
    >
      <div
        className="w-full h-full rounded-full"
        style={{
          background: c,
          boxShadow: active
            ? `0 0 0 2px hsl(var(--background)), 0 0 0 4px ${c}, 0 0 14px -2px ${c}`
            : `0 0 0 1px hsl(var(--border-color))`,
        }}
      />
    </button>
  );
}

function IconBtn({
  onClick, active, title, danger, children,
}: {
  onClick: () => void; active?: boolean; title: string; danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      aria-label={title}
      className={[
        'relative w-9 h-9 flex items-center justify-center rounded-lg shrink-0',
        'transition-all duration-150 active:scale-90',
        active
          ? 'text-[#22c55e] bg-[#22c55e]/12 shadow-[0_0_12px_-2px_#22c55e80]'
          : danger
          ? 'text-loss/90 hover:text-loss hover:bg-loss/10'
          : 'text-foreground/70 hover:text-foreground hover:bg-foreground/10',
      ].join(' ')}
    >
      {children}
    </button>
  );
}

function Sep() {
  return <div className="w-px h-5 bg-foreground/10 mx-0.5 shrink-0" />;
}
