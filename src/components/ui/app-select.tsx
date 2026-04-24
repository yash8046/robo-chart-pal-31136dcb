import * as React from 'react';
import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check, Search } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface AppSelectOption {
  value: string;
  label: string;
  sublabel?: string;
}

interface AppSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: AppSelectOption[];
  placeholder?: string;
  searchable?: boolean;
  /** Compact size for inline/strategy builder use */
  compact?: boolean;
  /** Extra-compact for condition rows */
  mini?: boolean;
  className?: string;
  disabled?: boolean;
}

export function AppSelect({
  value,
  onChange,
  options,
  placeholder = 'Select...',
  searchable = false,
  compact = false,
  mini = false,
  className,
  disabled = false,
}: AppSelectProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [useSheet, setUseSheet] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const selectedOption = options.find(o => o.value === value);

  const filtered = useMemo(() => {
    if (!search) return options;
    const q = search.toLowerCase();
    return options.filter(o =>
      o.label.toLowerCase().includes(q) ||
      o.sublabel?.toLowerCase().includes(q) ||
      o.value.toLowerCase().includes(q)
    );
  }, [options, search]);

  const handleSelect = useCallback((val: string) => {
    onChange(val);
    setOpen(false);
    setSearch('');
  }, [onChange]);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 640px)');
    const update = () => setUseSheet(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent | TouchEvent) => {
      if (
        triggerRef.current && !triggerRef.current.contains(e.target as Node) &&
        dropdownRef.current && !dropdownRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
        setSearch('');
      }
    };
    document.addEventListener('mousedown', handler);
    document.addEventListener('touchstart', handler);
    return () => {
      document.removeEventListener('mousedown', handler);
      document.removeEventListener('touchstart', handler);
    };
  }, [open]);

  // Focus search on open
  useEffect(() => {
    if (open && searchable) {
      requestAnimationFrame(() => searchRef.current?.focus());
    }
  }, [open, searchable]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setOpen(false); setSearch(''); }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [open]);

  const triggerClasses = mini
    ? 'flex items-center justify-between gap-0.5 bg-background text-foreground text-[9px] font-mono px-1.5 py-1 rounded-md border border-border/60 hover:border-primary/40 focus:border-primary/60 transition-all duration-150 min-w-[60px] cursor-pointer select-none'
    : compact
    ? 'flex items-center justify-between gap-1 w-full bg-secondary text-foreground text-[9px] font-mono px-2 py-1.5 rounded-lg border border-border/60 hover:border-primary/40 focus:border-primary/60 transition-all duration-150 min-h-[32px] cursor-pointer select-none'
    : 'flex items-center justify-between gap-1.5 w-full bg-secondary text-foreground text-[10px] sm:text-xs font-mono px-2.5 py-2 rounded-lg border border-border/60 hover:border-primary/40 focus:border-primary/60 focus:ring-1 focus:ring-primary/20 transition-all duration-150 min-h-[36px] cursor-pointer select-none';

  const dropdownClasses = mini
    ? 'absolute z-[100] mt-1 min-w-[110px] max-h-48 overflow-y-auto bg-popover border border-border rounded-lg shadow-2xl shadow-black/50 scrollbar-thin'
    : compact
    ? 'absolute z-[100] mt-1 w-full min-w-[120px] max-h-52 overflow-y-auto bg-popover border border-border rounded-lg shadow-2xl shadow-black/50 scrollbar-thin'
    : 'absolute z-[100] mt-1.5 w-full min-w-[140px] max-h-64 overflow-y-auto bg-popover border border-border rounded-xl shadow-2xl shadow-black/50 scrollbar-thin';

  const itemClasses = mini
    ? 'flex items-center gap-1 w-full text-left px-2 py-1 text-[9px] font-mono transition-colors duration-100 cursor-pointer'
    : compact
    ? 'flex items-center gap-1.5 w-full text-left px-2.5 py-1.5 text-[9px] font-mono transition-colors duration-100 cursor-pointer'
    : 'flex items-center gap-2 w-full text-left px-3 py-2 text-[10px] sm:text-xs transition-colors duration-100 cursor-pointer';

  const optionList = (
    <>
      {searchable && (
        <div className="sticky top-0 bg-card border-b border-border/60 p-1.5">
          <div className="flex items-center gap-1.5 bg-secondary/80 rounded-md px-2 py-1.5 border border-border/40">
            <Search className="w-3 h-3 text-muted-foreground flex-shrink-0" />
            <input
              ref={searchRef}
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search..."
              className="bg-transparent text-foreground text-[10px] font-mono outline-none w-full placeholder:text-muted-foreground/50"
            />
          </div>
        </div>
      )}

      <div className="py-0.5">
        {filtered.length === 0 && (
          <div className={cn('text-muted-foreground text-center', mini ? 'px-2 py-2 text-[8px]' : 'px-3 py-3 text-[10px]')}>
            No results found
          </div>
        )}
        {filtered.map(option => {
          const isSelected = option.value === value;
          return (
            <button
              key={option.value}
              type="button"
              onMouseDown={e => e.preventDefault()}
              onClick={() => handleSelect(option.value)}
              className={cn(itemClasses, isSelected ? 'bg-primary/10 text-primary' : 'text-foreground hover:bg-accent/60 active:bg-accent')}
            >
              <Check className={cn('flex-shrink-0 transition-opacity duration-100', mini ? 'w-2.5 h-2.5' : 'w-3 h-3', isSelected ? 'opacity-100 text-primary' : 'opacity-0')} />
              <div className="flex-1 min-w-0">
                <span className={cn('truncate block', isSelected && 'font-semibold')}>{option.label}</span>
                {option.sublabel && <span className="text-muted-foreground text-[8px] truncate block">{option.sublabel}</span>}
              </div>
            </button>
          );
        })}
      </div>

      {searchable && options.length > 10 && (
        <div className="sticky bottom-0 bg-card border-t border-border/40 px-2 py-1 text-[8px] text-muted-foreground/50 text-center">
          {filtered.length} of {options.length}
        </div>
      )}
    </>
  );

  return (
    <div className={cn('relative', className)}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen(!open)}
        className={cn(
          triggerClasses,
          disabled && 'opacity-50 cursor-not-allowed',
        )}
      >
        <span className={cn(
          'truncate',
          !selectedOption && 'text-muted-foreground',
        )}>
          {selectedOption?.label ?? placeholder}
        </span>
        <ChevronDown className={cn(
          'flex-shrink-0 text-muted-foreground transition-transform duration-200',
          mini ? 'w-2.5 h-2.5' : compact ? 'w-3 h-3' : 'w-3.5 h-3.5',
          open && 'rotate-180',
        )} />
      </button>

      {open && (
        <div
          ref={dropdownRef}
          className={dropdownClasses}
          style={{ animation: 'scale-in 0.15s ease-out' }}
        >
          {/* Search input */}
          {searchable && (
            <div className="sticky top-0 bg-card border-b border-border/60 p-1.5">
              <div className="flex items-center gap-1.5 bg-secondary/80 rounded-md px-2 py-1.5 border border-border/40">
                <Search className="w-3 h-3 text-muted-foreground flex-shrink-0" />
                <input
                  ref={searchRef}
                  type="text"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Search..."
                  className="bg-transparent text-foreground text-[10px] font-mono outline-none w-full placeholder:text-muted-foreground/50"
                />
              </div>
            </div>
          )}

          {/* Options */}
          <div className="py-0.5">
            {filtered.length === 0 && (
              <div className={cn(
                'text-muted-foreground text-center',
                mini ? 'px-2 py-2 text-[8px]' : 'px-3 py-3 text-[10px]',
              )}>
                No results found
              </div>
            )}
            {filtered.map(option => {
              const isSelected = option.value === value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => handleSelect(option.value)}
                  className={cn(
                    itemClasses,
                    isSelected
                      ? 'bg-primary/10 text-primary'
                      : 'text-foreground hover:bg-accent/60 active:bg-accent',
                  )}
                >
                  <Check className={cn(
                    'flex-shrink-0 transition-opacity duration-100',
                    mini ? 'w-2.5 h-2.5' : 'w-3 h-3',
                    isSelected ? 'opacity-100 text-primary' : 'opacity-0',
                  )} />
                  <div className="flex-1 min-w-0">
                    <span className={cn(
                      'truncate block',
                      isSelected && 'font-semibold',
                    )}>
                      {option.label}
                    </span>
                    {option.sublabel && (
                      <span className="text-muted-foreground text-[8px] truncate block">{option.sublabel}</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Footer count */}
          {searchable && options.length > 10 && (
            <div className="sticky bottom-0 bg-card border-t border-border/40 px-2 py-1 text-[8px] text-muted-foreground/50 text-center">
              {filtered.length} of {options.length}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
