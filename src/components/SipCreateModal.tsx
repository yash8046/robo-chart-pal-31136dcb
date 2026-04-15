import { useState, useEffect } from 'react';
import { X, TrendingUp, Zap, ArrowDownCircle, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useCreateSip } from '@/hooks/useSipData';

const SIP_TYPES = [
  { value: 'fixed', label: 'Fixed SIP', desc: 'Date-based monthly buy', icon: TrendingUp },
  { value: 'smart', label: 'Smart SIP', desc: 'AI signal-based entry', icon: Zap },
  { value: 'dip', label: 'Dip SIP', desc: 'Buy on market dips', icon: ArrowDownCircle },
];

const RISK_LEVELS = [
  { value: 'low', label: 'Low', color: 'text-gain' },
  { value: 'medium', label: 'Medium', color: 'text-warning' },
  { value: 'high', label: 'High', color: 'text-loss' },
];

interface Props {
  open: boolean;
  onClose: () => void;
  defaultAssetType?: 'stock' | 'crypto';
  defaultSymbol?: string;
}

export default function SipCreateModal({ open, onClose, defaultAssetType = 'stock', defaultSymbol = '' }: Props) {
  const createSip = useCreateSip();
  const [assetType, setAssetType] = useState<string>(defaultAssetType);
  const [symbol, setSymbol] = useState(defaultSymbol);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{ symbol: string; name: string; yahoo_symbol: string }[]>([]);
  const [showSearch, setShowSearch] = useState(!defaultSymbol);

  useEffect(() => {
    if (open) {
      setSymbol(defaultSymbol);
      setShowSearch(!defaultSymbol);
    }
  }, [open, defaultSymbol]);

  useEffect(() => {
    if (!searchQuery.trim() || !open) { setSearchResults([]); return; }
    const timer = setTimeout(async () => {
      const { data } = await (await import('@/integrations/supabase/client')).supabase
        .from('watchlist_stocks')
        .select('symbol, name, yahoo_symbol')
        .eq('is_active', true)
        .or(`symbol.ilike.%${searchQuery}%,name.ilike.%${searchQuery}%`)
        .limit(10);
      if (data) setSearchResults(data);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery, open]);
  const [sipType, setSipType] = useState('fixed');
  const [budget, setBudget] = useState('5000');
  const [riskLevel, setRiskLevel] = useState('medium');
  const [startDate, setStartDate] = useState(new Date().toISOString().split('T')[0]);

  if (!open) return null;

  const handleSubmit = () => {
    if (!symbol.trim()) return;
    createSip.mutate({
      asset_type: assetType,
      symbol: symbol.toUpperCase().trim(),
      sip_type: sipType,
      monthly_budget: Number(budget) || 5000,
      risk_level: riskLevel,
      start_date: startDate,
    }, { onSuccess: onClose });
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-background/80 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-md max-h-[85dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-card border border-border/50 p-5 space-y-5 safe-area-bottom animate-in slide-in-from-bottom-4 duration-300">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-foreground">Create SIP</h2>
          <button onClick={onClose} className="p-1.5 rounded-full hover:bg-muted transition-colors">
            <X className="w-4 h-4 text-muted-foreground" />
          </button>
        </div>

        {/* Asset Type */}
        <div className="space-y-1.5">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground/60 font-semibold">Asset Type</label>
          <div className="grid grid-cols-2 gap-2">
            {['stock', 'crypto'].map(t => (
              <button
                key={t}
                onClick={() => setAssetType(t)}
                className={`py-2.5 rounded-xl text-xs font-semibold transition-all ${
                  assetType === t
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-muted/50 text-muted-foreground hover:bg-muted'
                }`}
              >
                {t === 'stock' ? '📈 Stocks' : '₿ Crypto'}
              </button>
            ))}
          </div>
        </div>

        {/* Symbol */}
        <div className="space-y-1.5">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground/60 font-semibold">Symbol</label>
          {symbol && !showSearch ? (
            <div className="flex items-center justify-between bg-primary/10 border border-primary/20 rounded-xl px-3 py-2.5">
              <span className="text-sm font-bold text-foreground">{symbol}</span>
              <button onClick={() => { setSymbol(''); setShowSearch(true); }} className="text-xs text-primary">Change</button>
            </div>
          ) : (
            <div className="relative">
              <div className="flex items-center gap-2 bg-muted/30 border border-border/30 rounded-xl px-3 h-11">
                <Search className="w-3.5 h-3.5 text-muted-foreground/40" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder={assetType === 'stock' ? 'Search stocks...' : 'e.g. BTCUSDT'}
                  className="bg-transparent text-sm text-foreground placeholder:text-muted-foreground/40 outline-none flex-1"
                  autoFocus
                />
              </div>
              {searchResults.length > 0 && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-card border border-border/30 rounded-xl max-h-40 overflow-y-auto z-10 shadow-lg">
                  {searchResults.map(s => (
                    <button
                      key={s.symbol}
                      onClick={() => { setSymbol(s.symbol); setSearchQuery(''); setSearchResults([]); setShowSearch(false); }}
                      className="w-full flex items-center justify-between px-3 py-2.5 hover:bg-muted/30 transition-colors"
                    >
                      <div className="text-left">
                        <p className="text-xs font-bold text-foreground">{s.symbol}</p>
                        <p className="text-[10px] text-muted-foreground/50 truncate">{s.name}</p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* SIP Type */}
        <div className="space-y-1.5">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground/60 font-semibold">SIP Type</label>
          <div className="space-y-2">
            {SIP_TYPES.map(t => (
              <button
                key={t.value}
                onClick={() => setSipType(t.value)}
                className={`w-full flex items-center gap-3 p-3 rounded-xl transition-all ${
                  sipType === t.value
                    ? 'bg-primary/10 border border-primary/30'
                    : 'bg-muted/20 border border-transparent hover:bg-muted/40'
                }`}
              >
                <t.icon className={`w-4 h-4 ${sipType === t.value ? 'text-primary' : 'text-muted-foreground/50'}`} />
                <div className="text-left">
                  <p className={`text-xs font-semibold ${sipType === t.value ? 'text-foreground' : 'text-muted-foreground'}`}>{t.label}</p>
                  <p className="text-[10px] text-muted-foreground/50">{t.desc}</p>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Monthly Budget */}
        <div className="space-y-1.5">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground/60 font-semibold">Monthly Budget (₹)</label>
          <Input
            type="number"
            value={budget}
            onChange={e => setBudget(e.target.value)}
            placeholder="5000"
            className="bg-muted/30 border-border/30 rounded-xl h-11 font-mono"
          />
        </div>

        {/* Risk Level */}
        <div className="space-y-1.5">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground/60 font-semibold">Risk Level</label>
          <div className="grid grid-cols-3 gap-2">
            {RISK_LEVELS.map(r => (
              <button
                key={r.value}
                onClick={() => setRiskLevel(r.value)}
                className={`py-2.5 rounded-xl text-xs font-semibold transition-all ${
                  riskLevel === r.value
                    ? `bg-primary/15 border border-primary/30 ${r.color}`
                    : 'bg-muted/30 text-muted-foreground/60 hover:bg-muted/50'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        {/* Start Date */}
        <div className="space-y-1.5">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground/60 font-semibold">Start Date</label>
          <Input
            type="date"
            value={startDate}
            onChange={e => setStartDate(e.target.value)}
            className="bg-muted/30 border-border/30 rounded-xl h-11"
          />
        </div>

        <Button
          onClick={handleSubmit}
          disabled={!symbol.trim() || createSip.isPending}
          className="w-full h-12 rounded-xl text-sm font-bold"
        >
          {createSip.isPending ? 'Creating...' : 'Start SIP'}
        </Button>
      </div>
    </div>
  );
}
