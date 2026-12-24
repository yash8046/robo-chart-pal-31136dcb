import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Search, Trash2, BarChart3, Star, Settings2, Plus, Bookmark, Save } from 'lucide-react';
import { INDICATOR_LIBRARY, CATEGORIES, INDICATOR_INDEX, defaultParamsFor, type IndicatorCategory } from '@/lib/indicatorLibrary';
import type { IndicatorConfig } from '@/hooks/useChartIndicators';
import type { IndicatorTemplate } from '@/hooks/useIndicatorTemplates';

type Tab = 'Favorites' | 'Recent' | 'Templates' | 'All' | IndicatorCategory;

interface Props {
  open: boolean;
  onClose: () => void;
  indicators: IndicatorConfig[];
  favorites?: string[];
  recent?: string[];
  // New API
  onAdd?: (type: string, params?: Record<string, number>) => void;
  onUpdateParams?: (id: string, params: Record<string, number>) => void;
  onToggleFavorite?: (type: string) => void;
  // Legacy API (still supported by older toolbars)
  onToggle: (type: string, period?: number) => void;
  onRemove: (id: string) => void;
  // Templates
  templates?: IndicatorTemplate[];
  onSaveTemplate?: (name: string) => void;
  onApplyTemplate?: (id: string) => void;
  onDeleteTemplate?: (id: string) => void;
}

export default function IndicatorManagerModal({
  open, onClose, indicators, favorites = [], recent = [],
  onAdd, onUpdateParams, onToggleFavorite, onToggle, onRemove,
  templates = [], onSaveTemplate, onApplyTemplate, onDeleteTemplate,
}: Props) {
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<Tab>(favorites.length > 0 ? 'Favorites' : 'All');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [tplName, setTplName] = useState('');

  const tabs: Tab[] = ['Favorites', 'Recent', 'Templates', 'All', ...CATEGORIES];

  const filtered = useMemo(() => {
    if (tab === 'Templates') return [];
    const q = search.trim().toLowerCase();
    let list = INDICATOR_LIBRARY;
    if (tab === 'Favorites') list = list.filter(d => favorites.includes(d.type));
    else if (tab === 'Recent') {
      const order = new Map(recent.map((t, i) => [t, i]));
      list = list.filter(d => order.has(d.type)).sort((a, b) => (order.get(a.type)! - order.get(b.type)!));
    } else if (tab !== 'All') list = list.filter(d => d.category === tab);
    if (q) list = list.filter(d => d.label.toLowerCase().includes(q) || d.short.toLowerCase().includes(q) || d.type.includes(q));
    return list;
  }, [tab, search, favorites, recent]);

  if (!open) return null;


  const handleAdd = (type: string) => {
    if (onAdd) onAdd(type, defaultParamsFor(type));
    else onToggle(type, defaultParamsFor(type).period);
  };

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-background/40 backdrop-blur-[6px]" style={{ animation: 'glass-fade-in 200ms ease-out' }} />

      <div
        className="relative flex flex-col w-full sm:max-w-lg max-h-[88dvh] sm:max-h-[80dvh] rounded-t-2xl sm:rounded-2xl overflow-hidden"
        style={{
          background: 'hsl(var(--card-bg) / 0.94)',
          backdropFilter: 'blur(24px) saturate(140%)',
          WebkitBackdropFilter: 'blur(24px) saturate(140%)',
          border: '1px solid hsl(var(--border-color))',
          boxShadow: '0 -8px 40px -8px hsl(var(--primary) / 0.18), 0 0 0 1px hsl(var(--foreground) / 0.04) inset',
          animation: 'glass-slide-up 280ms cubic-bezier(0.16, 1, 0.3, 1)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border/30 flex-shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center">
              <BarChart3 className="w-4 h-4 text-primary" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-foreground">Indicators</h2>
              <p className="text-[10px] text-muted-foreground">{indicators.length} active · {INDICATOR_LIBRARY.length} available</p>
            </div>
          </div>
          <button aria-label="Close" onClick={onClose} className="p-2 rounded-lg hover:bg-accent/50 text-muted-foreground hover:text-foreground">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search */}
        <div className="px-4 py-2 flex-shrink-0">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
            <input aria-label="Search indicators"
              type="text"
              placeholder="Search indicators…"
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-2 bg-secondary/50 border border-border/30 rounded-xl text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary/50"
            />
          </div>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 px-4 pb-2 overflow-x-auto scrollbar-thin flex-shrink-0">
          {tabs.map(t => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`flex-shrink-0 px-2.5 py-1 rounded-lg text-[10px] font-medium transition-all whitespace-nowrap ${
                tab === t
                  ? 'bg-primary/15 text-primary border border-primary/30'
                  : 'bg-secondary/30 text-muted-foreground hover:text-foreground hover:bg-accent/50 border border-transparent'
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        {/* Indicator list (or Templates panel) */}
        <div className="flex-1 overflow-y-auto px-3 pb-2 min-h-0 scrollbar-thin">
          {tab === 'Templates' ? (
            <div className="space-y-2 pt-1">
              {/* Save current setup */}
              <div className="rounded-xl p-3"
                style={{ background: 'hsl(var(--accent) / 0.25)', border: '1px solid hsl(var(--border-color) / 0.6)' }}>
                <div className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground/80 mb-2">
                  Save current setup ({indicators.length} active)
                </div>
                <div className="flex gap-2">
                  <input aria-label="Template name"
                    type="text"
                    value={tplName}
                    onChange={(e) => setTplName(e.target.value)}
                    placeholder="Template name…"
                    className="flex-1 px-3 py-1.5 bg-secondary/50 border border-border/30 rounded-lg text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary/50"
                    disabled={indicators.length === 0}
                  />
                  <button
                    onClick={() => {
                      if (!indicators.length || !tplName.trim() || !onSaveTemplate) return;
                      onSaveTemplate(tplName.trim());
                      setTplName('');
                    }}
                    disabled={!indicators.length || !tplName.trim()}
                    className="px-3 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 transition-opacity disabled:opacity-40"
                    style={{
                      background: 'linear-gradient(135deg, hsl(var(--primary)), hsl(205 78% 47%))',
                      color: 'white',
                      boxShadow: '0 4px 14px -4px hsl(var(--primary) / 0.55)',
                    }}
                  >
                    <Save className="w-3.5 h-3.5" /> Save
                  </button>
                </div>
              </div>
              {/* List */}
              {templates.length === 0 ? (
                <div className="text-center py-8 text-[11px] text-muted-foreground">
                  No templates yet — save your indicator setup above
                </div>
              ) : templates.map((tpl) => (
                <div
                  key={tpl.id}
                  className="flex items-center gap-2 rounded-xl px-3 py-2.5 transition-colors hover:bg-accent/40"
                  style={{ background: 'hsl(var(--accent) / 0.2)', border: '1px solid hsl(var(--border-color) / 0.6)' }}
                >
                  <div
                    className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0"
                    style={{ background: 'linear-gradient(135deg, hsl(var(--primary) / 0.22), hsl(280 70% 60% / 0.18))' }}
                  >
                    <Bookmark className="w-3.5 h-3.5 text-primary" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[12.5px] font-semibold text-foreground truncate">{tpl.name}</div>
                    <div className="text-[10px] text-muted-foreground truncate">
                      {tpl.items.length} indicator{tpl.items.length === 1 ? '' : 's'} · {tpl.items.map(i => INDICATOR_INDEX[i.type]?.short || i.type).slice(0, 4).join(', ')}{tpl.items.length > 4 ? '…' : ''}
                    </div>
                  </div>
                  <button
                    onClick={() => onApplyTemplate?.(tpl.id)}
                    className="px-2.5 py-1 rounded-md text-[10px] font-semibold transition-colors"
                    style={{
                      background: 'hsl(var(--primary) / 0.18)',
                      color: 'hsl(var(--primary))',
                      border: '1px solid hsl(var(--primary) / 0.4)',
                    }}
                  >Apply</button>
                  <button
                    onClick={() => onDeleteTemplate?.(tpl.id)}
                    className="p-1 rounded-md hover:bg-destructive/10 text-muted-foreground hover:text-destructive"
                    title="Delete"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="text-center py-8 text-[11px] text-muted-foreground">
              {tab === 'Favorites' ? 'Star an indicator to add it here' : tab === 'Recent' ? 'No recently used indicators yet' : 'No matches'}
            </div>
          ) : (
            <div className="space-y-0.5">
              {filtered.map(def => {
                const activeCount = indicators.filter(i => i.type === def.type).length;
                const isFav = favorites.includes(def.type);
                return (
                  <div
                    key={def.type}
                    className={`group flex items-center gap-2 px-3 py-2 rounded-xl text-left transition-all border ${
                      activeCount > 0 ? 'bg-primary/8 border-primary/20' : 'hover:bg-accent/30 border-transparent'
                    }`}
                  >
                    <button
                      onClick={() => onToggleFavorite?.(def.type)}
                      className="p-0.5 -ml-1 text-muted-foreground hover:text-amber-400"
                      title={isFav ? 'Unfavorite' : 'Favorite'}
                    >
                      <Star className={`w-3.5 h-3.5 ${isFav ? 'fill-amber-400 text-amber-400' : ''}`} />
                    </button>
                    <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: def.color }} />
                    <button
                      onClick={() => handleAdd(def.type)}
                      className="flex-1 min-w-0 text-left"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-medium text-foreground truncate">{def.label}</span>
                        {activeCount > 0 && (
                          <span className="text-[10px] font-semibold text-primary bg-primary/10 px-1.5 py-0.5 rounded flex-shrink-0">
                            ×{activeCount}
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-muted-foreground truncate">
                        {def.category} · {def.short}{def.params.length ? ` · ${def.params.map(p => `${p.label} ${p.default}`).join(', ')}` : ''}
                      </div>
                    </button>
                    <button
                      onClick={() => handleAdd(def.type)}
                      className="p-1 rounded-md hover:bg-primary/15 text-muted-foreground hover:text-primary flex-shrink-0"
                      title="Add"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Active indicators */}
        {indicators.length > 0 && (
          <div className="border-t border-border/30 px-3 py-2 flex-shrink-0 max-h-[40dvh] overflow-y-auto scrollbar-thin">
            <div className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1 px-1">Active</div>
            <div className="space-y-0.5">
              {indicators.map(ind => {
                const def = INDICATOR_INDEX[ind.type];
                const isExp = expandedId === ind.id;
                return (
                  <div key={ind.id} className="rounded-lg bg-accent/10 border border-border/20">
                    <div className="flex items-center justify-between py-1.5 px-2">
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: ind.color }} />
                        <span className="text-[11px] font-mono font-medium text-foreground truncate">
                          {def?.short || ind.type.toUpperCase()}
                          {Object.keys(ind.params).length > 0 ? ` (${Object.values(ind.params).join(',')})` : ''}
                        </span>
                      </div>
                      {def && def.params.length > 0 && onUpdateParams && (
                        <button
                          onClick={() => setExpandedId(isExp ? null : ind.id)}
                          className="p-1 rounded hover:bg-accent/30 text-muted-foreground hover:text-foreground"
                          title="Settings"
                        >
                          <Settings2 className="w-3 h-3" />
                        </button>
                      )}
                      <button
                        onClick={() => { onRemove(ind.id); if (isExp) setExpandedId(null); }}
                        className="p-1 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive flex-shrink-0"
                        title="Remove"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                    {isExp && def && onUpdateParams && (
                      <div className="px-2 pb-2 pt-1 grid grid-cols-2 gap-2 border-t border-border/20">
                        {def.params.map(p => (
                          <label key={p.key} className="block">
                            <div className="text-[10px] text-muted-foreground mb-0.5">{p.label}</div>
                            <input
                              type="number"
                              value={ind.params[p.key] ?? p.default}
                              min={p.min}
                              max={p.max}
                              step={p.step || 1}
                              onChange={e => {
                                const v = parseFloat(e.target.value);
                                if (!isNaN(v)) onUpdateParams(ind.id, { [p.key]: v });
                              }}
                              className="w-full px-2 py-1 bg-secondary/50 border border-border/30 rounded-md text-[11px] text-foreground focus:outline-none focus:ring-1 focus:ring-primary/50"
                            />
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="pointer-events-none absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-primary/25 to-transparent rounded-t-2xl" />
      </div>
      <style>{`
        @keyframes glass-fade-in { from { opacity: 0; } to { opacity: 1; } }
        @keyframes glass-slide-up { from { opacity: 0; transform: translateY(20px); } to { opacity: 1; transform: translateY(0); } }
      `}</style>
    </div>,
    document.body
  );
}
