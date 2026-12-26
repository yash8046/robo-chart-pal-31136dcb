import { useState, useRef, useCallback, useEffect, useMemo, type CSSProperties } from 'react';
import { X, Search, Star, Pin, Info } from 'lucide-react';
import { categories, getDrawingToolEducation, type DrawingLine, type DrawingMode } from '@/components/ChartDrawingTools';
import { haptics } from '@/lib/haptics';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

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
  try { localStorage.setItem(RECENTS_KEY, JSON.stringify(next)); } catch { return; }
}
function getLastTab(): string {
  try { return localStorage.getItem(LAST_TAB_KEY) || 'Favorites'; } catch { return 'Favorites'; }
}
function setLastTab(tab: string) {
  try { localStorage.setItem(LAST_TAB_KEY, tab); } catch { return; }
}

/* ── Tab definitions ── */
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
  drawings?: DrawingLine[];
  onUpdateAll?: (updates: Pick<DrawingLine, 'visible' | 'locked'>) => void;
  onClearAll?: () => void;
  isPinned: (m: DrawingMode) => boolean;
  togglePin: (m: DrawingMode) => void;
}

export default function DrawingToolsSheet({
  drawingMode, setDrawingMode, onClose,
  onUndo, onRedo, canUndo, canRedo,
  drawings = [], onUpdateAll, onClearAll,
  isPinned, togglePin,
}: DrawingToolsSheetProps) {
  const [activeTab, setActiveTab] = useState(() => getLastTab());
  const [search, setSearch] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [infoTool, setInfoTool] = useState<typeof allTools[number] | null>(null);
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

  const tabTools = useMemo(() => {
    if (activeTab === 'Favorites') return allTools.filter(t => isPinned(t.mode));
    if (activeTab === 'All') return allTools;
    const cat = categories.find(c => c.name === activeTab);
    return cat?.tools || [];
  }, [activeTab, isPinned]);

  const filteredTools = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return tabTools;
    // Through all tools, whichever tab is open; a group name such as "Elliott" finds its tools.
    return categories.flatMap(c => c.tools.filter(t => c.name.toLowerCase().includes(q) || t.label.toLowerCase().includes(q)));
  }, [tabTools, search]);

  const recents = useMemo(() => {
    if (activeTab !== 'Favorites' && activeTab !== 'All') return [];
    return getRecents()
      .map(mode => allTools.find(t => t.mode === mode))
      .filter(Boolean) as typeof allTools;
  }, [activeTab]);

  useEffect(() => {
    if (!tabsRef.current) return;
    const active = tabsRef.current.querySelector('[data-active="true"]') as HTMLElement;
    if (active) active.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [activeTab]);

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-5 pt-1.5 pb-3 flex-shrink-0">
        <h3
          className="text-[15px] text-foreground"
          style={{ fontWeight: 700, letterSpacing: '-0.01em' }}
        >
          Drawings
        </h3>
        <div className="flex items-center gap-1.5">
          <button onClick={onUndo} disabled={!canUndo}
            className="px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all duration-150 active:scale-95"
            style={{
              color: canUndo ? 'hsl(var(--foreground) / 0.7)' : 'hsl(var(--foreground) / 0.2)',
            }}>
            Undo
          </button>
          <button onClick={onRedo} disabled={!canRedo}
            className="px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all duration-150 active:scale-95"
            style={{
              color: canRedo ? 'hsl(var(--foreground) / 0.7)' : 'hsl(var(--foreground) / 0.2)',
            }}>
            Redo
          </button>
          <button aria-label="Close" onClick={onClose}
            className="w-6 h-6 rounded-full flex items-center justify-center transition-all duration-150 active:scale-90 ml-1"
            style={{
              background: 'hsl(var(--foreground) / 0.06)',
              color: 'hsl(var(--foreground) / 0.4)',
            }}>
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Divider */}
      <div className="mx-5 h-px flex-shrink-0" style={{ background: 'hsl(var(--foreground) / 0.04)' }} />

      {/* What is on this chart: everything at once. A single drawing is changed by tapping it. */}
      {drawings.length > 0 && onUpdateAll && (() => {
        const shown = drawings.some(d => d.visible !== false), open = drawings.some(d => !d.locked);
        return (
          <div className="flex flex-shrink-0 items-center gap-2 px-4 pt-3 text-[11px]">
            <span className="mr-auto text-muted-foreground">{drawings.length === 1 ? '1 drawing' : `${drawings.length} drawings`}</span>
            {[
              { label: shown ? 'Hide all' : 'Show all', run: () => onUpdateAll({ visible: !shown }) },
              { label: open ? 'Lock all' : 'Unlock all', run: () => onUpdateAll({ locked: open }) },
              { label: 'Remove all', run: () => onClearAll?.() },
            ].map(a => <button key={a.label} type="button" onClick={() => { a.run(); haptics.light(); }} className="min-h-9 rounded-full border border-border px-3 font-semibold text-foreground/80 active:scale-95">{a.label}</button>)}
          </div>
        );
      })()}

      {/* Search bar */}
      <div className="px-4 pt-3 pb-2 flex-shrink-0">
        <div className="relative">
          <Search
            className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 transition-colors duration-150"
            style={{ color: searchFocused ? 'hsl(var(--primary) / 0.7)' : 'hsl(var(--foreground) / 0.25)' }}
          />
          <input aria-label="Search drawing tools"
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            placeholder="Search drawing tools"
            className="w-full h-9 rounded-xl pl-9 pr-3 text-[13px] text-foreground outline-none transition-all duration-200"
            style={{
              background: 'hsl(var(--foreground) / 0.04)',
              border: `1px solid ${searchFocused ? 'hsl(var(--primary) / 0.35)' : 'hsl(var(--foreground) / 0.06)'}`,
              boxShadow: searchFocused
                ? 'inset 0 1px 3px hsl(0 0% 0% / 0.2), 0 0 0 2px hsl(var(--primary) / 0.08)'
                : 'inset 0 1px 3px hsl(0 0% 0% / 0.15)',
              color: 'hsl(var(--foreground))',
            }}
          />
          {search && (
            <button aria-label="Clear search" onClick={() => setSearch('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 transition-colors duration-150"
              style={{ color: 'hsl(var(--foreground) / 0.3)' }}>
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Horizontal tabs */}
      <div
        ref={tabsRef}
        className="flex gap-1.5 px-4 pb-2.5 overflow-x-auto scrollbar-thin flex-shrink-0"
        style={{ WebkitOverflowScrolling: 'touch' } as CSSProperties}
      >
        {TAB_NAMES.map(tab => {
          const isActive = activeTab === tab;
          return (
            <button
              key={tab}
              data-active={isActive}
              onClick={() => switchTab(tab)}
              className="flex-shrink-0 py-[5px] px-3.5 rounded-full text-[11px] font-semibold whitespace-nowrap transition-all duration-200 active:scale-95"
              style={{
                background: isActive
                  ? 'linear-gradient(135deg, hsl(var(--primary)), hsl(190 70% 50%))'
                  : 'hsl(var(--foreground) / 0.04)',
                color: isActive
                  ? 'hsl(var(--primary-foreground))'
                  : 'hsl(var(--foreground) / 0.5)',
                border: `1px solid ${isActive ? 'hsl(var(--primary) / 0.4)' : 'hsl(var(--foreground) / 0.06)'}`,
                boxShadow: isActive
                  ? '0 0 14px -3px hsl(var(--primary) / 0.35), 0 2px 8px -2px hsl(var(--primary) / 0.2)'
                  : 'none',
              }}
            >
              {tab === 'Favorites' && <Star className="w-3 h-3 inline mr-1 -mt-0.5" fill="currentColor" />}
              {tab}
            </button>
          );
        })}
      </div>

      {/* Divider */}
      <div className="mx-4 h-px flex-shrink-0" style={{ background: 'hsl(var(--foreground) / 0.03)' }} />

      {/* Tool grid */}
      <div
        className="flex-1 overflow-y-auto overscroll-contain px-4 pt-2 pb-4 scrollbar-thin"
        style={{ WebkitOverflowScrolling: 'touch' } as CSSProperties}
      >
        {/* Recently used strip */}
        {recents.length > 0 && !search && (
          <div className="mb-3">
            <p
              className="text-[10px] font-bold uppercase tracking-[0.08em] px-1 mb-1.5"
              style={{ color: 'hsl(var(--foreground) / 0.3)' }}
            >
              Recently used
            </p>
            <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-thin">
              {recents.map(tool => {
                const Icon = tool.icon;
                const active = drawingMode === tool.mode;
                return (
                  <button key={`${tool.mode}-${tool.label}`} onClick={() => selectTool(tool.mode)}
                    className="flex flex-col items-center gap-1 px-3 py-2 rounded-xl text-[10px] font-medium flex-shrink-0 min-w-[60px] transition-all duration-150 active:scale-95"
                    style={{
                      background: active
                        ? 'hsl(var(--primary) / 0.1)'
                        : 'hsl(var(--foreground) / 0.03)',
                      border: `1px solid ${active ? 'hsl(var(--primary) / 0.2)' : 'hsl(var(--foreground) / 0.05)'}`,
                      color: active ? 'hsl(var(--primary))' : 'hsl(var(--foreground) / 0.65)',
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
        <div className="grid grid-cols-3 gap-2">
          {filteredTools.map(tool => {
            const Icon = tool.icon;
            const active = drawingMode === tool.mode;
            const pinned = isPinned(tool.mode);
            return (
              <div
                key={`${tool.mode}-${tool.label}`}
                className="relative flex flex-col items-center justify-center gap-2 py-4 px-1 rounded-[18px] transition-all duration-150 active:scale-[0.96] group"
                style={{
                  background: active
                    ? 'linear-gradient(180deg, hsl(var(--primary) / 0.12), hsl(var(--primary) / 0.06))'
                    : 'linear-gradient(180deg, hsl(var(--foreground) / 0.04), hsl(var(--foreground) / 0.02))',
                  border: `1px solid ${active ? 'hsl(var(--primary) / 0.25)' : 'hsl(var(--foreground) / 0.06)'}`,
                  boxShadow: active
                    ? '0 4px 20px -4px hsl(var(--primary) / 0.2), inset 0 1px 0 hsl(var(--foreground) / 0.06)'
                    : 'inset 0 1px 0 hsl(var(--foreground) / 0.04)',
                }}
              >
                {/* Top edge highlight */}
                <div
                  className="absolute top-0 left-3 right-3 h-px rounded-full"
                  style={{
                    background: active
                      ? 'linear-gradient(90deg, transparent, hsl(var(--primary) / 0.3), transparent)'
                      : 'linear-gradient(90deg, transparent, hsl(var(--foreground) / 0.06), transparent)',
                  }}
                />

                {/* Pin indicator — always visible on touch devices */}
                <button
                  onClick={(e) => { e.stopPropagation(); togglePin(tool.mode); haptics.light(); }}
                  className="absolute top-2 right-2 w-6 h-6 rounded-full flex items-center justify-center transition-all duration-150 active:scale-90"
                  style={{
                    background: pinned ? 'hsl(var(--primary) / 0.14)' : 'hsl(var(--foreground) / 0.08)',
                    border: `1px solid ${pinned ? 'hsl(var(--primary) / 0.28)' : 'hsl(var(--foreground) / 0.08)'}`,
                    color: pinned ? 'hsl(var(--primary))' : 'hsl(var(--foreground) / 0.45)',
                  }}
                  aria-label={pinned ? `Unpin ${tool.label}` : `Pin ${tool.label}`}
                >
                  <Pin className="w-3 h-3" fill={pinned ? 'currentColor' : 'none'} />
                </button>
                <button
                  onClick={(e) => { e.stopPropagation(); setInfoTool(tool); haptics.light(); }}
                  className="absolute top-2 left-2 w-6 h-6 rounded-full flex items-center justify-center transition-all duration-150 active:scale-90"
                  style={{
                    background: 'hsl(var(--foreground) / 0.08)',
                    border: '1px solid hsl(var(--foreground) / 0.08)',
                    color: 'hsl(var(--foreground) / 0.5)',
                  }}
                  aria-label={`Info about ${tool.label}`}
                >
                  <Info className="w-3 h-3" />
                </button>

                <button
                  onClick={() => selectTool(tool.mode)}
                  className="flex flex-col items-center justify-center gap-2 w-full pt-1"
                >
                <div
                  className="w-9 h-9 rounded-xl flex items-center justify-center"
                  style={{
                    background: active
                      ? 'hsl(var(--primary) / 0.14)'
                      : 'hsl(var(--foreground) / 0.05)',
                  }}
                >
                  <Icon
                    className="w-[18px] h-[18px]"
                    style={{
                      color: active ? 'hsl(var(--primary))' : 'hsl(var(--foreground) / 0.75)',
                      strokeWidth: 1.8,
                    }}
                  />
                </div>
                <span
                  className="text-[10px] font-medium text-center leading-tight px-0.5"
                  style={{ color: active ? 'hsl(var(--primary))' : 'hsl(var(--foreground) / 0.75)' }}
                >
                  {tool.label}
                </span>
                </button>
              </div>
            );
          })}
        </div>

        {filteredTools.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12" style={{ color: 'hsl(var(--foreground) / 0.3)' }}>
            {activeTab === 'Favorites' && !search ? (
              <>
                <Star className="w-7 h-7 mb-2 opacity-40" />
                <p className="text-xs font-medium">No pinned tools yet</p>
                <p className="text-[10px] mt-0.5 opacity-60">Tap the pin icon on any tool</p>
              </>
            ) : (
              <p className="text-xs font-medium">No tools match "{search}"</p>
            )}
          </div>
        )}
      </div>
      <Dialog open={!!infoTool} onOpenChange={(open) => !open && setInfoTool(null)}>
        <DialogContent className="!z-[10050] w-[calc(100vw-2rem)] max-w-sm max-h-[72dvh] overflow-y-auto rounded-2xl border-border bg-background p-5 shadow-2xl">
          {infoTool && (() => {
            const education = getDrawingToolEducation(infoTool.mode, infoTool.label);
            return (
              <>
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2 text-base">
                    <Info className="w-4 h-4 text-primary" />
                    {infoTool.label}
                  </DialogTitle>
                  <DialogDescription>Quick guide for this chart tool.</DialogDescription>
                </DialogHeader>
                <div className="space-y-3 text-sm">
                  <div>
                    <p className="font-semibold text-foreground">What it does</p>
                    <p className="mt-1 text-muted-foreground">{education.what}</p>
                  </div>
                  <div>
                    <p className="font-semibold text-foreground">How to use</p>
                    <p className="mt-1 text-muted-foreground">{education.how}</p>
                  </div>
                </div>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>
    </div>
  );
}
