import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { categories, type DrawingMode } from '@/components/ChartDrawingTools';
import { usePinnedTools } from '@/hooks/usePinnedTools';
import { useReorderDrag } from '@/hooks/useReorderDrag';

interface PinnedQuickToolbarProps {
  pinnedTools: DrawingMode[];
  activeMode: DrawingMode;
  onSelect: (mode: DrawingMode) => void;
  onUnpin?: (mode: DrawingMode) => void;
  /** Bottom offset (px) — pushed above bottom dock when present. Default 12. */
  bottomOffset?: number;
}

const MAX_VISIBLE = 5;

/**
 * Floating circular pinned tools, bottom-right of chart.
 * Long-press any circle to drag and reorder.
 */
export default function PinnedQuickToolbar({
  pinnedTools,
  activeMode,
  onSelect,
  onUnpin,
  bottomOffset = 12,
}: PinnedQuickToolbarProps) {
  const allTools = new Map<DrawingMode, { icon: any; label: string }>();
  for (const cat of categories) {
    for (const t of cat.tools) allTools.set(t.mode, { icon: t.icon, label: t.label });
  }

  const visible = pinnedTools.slice(0, MAX_VISIBLE);
  const hasActive = activeMode !== 'none';
  const { reorderPinned } = usePinnedTools();
  const reorder = useReorderDrag(visible.length, reorderPinned, 'pinned-float');

  // In landscape on phones the dock sits flush at viewport bottom (56px tall),
  // so lift the pinned toolbar above it to avoid overlap.
  const [isLandscapeSmall, setIsLandscapeSmall] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(orientation: landscape) and (max-height: 500px)');
    const update = () => setIsLandscapeSmall(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  const effectiveBottom = isLandscapeSmall ? 56 + bottomOffset : bottomOffset;
  const [isFullscreen, setIsFullscreen] = useState(false);
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const update = () => setIsFullscreen(document.body.classList.contains('charts-fullscreen'));
    const mo = new MutationObserver(update);
    mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    update();
    return () => mo.disconnect();
  }, []);

  if (isLandscapeSmall && !isFullscreen) return null;

  return (
    <div
      className="absolute right-3 z-30 flex flex-col items-end gap-1.5 pointer-events-none"
      style={{ bottom: effectiveBottom, paddingRight: 'env(safe-area-inset-right, 0px)' }}
    >
      {/* Cancel-active mini button (only when a tool is active) */}
      {hasActive && (
        <button
          onClick={() => onSelect('none')}
          className="pointer-events-auto w-8 h-8 rounded-full flex items-center justify-center text-white shadow-lg active:scale-90 transition-transform"
          style={{
            background: 'linear-gradient(135deg, #ef4444, #b91c1c)',
            border: '1px solid rgba(255,255,255,0.15)',
          }}
          title="Exit drawing"
          aria-label="Exit drawing mode"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}

      {visible.map((mode, idx) => {
        const meta = allTools.get(mode);
        if (!meta) return null;
        const Icon = meta.icon;
        const active = activeMode === mode;
        const isOver = reorder.isDragOver(idx);
        const isMe = reorder.isBeingDragged(idx);
        const dragProps = reorder.itemProps(idx);
        return (
          <button
            key={mode}
            {...dragProps}
            onClick={() => {
              if (reorder.isDragging) return;
              onSelect(active ? 'none' : mode);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              if (!reorder.isDragging) onUnpin?.(mode);
            }}
            className="pointer-events-auto w-9 h-9 rounded-full flex items-center justify-center active:scale-90"
            style={{
              background: active
                ? 'linear-gradient(135deg, #22d3ee, #3b82f6)'
                : isOver ? 'rgba(34, 211, 238, 0.55)' : 'rgba(15, 21, 37, 0.78)',
              border: isOver ? '1px dashed rgba(34, 211, 238, 0.95)' : '1px solid rgba(255,255,255,0.08)',
              backdropFilter: 'blur(10px)',
              WebkitBackdropFilter: 'blur(10px)',
              boxShadow: active
                ? '0 4px 14px rgba(34, 211, 238, 0.35)'
                : '0 2px 8px rgba(0, 0, 0, 0.35)',
              color: active ? 'white' : 'rgba(220, 230, 245, 0.85)',
              opacity: !isMe && reorder.isDragging ? 0.55 : 1,
              ...reorder.dragStyle(idx),
            }}
            title={visible.length > 1 ? `${meta.label} — long-press to drag, right-click to unpin` : meta.label}
            aria-label={meta.label}
          >
            <Icon className="w-4 h-4" />
          </button>
        );
      })}
    </div>
  );
}
