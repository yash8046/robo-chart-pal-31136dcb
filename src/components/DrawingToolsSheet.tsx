import { useState, useRef, useCallback, useEffect } from 'react';
import {
  ChevronLeft, Search, X, Clock, Star, Pin,
} from 'lucide-react';
import { categories, type DrawingMode } from '@/components/ChartDrawingTools';
import { haptics } from '@/lib/haptics';

/* ── Recently-used tools (localStorage) ── */
const RECENTS_KEY = 'algoinsight_recent_tools';
const MAX_RECENTS = 6;

function getRecents(): DrawingMode[] {
  try {
    return JSON.parse(localStorage.getItem(RECENTS_KEY) || '[]') as DrawingMode[];
  } catch { return []; }
}
function pushRecent(mode: DrawingMode) {
  const prev = getRecents().filter(m => m !== mode);
  const next = [mode, ...prev].slice(0, MAX_RECENTS);
  try { localStorage.setItem(RECENTS_KEY, JSON.stringify(next)); } catch {}
}

/* ── Last-used tool (auto-reopen) ── */
const LAST_TOOL_KEY = 'algoinsight_last_draw_tool';
function getLastTool(): DrawingMode | null {
  try { return (localStorage.getItem(LAST_TOOL_KEY) as DrawingMode) || null; } catch { return null; }
}
function setLastTool(mode: DrawingMode) {
  try { localStorage.setItem(LAST_TOOL_KEY, mode); } catch {}
}

/* ── Props ── */
interface DrawingToolsSheetProps {
  drawingMode: DrawingMode;
  setDrawingMode: (m: DrawingMode) => void;
  onClose: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  isPinned: (m: DrawingMode) => boolean;
  togglePin: (m: DrawingMode) => void;
}

export default function DrawingToolsSheet({
  drawingMode, setDrawingMode, onClose,
  onUndo, onRedo, canUndo, canRedo,
  isPinned, togglePin,
}: DrawingToolsSheetProps) {
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [slideDir, setSlideDir] = useState<'right' | 'left'>('right');
  const containerRef = useRef<HTMLDivElement>(null);

  // Swipe-back gesture
  const touchStartX = useRef<number | null>(null);
  const onTouchStart = useCallback((e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
  }, []);
  const onTouchEnd = useCallback((e: React.TouchEvent) => {
    if (touchStartX.current === null || !activeCategory) return;
    const dx = e.changedTouches[0].clientX - touchStartX.current;
    if (dx > 60) { // swipe right → go back
      setSlideDir('left');
      setTimeout(() => setActiveCategory(null), 10);
    }
    touchStartX.current = null;
  }, [activeCategory]);

  const selectTool = useCallback((mode: DrawingMode) => {
    setDrawingMode(mode);
    pushRecent(mode);
    setLastTool(mode);
    haptics.light();
    onClose();
  }, [setDrawingMode, onClose]);

  const openCategory = useCallback((name: string) => {
    setSlideDir('right');
    setSearch('');
    setTimeout(() => setActiveCategory(name), 10);
    haptics.light();
  }, []);

  const goBack = useCallback(() => {
    setSlideDir('left');
    setSearch('');
    setTimeout(() => setActiveCategory(null), 10);
  }, []);

  const recents = getRecents();

  // Get active category tools
  const activeCat = categories.find(c => c.name === activeCategory);
  const filteredTools = activeCat?.tools.filter(t =>
    !search || t.label.toLowerCase().includes(search.toLowerCase())
  ) || [];

  return (
    <div
      ref={containerRef}
      className="flex flex-col h-full overflow-hidden"
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      {/* Quick actions row */}
      <div className="flex items-center gap-2 px-2 pb-2 mb-1 border-b border-white/5 flex-shrink-0">
        <button
          onClick={() => { setDrawingMode('none'); onClose(); }}
          className={`flex-1 px-3 py-2 rounded-lg text-xs font-semibold transition-all active:scale-95 ${
            drawingMode === 'none' ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:text-foreground hover:bg-white/5'
          }`}
        >
          Select
        </button>
        <button onClick={onUndo} disabled={!canUndo}
          className="px-3 py-2 rounded-lg text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-white/5 active:scale-95 disabled:opacity-30">
          Undo
        </button>
        <button onClick={onRedo} disabled={!canRedo}
          className="px-3 py-2 rounded-lg text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-white/5 active:scale-95 disabled:opacity-30">
          Redo
        </button>
      </div>

      {/* Content area with slide animation */}
      <div className="flex-1 overflow-hidden relative">
        {/* Level 1: Categories */}
        <div
          className="absolute inset-0 overflow-y-auto overscroll-contain scrollbar-thin px-2 pb-4 transition-all duration-250 ease-out"
          style={{
            transform: activeCategory ? 'translateX(-100%)' : 'translateX(0)',
            opacity: activeCategory ? 0 : 1,
            pointerEvents: activeCategory ? 'none' : 'auto',
            WebkitOverflowScrolling: 'touch' as any,
          }}
        >
          {/* Recently used */}
          {recents.length > 0 && (
            <div className="mb-3">
              <div className="flex items-center gap-1.5 px-1 py-1.5">
                <Clock className="w-3 h-3 text-muted-foreground/50" />
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/50">Recent</span>
              </div>
              <div className="flex gap-1.5 overflow-x-auto scrollbar-thin pb-1">
                {recents.map(mode => {
                  const tool = categories.flatMap(c => c.tools).find(t => t.mode === mode);
                  if (!tool) return null;
                  const ToolIcon = tool.icon;
                  const active = drawingMode === mode;
                  return (
                    <button
                      key={mode}
                      onClick={() => selectTool(mode)}
                      className={`flex flex-col items-center gap-1 px-3 py-2 rounded-xl text-[10px] font-medium transition-all active:scale-95 flex-shrink-0 min-w-[64px] ${
                        active
                          ? 'bg-primary/15 text-primary border border-primary/25'
                          : 'text-foreground/70 hover:bg-white/5 border border-white/[0.04]'
                      }`}
                      style={{
                        background: active ? 'rgba(34, 211, 238, 0.08)' : 'rgba(255,255,255,0.02)',
                      }}
                    >
                      <ToolIcon className="w-4 h-4" />
                      <span className="truncate max-w-[56px]">{tool.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Category cards */}
          <div className="grid grid-cols-2 gap-2">
            {categories.map(cat => {
              const CatIcon = cat.icon;
              const hasActive = cat.tools.some(t => t.mode === drawingMode);
              return (
                <button
                  key={cat.name}
                  onClick={() => openCategory(cat.name)}
                  className="group relative flex flex-col items-center justify-center gap-2 px-3 py-4 rounded-2xl transition-all duration-200 active:scale-[0.96] border"
                  style={{
                    background: hasActive
                      ? 'rgba(34, 211, 238, 0.08)'
                      : 'rgba(255,255,255,0.025)',
                    borderColor: hasActive
                      ? 'rgba(34, 211, 238, 0.2)'
                      : 'rgba(255,255,255,0.06)',
                    boxShadow: hasActive
                      ? '0 0 20px -6px rgba(34, 211, 238, 0.15), inset 0 1px 0 rgba(255,255,255,0.04)'
                      : 'inset 0 1px 0 rgba(255,255,255,0.03)',
                  }}
                >
                  <div
                    className="w-9 h-9 rounded-xl flex items-center justify-center transition-colors"
                    style={{
                      background: hasActive
                        ? 'rgba(34, 211, 238, 0.12)'
                        : 'rgba(255,255,255,0.04)',
                    }}
                  >
                    <CatIcon
                      className="w-[18px] h-[18px]"
                      style={{ color: hasActive ? '#22d3ee' : 'rgba(200, 215, 235, 0.7)' }}
                    />
                  </div>
                  <span
                    className="text-[11px] font-semibold tracking-tight"
                    style={{ color: hasActive ? '#22d3ee' : 'rgba(200, 215, 235, 0.85)' }}
                  >
                    {cat.name}
                  </span>
                  <span className="text-[9px] text-muted-foreground/40">
                    {cat.tools.length} tools
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Level 2: Tools within category */}
        <div
          className="absolute inset-0 overflow-y-auto overscroll-contain scrollbar-thin px-2 pb-4 transition-all duration-250 ease-out"
          style={{
            transform: activeCategory ? 'translateX(0)' : 'translateX(100%)',
            opacity: activeCategory ? 1 : 0,
            pointerEvents: activeCategory ? 'auto' : 'none',
            WebkitOverflowScrolling: 'touch' as any,
          }}
        >
          {/* Back + title + search */}
          <div className="flex items-center gap-2 mb-2">
            <button
              onClick={goBack}
              className="w-8 h-8 rounded-xl flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-white/5 active:scale-90 transition-all flex-shrink-0"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <div className="flex-1 min-w-0">
              <h4 className="text-[13px] font-semibold text-foreground truncate">
                {activeCategory}
              </h4>
            </div>
          </div>

          {/* Search within category */}
          {(activeCat?.tools.length || 0) > 4 && (
            <div className="relative mb-2">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground/40" />
              <input
                type="text"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder={`Search ${activeCategory}…`}
                className="w-full h-8 rounded-lg pl-8 pr-7 text-xs bg-white/[0.03] border border-white/[0.06] text-foreground placeholder:text-muted-foreground/30 outline-none focus:border-primary/30 transition-colors"
              />
              {search && (
                <button
                  onClick={() => setSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground/40 hover:text-foreground"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {/* Tool list */}
          <div className="space-y-0.5">
            {filteredTools.map(tool => {
              const ToolIcon = tool.icon;
              const active = drawingMode === tool.mode;
              const pinned = isPinned(tool.mode);
              return (
                <div key={tool.mode} className="flex items-center gap-1">
                  <button
                    onClick={() => selectTool(tool.mode)}
                    className="flex-1 flex items-center gap-3 px-3 py-2.5 rounded-xl text-[12px] font-medium transition-all active:scale-[0.97] border"
                    style={{
                      background: active
                        ? 'rgba(34, 211, 238, 0.08)'
                        : 'rgba(255,255,255,0.015)',
                      borderColor: active
                        ? 'rgba(34, 211, 238, 0.2)'
                        : 'rgba(255,255,255,0.04)',
                      color: active ? '#22d3ee' : 'rgba(200, 215, 235, 0.85)',
                    }}
                  >
                    <div
                      className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0"
                      style={{
                        background: active ? 'rgba(34, 211, 238, 0.12)' : 'rgba(255,255,255,0.04)',
                      }}
                    >
                      <ToolIcon className="w-4 h-4" />
                    </div>
                    <span>{tool.label}</span>
                  </button>
                  <button
                    onClick={() => { togglePin(tool.mode); haptics.light(); }}
                    className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 transition-colors active:scale-90"
                    style={{
                      color: pinned ? '#22d3ee' : 'rgba(150, 165, 190, 0.3)',
                    }}
                    title={pinned ? 'Unpin' : 'Pin to quick access'}
                  >
                    <Pin className="w-3.5 h-3.5" fill={pinned ? 'currentColor' : 'none'} />
                  </button>
                </div>
              );
            })}
            {filteredTools.length === 0 && search && (
              <p className="text-center text-muted-foreground/40 text-xs py-6">No tools match "{search}"</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
