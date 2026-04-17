import { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import TradingChart from '@/components/TradingChart';
import CryptoChart from '@/components/CryptoChart';
import { useTradingStore } from '@/stores/tradingStore';
import { useCryptoStore, CRYPTO_PAIRS } from '@/stores/cryptoStore';
import { ChevronDown, Search, Maximize2, Minimize2, Smartphone } from 'lucide-react';
import ExplainChartButton from '@/components/ExplainChartButton';
import { Capacitor } from '@capacitor/core';
import { enterFullscreenStatusBar, exitFullscreenStatusBar } from '@/lib/statusBarHelper';

type ChartMode = 'stocks' | 'crypto';

export default function ChartsPage() {
  const location = useLocation();
  const navState = location.state as { mode?: ChartMode; symbol?: string } | null;
  const [mode, setMode] = useState<ChartMode>(navState?.mode || 'stocks');
  const { watchlist, selectedSymbol, setSelectedSymbol } = useTradingStore();
  const { selectedPair, setSelectedPair } = useCryptoStore();
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const isAndroid = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

  const toggleLandscape = async () => {
    if (!isAndroid) return;
    try {
      const { ScreenOrientation } = await import('@capacitor/screen-orientation');
      const cur = await ScreenOrientation.orientation();
      if (cur.type.startsWith('landscape')) {
        await ScreenOrientation.unlock();
        exitFullscreenStatusBar();
      } else {
        await ScreenOrientation.lock({ orientation: 'landscape' });
        enterFullscreenStatusBar();
      }
    } catch (err) {
      console.warn('[Charts] Orientation failed:', err);
    }
  };

  useEffect(() => {
    if (navState?.symbol) {
      if (navState.mode === 'stocks') setSelectedSymbol(navState.symbol);
      else if (navState.mode === 'crypto') setSelectedPair(navState.symbol);
    }
  }, [navState]);

  const currentSymbol = mode === 'stocks'
    ? (selectedSymbol === 'NIFTY 50' ? 'NIFTY 50' : `${selectedSymbol}.NS`)
    : CRYPTO_PAIRS.find(p => p.symbol === selectedPair)?.label || selectedPair;

  const filteredWatchlist = watchlist.filter(item =>
    item.symbol.toLowerCase().includes(searchQuery.toLowerCase())
  );
  const filteredCrypto = CRYPTO_PAIRS.filter(p =>
    p.label.toLowerCase().includes(searchQuery.toLowerCase()) ||
    p.symbol.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div
      className="flex flex-col h-[100dvh] overflow-hidden pb-[78px]"
      style={{
        overscrollBehavior: 'contain',
        paddingTop: 'max(env(safe-area-inset-top), 0px)',
        background: 'radial-gradient(ellipse 120% 80% at 50% 0%, rgba(99, 102, 241, 0.08) 0%, transparent 50%), #0B0F1A',
      }}
    >
      {/* SYMBOL HEADER — premium floating glass */}
      <div
        className="h-12 flex-shrink-0 flex items-center justify-between px-3 z-20 relative"
        style={{
          background: 'linear-gradient(180deg, rgba(15, 21, 37, 0.85) 0%, rgba(11, 15, 26, 0.7) 100%)',
          backdropFilter: 'blur(28px) saturate(1.6)',
          WebkitBackdropFilter: 'blur(28px) saturate(1.6)',
          borderBottom: '1px solid rgba(255, 255, 255, 0.05)',
          boxShadow: '0 1px 0 rgba(94, 234, 212, 0.06) inset, 0 6px 20px rgba(0, 0, 0, 0.25)',
        }}
      >
        <div className="relative flex items-center h-full">
          <button
            onClick={() => setSearchOpen(!searchOpen)}
            className="flex items-center gap-2 px-3 h-9 rounded-full transition-all active:scale-95"
            style={{
              background: searchOpen ? 'rgba(94, 234, 212, 0.08)' : 'rgba(255, 255, 255, 0.03)',
              border: '1px solid rgba(255, 255, 255, 0.06)',
              fontFamily: '"Inter", -apple-system, system-ui, sans-serif',
            }}
          >
            <span className="text-sm font-bold text-foreground truncate max-w-[200px] tracking-tight">
              {currentSymbol}
            </span>
            <ChevronDown className={`w-3.5 h-3.5 text-muted-foreground/70 flex-shrink-0 transition-transform duration-200 ${searchOpen ? 'rotate-180' : ''}`} />
          </button>

          {/* Dropdown */}
          {searchOpen && (
            <div className="absolute top-full left-0 z-50 w-72 glass-card-strong rounded-xl mt-1 overflow-hidden animate-fade-slide-up">
              <div className="flex items-center gap-2 px-3 py-3 border-b border-border/20">
                <Search className="w-3.5 h-3.5 text-muted-foreground/60" />
                <input
                  autoFocus
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Search symbol..."
                  className="bg-transparent text-xs text-foreground placeholder:text-muted-foreground/40 outline-none flex-1 font-sans"
                />
              </div>
              {/* Stock / Crypto tabs */}
              <div className="flex border-b border-border/15 px-1 pt-1">
                <button
                  onClick={() => setMode('stocks')}
                  className={`flex-1 px-3 py-2 text-[11px] font-semibold rounded-t-lg transition-all ${
                    mode === 'stocks' ? 'text-primary bg-primary/8 border-b-2 border-primary' : 'text-muted-foreground/60 hover:text-foreground/70'
                  }`}
                >
                  Stocks
                </button>
                <button
                  onClick={() => setMode('crypto')}
                  className={`flex-1 px-3 py-2 text-[11px] font-semibold rounded-t-lg transition-all ${
                    mode === 'crypto' ? 'text-primary bg-primary/8 border-b-2 border-primary' : 'text-muted-foreground/60 hover:text-foreground/70'
                  }`}
                >
                  Crypto
                </button>
              </div>
              <div className="max-h-64 overflow-y-auto scrollbar-thin py-1">
                {mode === 'stocks' ? (
                  filteredWatchlist.length > 0 ? filteredWatchlist.map(item => (
                    <button
                      key={item.symbol}
                      onClick={() => {
                        setSelectedSymbol(item.symbol);
                        setSearchOpen(false);
                        setSearchQuery('');
                      }}
                      className={`w-full text-left px-3 py-3 text-xs hover:bg-accent/20 transition-colors flex items-center justify-between ${
                        selectedSymbol === item.symbol ? 'text-primary bg-primary/5' : 'text-foreground'
                      }`}
                    >
                      <span className="font-sans font-semibold">{item.symbol}</span>
                      {item.price > 0 && (
                        <span className="text-[10px] text-muted-foreground/60 font-mono">₹{item.price.toLocaleString('en-IN', { maximumFractionDigits: 1 })}</span>
                      )}
                    </button>
                  )) : (
                    <div className="px-3 py-6 text-[11px] text-muted-foreground/40 text-center">
                      Add stocks to watchlist first
                    </div>
                  )
                ) : (
                  filteredCrypto.map(p => (
                    <button
                      key={p.symbol}
                      onClick={() => {
                        setSelectedPair(p.symbol);
                        setSearchOpen(false);
                        setSearchQuery('');
                      }}
                      className={`w-full text-left px-3 py-3 text-xs hover:bg-accent/20 transition-colors font-sans font-semibold ${
                        selectedPair === p.symbol ? 'text-primary bg-primary/5' : 'text-foreground'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <ExplainChartButton
            symbol={mode === 'stocks' ? selectedSymbol : selectedPair}
            mode={mode}
          />
          {isAndroid && (
            <button
              onClick={toggleLandscape}
              className="w-9 h-9 rounded-full flex items-center justify-center text-muted-foreground/80 hover:text-foreground transition-all active:scale-90"
              style={{
                background: 'rgba(255,255,255,0.04)',
                border: '1px solid rgba(255,255,255,0.07)',
              }}
              title="Landscape"
              aria-label="Toggle landscape"
            >
              <Smartphone className="w-4 h-4 rotate-90" />
            </button>
          )}
        </div>
      </div>

      {/* Chart area */}
      <div className="flex-1 min-h-0 overflow-hidden" style={{ overscrollBehavior: 'none' }}>
        <div className="h-full w-full min-w-0 min-h-0 relative" style={{ touchAction: 'none' }}>
          {mode === 'stocks' ? <TradingChart toolbarLeft /> : <CryptoChart toolbarLeft />}
        </div>
      </div>

      {/* Close search overlay */}
      {searchOpen && (
        <div
          className="fixed inset-0 z-10 bg-black/20"
          onClick={() => { setSearchOpen(false); setSearchQuery(''); }}
        />
      )}
    </div>
  );
}
