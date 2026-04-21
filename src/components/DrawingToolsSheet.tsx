import { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import { X, Search, Star, Pin } from 'lucide-react';
import { categories, type DrawingMode } from '@/components/ChartDrawingTools';
import { haptics } from '@/lib/haptics';

/* ── Persistence helpers ── */
const RECENTS_KEY = 'algoinsight_recent_tools';
const MAX_RECENTS = 6;
const LAST_TAB_KEY = 'algoinsight_draw_last_tab';

function getRecents(): DrawingMode[] {
  try { return JSON.parse(localStorage.getItem(RECENTS_KEY) || '[]') as DrawingMode[]; } catch { return []; }
}
function pushRecent(mode: DrawingMode) {
  const prev = getRecents().filter(m => m !== mode);
  const next = [mode, ...prev].slice(0, MAX_RECENTS);
  try { localStorage.setItem(RECENTS_KEY, JSON.stringify(next)); } catch {}
}
function getLastTab(): string {
  try { return localStorage.getItem(LAST_TAB_KEY) || 'Favorites'; } catch { return 'Favorites'; }
}
function setLastTab(tab: string) {
  try { localStorage.setItem(LAST_TAB_KEY, tab); } catch {}
}

/* ── Tab definitions ── */
// "Favorites" is virtual (pinned tools), "All" shows everything, rest map to categories
const TAB_NAMES = ['Favorites', 'All', ...categories.map(c => c.name)];
const allTools = categories.flatMap(c => c.tools);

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
  const [activeTab, setActiveTab] = useState(() => getLastTab());
  const [search, setSearch] = useState('');
  const tabsRef = useRef<HTMLDivElement>(null);

  const switchTab = useCallback((tab: string) => {
    setActiveTab(tab);
    setLastTab(tab);
    setSearch('');
    haptics.light();
  }, []);

  const selectTool = useCallback((mode: DrawingMode) => {
    setDrawingMode(mode);
    pushRecent(mode);
    haptics.light();
    onClose();
  }, [setDrawingMode, onClose]);

  // Resolve tools for current tab
  const tabTools = useMemo(() => {
    if (activeTab === 'Favorites') {
      return allTools.filter(t => isPinned(t.mode));
    }
    if (activeTab === 'All') return allTools;
    const cat = categories.find(c => c.name === activeTab);
    return cat?.tools || [];
  }, [activeTab, isPinned]);

  // Apply search filter
  const filteredTools = useMemo(() => {
    if (!search) return tabTools;
    const q = search.toLowerCase();
    return tabTools.filter(t => t.label.toLowerCase().includes(q));
  }, [tabTools, search]);

  // Recently used (shown at top of Favorites / All)
  const recents = useMemo(() => {
    if (activeTab !== 'Favorites' && activeTab !== 'All') return [];
    return getRecents()
      .map(mode => allTools.find(t => t.mode === mode))
      .filter(Boolean) as typeof allTools;
  }, [activeTab]);

  // Scroll active tab into view
  useEffect(() => {
    if (!tabsRef.current) return;
    const active = tabsRef.current.querySelector('[data-active="true"]') as HTMLElement;
    if (active) {
      active.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [activeTab]);

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-4 pt-1 pb-2 flex-shrink-0">
        <h3 className="text-[15px] font-bold text-foreground tracking-tight">Drawings</h3>
        <div className="flex items-center gap-1">
          <button onClick={onUndo} disabled={!canUndo}
            className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-muted-foreground hover:text-foreground disabled:opacity-25 active:scale-95 transition-all">
            Undo
          </button>
          <button onClick={onRedo} disabled={!canRedo}
            className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-muted-foreground hover:text-foreground disabled:opacity-25 active:scale-95 transition-all">
            Redo
          </button>
          <button onClick={onClose}
            className="w-7 h-7 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-white/5 active:scale-90 transition-all ml-1">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Search bar */}
      <div className="px-3 pb-2 flex-shrink-0">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/40" />
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search drawing tools"
            className="w-full h-9 rounded-xl pl-9 pr-3 text-[13px] bg-white/[0.04] border border-white/[0.06] text-foreground placeholder:text-muted-foreground/30 outline-none focus:border-primary/30 transition-colors"
          />
          {search && (
            <button onClick={() => setSearch('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground/40 hover:text-foreground">
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Horizontal tabs */}
      <div ref={tabsRef} className="flex gap-1 px-3 pb-2 overflow-x-auto scrollbar-thin flex-shrink-0"
        style={{ WebkitOverflowScrolling: 'touch' as any }}>
        {TAB_NAMES.map(tab => {
          const isActive = activeTab === tab;
          return (
            <button
              key={tab}
              data-active={isActive}
              onClick={() => switchTab(tab)}
              className="flex-shrink-0 px-3.5 py-1.5 rounded-full text-[11px] font-semibold whitespace-nowrap transition-all duration-150 active:scale-95"
              style={{
                background: isActive ? 'rgba(34, 211, 238, 0.12)' : 'rgba(255,255,255,0.04)',
                color: isActive ? '#22d3ee' : 'rgba(200, 215, 235, 0.55)',
                border: `1px solid ${isActive ? 'rgba(34, 211, 238, 0.25)' : 'rgba(255,255,255,0.06)'}`,
                boxShadow: isActive ? '0 0 12px -3px rgba(34, 211, 238, 0.2)' : 'none',
              }}
            >
              {tab === 'Favorites' && <Star className="w-3 h-3 inline mr-1 -mt-0.5" fill="currentColor" />}
              {tab}
            </button>
          );
        })}
      </div>

      {/* Tool grid */}
      <div className="flex-1 overflow-y-auto overscroll-contain px-3 pb-4 scrollbar-thin"
        style={{ WebkitOverflowScrolling: 'touch' as any }}>

        {/* Recently used strip */}
        {recents.length > 0 && !search && (
          <div className="mb-2">
            <p className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground/40 px-1 mb-1">Recently used</p>
            <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-thin">
              {recents.map(tool => {
                const Icon = tool.icon;
                const active = drawingMode === tool.mode;
                return (
                  <button key={tool.mode} onClick={() => selectTool(tool.mode)}
                    className="flex flex-col items-center gap-1 px-3 py-2 rounded-xl text-[9px] font-medium flex-shrink-0 min-w-[60px] transition-all duration-150 active:scale-95 border"
                    style={{
                      background: active ? 'rgba(34, 211, 238, 0.1)' : 'rgba(255,255,255,0.025)',
                      borderColor: active ? 'rgba(34, 211, 238, 0.2)' : 'rgba(255,255,255,0.04)',
                      color: active ? '#22d3ee' : 'rgba(200,215,235,0.7)',
                    }}>
                    <Icon className="w-3.5 h-3.5" />
                    <span className="truncate max-w-[52px]">{tool.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 3-column grid */}
        <div className="grid grid-cols-3 gap-1.5">
          {filteredTools.map(tool => {
            const Icon = tool.icon;
            const active = drawingMode === tool.mode;
            const pinned = isPinned(tool.mode);
            return (
              <button
                key={tool.mode}
                onClick={() => selectTool(tool.mode)}
                className="relative flex flex-col items-center justify-center gap-1.5 py-3.5 px-1 rounded-2xl transition-all duration-150 active:scale-[0.95] border group"
                style={{
                  background: active
                    ? 'rgba(34, 211, 238, 0.1)'
                    : 'rgba(255,255,255,0.025)',
                  borderColor: active
                    ? 'rgba(34, 211, 238, 0.2)'
                    : 'rgba(255,255,255,0.05)',
                  boxShadow: active
                    ? '0 0 16px -4px rgba(34, 211, 238, 0.15)'
                    : 'none',
                }}
              >
                {/* Pin indicator */}
                <button
                  onClick={(e) => { e.stopPropagation(); togglePin(tool.mode); haptics.light(); }}
                  className="absolute top-1.5 right-1.5 w-5 h-5 rounded-md flex items-center justify-center opacity-0 group-hover:opacity-100 group-active:opacity-100 transition-opacity"
                  style={{
                    opacity: pinned ? 1 : undefined,
                    color: pinned ? '#22d3ee' : 'rgba(150,165,190,0.35)',
                  }}
                >
                  <Pin className="w-2.5 h-2.5" fill={pinned ? 'currentColor' : 'none'} />
                </button>

                <div className="w-8 h-8 rounded-xl flex items-center justify-center"
                  style={{
                    background: active ? 'rgba(34, 211, 238, 0.12)' : 'rgba(255,255,255,0.04)',
                  }}>
                  <Icon className="w-[18px] h-[18px]"
                    style={{ color: active ? '#22d3ee' : 'rgba(200, 215, 235, 0.7)' }} />
                </div>
                <span className="text-[10px] font-medium text-center leading-tight px-0.5"
                  style={{ color: active ? '#22d3ee' : 'rgba(200, 215, 235, 0.8)' }}>
                  {tool.label}
                </span>
              </button>
            );
          })}
        </div>

        {filteredTools.length === 0 && (
          <div className="flex flex-col items-center justify-center py-10 text-muted-foreground/40">
            {activeTab === 'Favorites' && !search ? (
              <>
                <Star className="w-8 h-8 mb-2 opacity-30" />
                <p className="text-xs">No pinned tools yet</p>
                <p className="text-[10px] mt-0.5 opacity-60">Long-press any tool to pin</p>
              </>
            ) : (
              <p className="text-xs">No tools match "{search}"</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
