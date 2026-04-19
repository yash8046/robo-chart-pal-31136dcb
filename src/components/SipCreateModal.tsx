import { useState, useEffect, useRef } from 'react';
import { X, Search, Calendar as CalendarIcon, Sparkles } from 'lucide-react';
import { useCreateSip } from '@/hooks/useSipData';
import { supabase } from '@/integrations/supabase/client';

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
        // Fire-and-forget confirmation email
        supabase.functions.invoke('send-sip-confirmation', {
          body: { symbol: symbol.toUpperCase().trim(), amount: numericAmount, startDate },
        }).catch(() => {});
        onClose();
      },
    });
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-end sm:items-center justify-center">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-background/60 backdrop-blur-xl animate-in fade-in duration-300"
        onClick={onClose}
      />

      {/* Glass card */}
      <div
        className="relative w-full max-w-md max-h-[88dvh] overflow-y-auto safe-area-bottom
                   rounded-t-[28px] sm:rounded-[28px]
                   border border-white/[0.08]
                   bg-gradient-to-b from-white/[0.06] to-white/[0.02]
                   backdrop-blur-2xl
                   shadow-[0_20px_80px_-20px_rgba(0,0,0,0.8),0_0_0_1px_rgba(255,255,255,0.04)_inset]
                   animate-in slide-in-from-bottom-6 duration-400"
      >
        {/* Cyan glow accent */}
        <div className="pointer-events-none absolute -top-32 left-1/2 -translate-x-1/2 w-72 h-72 rounded-full bg-cyan-500/20 blur-3xl" />
        <div className="pointer-events-none absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-cyan-400/40 to-transparent" />

        <div className="relative p-6 space-y-6">
          {/* Header */}
          <div className="flex items-start justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                <span className="text-[10px] uppercase tracking-[0.2em] text-cyan-400/80 font-semibold">
                  {assetType === 'stock' ? 'Stocks' : 'Crypto'}
                </span>
              </div>
              <h2 className="text-2xl font-bold text-foreground tracking-tight">Start SIP</h2>
              {symbol && !showSearch && (
                <p className="text-xs text-muted-foreground/70 font-medium">{symbol}</p>
              )}
            </div>
            <button
              onClick={onClose}
              className="p-2 rounded-full bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.06] transition-all active:scale-95"
            >
              <X className="w-4 h-4 text-muted-foreground" />
            </button>
          </div>

          {/* Asset toggle */}
          <div className="relative grid grid-cols-2 p-1 rounded-2xl bg-white/[0.03] border border-white/[0.06]">
            <div
              className="absolute top-1 bottom-1 w-[calc(50%-4px)] rounded-xl bg-gradient-to-br from-cyan-500/90 to-teal-500/90 shadow-[0_4px_20px_-4px_rgba(6,182,212,0.6)] transition-transform duration-300 ease-out"
              style={{ transform: `translateX(${assetType === 'stock' ? '4px' : 'calc(100% + 4px)'})` }}
            />
            {(['stock', 'crypto'] as const).map(t => (
              <button
                key={t}
                onClick={() => setAssetType(t)}
                className={`relative z-10 py-2.5 rounded-xl text-xs font-semibold transition-colors ${
                  assetType === t ? 'text-white' : 'text-muted-foreground/70'
                }`}
              >
                {t === 'stock' ? 'Stocks' : 'Crypto'}
              </button>
            ))}
          </div>

          {/* Symbol */}
          {showSearch || !symbol ? (
            <div className="relative">
              <div className="flex items-center gap-2 px-4 h-12 rounded-2xl bg-white/[0.03] border border-white/[0.06] focus-within:border-cyan-400/40 focus-within:bg-white/[0.05] transition-all">
                <Search className="w-4 h-4 text-muted-foreground/50" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder={assetType === 'stock' ? 'Search stocks…' : 'e.g. BTCUSDT'}
                  className="bg-transparent text-sm text-foreground placeholder:text-muted-foreground/40 outline-none flex-1"
                />
              </div>
              {searchResults.length > 0 && (
                <div className="absolute top-full left-0 right-0 mt-2 rounded-2xl bg-card/95 backdrop-blur-xl border border-white/[0.08] max-h-48 overflow-y-auto z-10 shadow-2xl">
                  {searchResults.map(s => (
                    <button
                      key={s.symbol}
                      onClick={() => { setSymbol(s.symbol); setSearchQuery(''); setSearchResults([]); setShowSearch(false); }}
                      className="w-full flex items-center justify-between px-4 py-3 hover:bg-white/[0.04] transition-colors text-left"
                    >
                      <div>
                        <p className="text-sm font-bold text-foreground">{s.symbol}</p>
                        <p className="text-[11px] text-muted-foreground/60 truncate">{s.name}</p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <button
              onClick={() => { setSymbol(''); setShowSearch(true); }}
              className="w-full flex items-center justify-between px-4 py-3 rounded-2xl bg-white/[0.03] border border-white/[0.06] hover:border-cyan-400/30 transition-all group"
            >
              <span className="text-sm font-bold text-foreground">{symbol}</span>
              <span className="text-[11px] text-cyan-400/80 group-hover:text-cyan-400 transition-colors">Tap to change</span>
            </button>
          )}

          {/* Amount — hero input */}
          <div className="space-y-2">
            <label className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground/50 font-semibold">
              Monthly Amount
            </label>
            <div className="relative group">
              <div className="absolute inset-0 rounded-2xl bg-gradient-to-r from-cyan-500/10 to-teal-500/10 opacity-0 group-focus-within:opacity-100 blur-xl transition-opacity" />
              <div className="relative flex items-center gap-1 px-5 h-16 rounded-2xl bg-white/[0.04] border border-white/[0.08] focus-within:border-cyan-400/50 focus-within:bg-white/[0.06] transition-all">
                <span className="text-2xl font-bold text-cyan-400/80">₹</span>
                <input
                  ref={amountRef}
                  type="number"
                  inputMode="numeric"
                  value={budget}
                  onChange={e => setBudget(e.target.value)}
                  placeholder="0"
                  className="bg-transparent text-3xl font-bold text-foreground placeholder:text-muted-foreground/30 outline-none flex-1 font-mono tracking-tight"
                />
              </div>
            </div>
          </div>

          {/* Risk pills */}
          <div className="space-y-2">
            <label className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground/50 font-semibold">
              Risk Level
            </label>
            <div className="grid grid-cols-3 gap-2">
              {RISK_LEVELS.map(r => (
                <button
                  key={r.value}
                  onClick={() => setRiskLevel(r.value)}
                  className={`relative py-3 rounded-xl text-xs font-semibold transition-all active:scale-95 ${
                    riskLevel === r.value
                      ? 'bg-gradient-to-br from-cyan-500/20 to-teal-500/10 border border-cyan-400/40 text-cyan-300 shadow-[0_0_20px_-5px_rgba(6,182,212,0.5)]'
                      : 'bg-white/[0.03] border border-white/[0.06] text-muted-foreground/60 hover:bg-white/[0.05]'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>

          {/* Date */}
          <div className="space-y-2">
            <label className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground/50 font-semibold">
              Start Date
            </label>
            <div className="relative flex items-center gap-3 px-4 h-12 rounded-2xl bg-white/[0.03] border border-white/[0.06] focus-within:border-cyan-400/40 transition-all">
              <CalendarIcon className="w-4 h-4 text-cyan-400/70" />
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
            className="relative w-full h-14 rounded-2xl font-bold text-sm overflow-hidden
                       bg-gradient-to-r from-cyan-500 to-teal-500
                       text-white tracking-wide
                       shadow-[0_8px_32px_-8px_rgba(6,182,212,0.6)]
                       hover:shadow-[0_8px_40px_-4px_rgba(6,182,212,0.8)]
                       active:scale-[0.98]
                       disabled:opacity-40 disabled:cursor-not-allowed disabled:shadow-none
                       transition-all duration-200 group"
          >
            <div className="absolute inset-0 bg-gradient-to-r from-white/0 via-white/20 to-white/0 -translate-x-full group-hover:translate-x-full transition-transform duration-700" />
            <span className="relative">
              {createSip.isPending ? 'Creating…' : 'Start SIP'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
