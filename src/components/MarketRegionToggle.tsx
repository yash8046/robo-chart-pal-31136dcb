import { useTradingStore } from '@/stores/tradingStore';
import { useShallow } from 'zustand/react/shallow';
import { bumpCounter } from '@/lib/trackCounter';
import { ChevronDown } from 'lucide-react';
import { useState, useRef, useEffect } from 'react';
import { useFeatureEnabled } from '@/lib/featureFlags';
import { setActiveCurrency } from '@/lib/exchangeRate';
import { isGuestMode } from '@/lib/guestMode';

type Exchange = 'NSE' | 'BSE';

const MARKETS = [
  { value: 'IN' as const, flag: '🇮🇳', label: 'India', full: 'Indian Market' },
  { value: 'US' as const, flag: '🌍', label: 'Global', full: 'Global Market' },
];

export default function MarketRegionToggle() {
  const { marketRegion, setMarketRegion } = useTradingStore(useShallow((s) => ({ marketRegion: s.marketRegion, setMarketRegion: s.setMarketRegion })));
  const [open, setOpen] = useState(false);
  const [exchange, setExchange] = useState<Exchange>('NSE');
  const ref = useRef<HTMLDivElement>(null);
  const usEnabled = useFeatureEnabled('us_market_enabled');
  const inEnabled = useFeatureEnabled('india_market_enabled', true);

  const selected = MARKETS.find(m => m.value === marketRegion) || MARKETS[0];
  const exchangeLabel = marketRegion === 'IN' ? exchange : 'NYSE';

  useEffect(() => {
    if (!usEnabled && marketRegion === 'US' && inEnabled) setMarketRegion('IN');
    if (!inEnabled && marketRegion === 'IN' && usEnabled) setMarketRegion('US');
  }, [marketRegion, setMarketRegion, usEnabled, inEnabled]);

  useEffect(() => {
    if (!open) return;
    const handler = (e: Event) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    document.addEventListener('touchstart', handler, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handler);
      document.removeEventListener('touchstart', handler);
    };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(o => !o)}
        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl glass-surface border border-border/30 hover:bg-card/60 transition-all active:scale-95"
        style={{ minHeight: 36 }}
      >
        <span className="text-sm leading-none">{selected.flag}</span>
        <span className="text-[10px] font-mono font-bold text-foreground">{exchangeLabel}</span>
        <ChevronDown className={`w-3 h-3 text-muted-foreground transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-1.5 z-50 glass-card-strong rounded-2xl shadow-2xl shadow-black/40 overflow-hidden min-w-[170px] animate-fade-slide-up">
          {/* Region options — selected region first so the user's current
              market is always the top entry in the dropdown. */}
          {MARKETS.filter((m) => (m.value === 'US' ? usEnabled : inEnabled))
            .slice()
            .sort((a, b) => (a.value === marketRegion ? -1 : b.value === marketRegion ? 1 : 0))
            .map(m => (
            <button
              key={m.value}
              onClick={() => {
                if (m.value !== marketRegion) bumpCounter('region_switched');
                setMarketRegion(m.value, { convertBalance: true });
                // For guests, also flip the display currency so prices, watchlist,
                // holdings and trade sheets render in the chosen market's native
                // currency (logged-in users are driven by useUserRegion instead).
                if (isGuestMode()) {
                  setActiveCurrency(m.value === 'US' ? 'USD' : 'INR');
                  try { localStorage.setItem('algoinsight_guest_region_chosen', m.value); } catch {}
                }
                if (m.value === 'US') setOpen(false);
              }}
              className={`w-full flex items-center gap-2.5 px-4 py-3 text-left transition-colors active:scale-[0.98] ${
                marketRegion === m.value ? 'bg-primary/10 text-primary' : 'text-foreground hover:bg-muted/20'
              }`}
              style={{ minHeight: 44 }}
            >
              <span className="text-base">{m.flag}</span>
              <div>
                <div className="text-[11px] font-semibold">{m.label}</div>
                <div className="text-[9px] text-muted-foreground/50">{m.full}</div>
              </div>
            </button>
          ))}

          {/* NSE/BSE toggle for India */}
          {marketRegion === 'IN' && (
            <div className="px-3 py-2.5 border-t border-border/20">
              <p className="text-[8px] text-muted-foreground/40 uppercase tracking-wider mb-1.5">Exchange</p>
              <div className="flex gap-1 p-0.5 rounded-xl bg-muted/30">
                {(['NSE', 'BSE'] as Exchange[]).map(ex => (
                  <button
                    key={ex}
                    onClick={() => { setExchange(ex); setOpen(false); }}
                    className={`flex-1 py-1.5 rounded-lg text-[10px] font-bold transition-all duration-200 ${
                      exchange === ex
                        ? 'bg-primary text-primary-foreground shadow-sm shadow-primary/20'
                        : 'text-muted-foreground/60 hover:text-foreground/80'
                    }`}
                  >
                    {ex}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
