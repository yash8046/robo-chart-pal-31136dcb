import { useState, useEffect, useRef } from 'react';
import { X, Search, Calendar as CalendarIcon } from 'lucide-react';
import { useCreateSip } from '@/hooks/useSipData';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

const RISK_LEVELS = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
];

interface Props {
  open: boolean;
  onClose: () => void;
  defaultAssetType?: 'stock' | 'crypto';
  defaultSymbol?: string;
}

export default function SipCreateModal({ open, onClose, defaultAssetType = 'stock', defaultSymbol = '' }: Props) {
  const createSip = useCreateSip();
  const amountRef = useRef<HTMLInputElement>(null);

  const [assetType, setAssetType] = useState<string>(defaultAssetType);
  const [symbol, setSymbol] = useState(defaultSymbol);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{ symbol: string; name: string }[]>([]);
  const [showSearch, setShowSearch] = useState(!defaultSymbol);
  const [budget, setBudget] = useState('5000');
  const [riskLevel, setRiskLevel] = useState('medium');
  const [startDate, setStartDate] = useState(new Date().toISOString().split('T')[0]);

  useEffect(() => {
    if (open) {
      setSymbol(defaultSymbol);
      setShowSearch(!defaultSymbol);
      setTimeout(() => amountRef.current?.focus(), 350);
    }
  }, [open, defaultSymbol]);

  useEffect(() => {
    if (!searchQuery.trim() || !open) { setSearchResults([]); return; }
    const t = setTimeout(async () => {
      const { data } = await supabase
        .from('watchlist_stocks')
        .select('symbol, name')
        .eq('is_active', true)
        .or(`symbol.ilike.%${searchQuery}%,name.ilike.%${searchQuery}%`)
        .limit(8);
      if (data) setSearchResults(data);
    }, 300);
    return () => clearTimeout(t);
  }, [searchQuery, open]);

  if (!open) return null;

  const numericAmount = Number(budget) || 0;
  const isValid = symbol.trim().length > 0 && numericAmount > 0;

  const handleSubmit = () => {
    if (!isValid) return;
    createSip.mutate({
      asset_type: assetType,
      symbol: symbol.toUpperCase().trim(),
      sip_type: 'fixed',
      monthly_budget: numericAmount,
      risk_level: riskLevel,
      start_date: startDate,
    }, {
      onSuccess: async () => {
        toast.success('SIP Created Successfully ✅');
        // Fire-and-forget confirmation email
        supabase.functions.invoke('send-sip-confirmation', {
          body: { symbol: symbol.toUpperCase().trim(), amount: numericAmount, startDate },
        }).then(({ error }) => {
          if (!error) toast.success('Confirmation email sent');
        }).catch(() => {});
        onClose();
      },
    });
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-end sm:items-center justify-center">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-background/70 backdrop-blur-xl animate-in fade-in duration-300"
        onClick={onClose}
      />

      {/* Glass card — viewport-fit, no scroll */}
      <div
        className="relative w-full max-w-md max-h-[90dvh] flex flex-col safe-area-bottom
                   rounded-t-3xl sm:rounded-3xl
                   border border-primary/15
                   bg-card/85
                   backdrop-blur-2xl
                   shadow-[0_20px_60px_-20px_hsl(var(--background)/0.9)]
                   animate-in slide-in-from-bottom-4 duration-300"
      >
        {/* Subtle primary glow */}
        <div className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-64 h-64 rounded-full bg-primary/10 blur-3xl" />
        <div className="pointer-events-none absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-primary/30 to-transparent" />

        <div className="relative p-5 space-y-4 overflow-hidden">
          {/* Header */}
          <div className="flex items-start justify-between">
            <div>
              <h2 className="text-xl font-bold text-foreground tracking-tight leading-tight">Start SIP</h2>
              {symbol && !showSearch && (
                <p className="text-xs text-muted-foreground mt-0.5">{symbol} · {assetType === 'stock' ? 'Stocks' : 'Crypto'}</p>
              )}
            </div>
            <button
              onClick={onClose}
              aria-label="Close"
              className="p-1.5 rounded-full bg-muted/40 hover:bg-muted/60 transition-colors active:scale-95"
            >
              <X className="w-4 h-4 text-muted-foreground" />
            </button>
          </div>

          {/* Asset segmented control — slim iOS style */}
          <div className="relative grid grid-cols-2 p-0.5 rounded-full bg-muted/40 border border-border/50 h-9">
            <div
              className="absolute top-0.5 bottom-0.5 w-[calc(50%-2px)] rounded-full bg-gradient-to-r from-primary to-primary/80 shadow-[0_0_12px_-2px_hsl(var(--primary)/0.5)] transition-transform duration-300 ease-out"
              style={{ transform: `translateX(${assetType === 'stock' ? '2px' : 'calc(100% + 2px)'})` }}
            />
            {(['stock', 'crypto'] as const).map(t => (
              <button
                key={t}
                onClick={() => setAssetType(t)}
                className={`relative z-10 text-xs font-semibold transition-colors ${
                  assetType === t ? 'text-primary-foreground' : 'text-muted-foreground'
                }`}
              >
                {t === 'stock' ? 'Stocks' : 'Crypto'}
              </button>
            ))}
          </div>

          {/* Symbol */}
          {showSearch || !symbol ? (
            <div className="relative">
              <div className="flex items-center gap-2 px-3.5 h-11 rounded-xl bg-muted/30 border border-border/60 focus-within:border-primary/50 transition-colors">
                <Search className="w-4 h-4 text-muted-foreground" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder={assetType === 'stock' ? 'Search stocks…' : 'e.g. BTCUSDT'}
                  className="bg-transparent text-sm text-foreground placeholder:text-muted-foreground outline-none flex-1"
                />
              </div>
              {searchResults.length > 0 && (
                <div className="absolute top-full left-0 right-0 mt-1.5 rounded-xl bg-card border border-border/60 max-h-44 overflow-y-auto z-10 shadow-xl">
                  {searchResults.map(s => (
                    <button
                      key={s.symbol}
                      onClick={() => { setSymbol(s.symbol); setSearchQuery(''); setSearchResults([]); setShowSearch(false); }}
                      className="w-full px-3.5 py-2.5 hover:bg-muted/40 transition-colors text-left"
                    >
                      <p className="text-sm font-semibold text-foreground">{s.symbol}</p>
                      <p className="text-[11px] text-muted-foreground truncate">{s.name}</p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <button
              onClick={() => { setSymbol(''); setShowSearch(true); }}
              className="w-full flex items-center justify-between px-3.5 h-11 rounded-xl bg-muted/30 border border-border/60 hover:border-primary/40 transition-colors"
            >
              <span className="text-sm font-semibold text-foreground">{symbol}</span>
              <Search className="w-3.5 h-3.5 text-muted-foreground" />
            </button>
          )}

          {/* Amount — hero input */}
          <div className="space-y-1.5">
            <label className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground font-semibold">
              Monthly Amount
            </label>
            <div className="flex items-center gap-1 px-4 h-14 rounded-2xl bg-muted/30 border border-border/60 focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-primary/15 transition-all">
              <span className="text-2xl font-bold text-primary">₹</span>
              <input
                ref={amountRef}
                type="number"
                inputMode="numeric"
                value={budget}
                onChange={e => setBudget(e.target.value)}
                placeholder="0"
                className="bg-transparent text-2xl font-bold text-foreground placeholder:text-muted-foreground outline-none flex-1 font-mono tracking-tight"
              />
            </div>
          </div>

          {/* Risk pills — minimal */}
          <div className="space-y-1.5">
            <label className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground font-semibold">
              Risk Level
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {RISK_LEVELS.map(r => (
                <button
                  key={r.value}
                  onClick={() => setRiskLevel(r.value)}
                  className={`py-2 rounded-lg text-xs font-semibold transition-all ${
                    riskLevel === r.value
                      ? 'bg-primary/15 text-primary scale-[1.03] shadow-[0_0_16px_-4px_hsl(var(--primary)/0.4)]'
                      : 'bg-muted/30 text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>

          {/* Date */}
          <div className="space-y-1.5">
            <label className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground font-semibold">
              Start Date
            </label>
            <div className="flex items-center gap-2.5 px-3.5 h-11 rounded-xl bg-muted/30 border border-border/60 focus-within:border-primary/50 transition-colors">
              <CalendarIcon className="w-4 h-4 text-primary" />
              <input
                type="date"
                value={startDate}
                onChange={e => setStartDate(e.target.value)}
                min={new Date().toISOString().split('T')[0]}
                className="bg-transparent text-sm text-foreground outline-none flex-1 [color-scheme:dark]"
              />
            </div>
          </div>

          {/* CTA */}
          <button
            onClick={handleSubmit}
            disabled={!isValid || createSip.isPending}
            className="w-full h-12 mt-1 rounded-xl font-semibold text-sm
                       bg-gradient-to-r from-primary to-primary/85
                       text-primary-foreground tracking-wide
                       shadow-[0_4px_20px_-6px_hsl(var(--primary)/0.5)]
                       hover:brightness-110
                       active:scale-[0.97]
                       disabled:opacity-40 disabled:cursor-not-allowed disabled:shadow-none disabled:hover:brightness-100
                       transition-all duration-150"
          >
            {createSip.isPending ? 'Creating…' : 'Start SIP'}
          </button>
        </div>
      </div>
    </div>
  );
}
