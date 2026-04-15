import { useTradingStore } from '@/stores/tradingStore';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { getUsdToInrRate } from '@/lib/exchangeRate';
import { Search, X, Star, BookmarkPlus } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';

interface MasterStock {
  symbol: string;
  name: string;
  yahoo_symbol: string;
  stock_type: string;
}

const INDIAN_INDICES = ['^NSEI', '^BSESN', '^NSEBANK'];
const isIndianSymbol = (yahooSymbol?: string) => {
  if (!yahooSymbol) return false;
  return yahooSymbol.endsWith('.NS') || yahooSymbol.endsWith('.BO') || INDIAN_INDICES.includes(yahooSymbol);
};

export default function Watchlist() {
  const { watchlist, selectedSymbol, setSelectedSymbol, updatePrice, loadUserWatchlist, watchlistLoaded, marketRegion } = useTradingStore();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [showSearchModal, setShowSearchModal] = useState(false);
  const [masterStocks, setMasterStocks] = useState<MasterStock[]>([]);
  const [modalSearch, setModalSearch] = useState('');
  const [userSymbols, setUserSymbols] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState<string | null>(null);
  const [usdToInr, setUsdToInr] = useState<number>(85.5);

  useEffect(() => {
    if (!watchlistLoaded) loadUserWatchlist();
  }, [watchlistLoaded]);

  useEffect(() => {
    setUserSymbols(new Set(watchlist.map(w => w.symbol)));
  }, [watchlist]);

  useEffect(() => {
    getUsdToInrRate().then(setUsdToInr);
    const id = setInterval(() => getUsdToInrRate().then(setUsdToInr), 60000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (watchlist.length === 0) return;
    const fetchAll = async () => {
      for (let i = 0; i < watchlist.length; i += 5) {
        const batch = watchlist.slice(i, i + 5);
        await Promise.allSettled(
          batch.map(async (item) => {
            try {
              const data = await fetchYahooFinanceData(item.symbol, '1D');
              if (data.regularMarketPrice) {
                updatePrice(item.symbol, data.regularMarketPrice, data.previousClose || data.regularMarketPrice);
              }
            } catch (e) {
              console.warn(`Failed to fetch ${item.symbol}:`, e);
            }
          })
        );
      }
    };
    fetchAll();
    const interval = setInterval(fetchAll, 60000);
    return () => clearInterval(interval);
  }, [watchlist.length]);

  useEffect(() => {
    if (!showSearchModal) return;
    (async () => {
      const isIndian = marketRegion === 'IN';
      const { data } = await supabase
        .from('watchlist_stocks')
        .select('symbol, name, yahoo_symbol, stock_type')
        .eq('is_active', true)
        .order('symbol');
      if (data) {
        const filtered = data.filter(s => {
          const isIndianStock = isIndianSymbol(s.yahoo_symbol);
          return isIndian ? isIndianStock : !isIndianStock;
        });
        setMasterStocks(filtered);
      }
    })();
  }, [showSearchModal, marketRegion]);

  const handleAdd = async (stock: MasterStock) => {
    setAdding(stock.symbol);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    await supabase.from('user_watchlist').insert({ user_id: user.id, symbol: stock.symbol });
    await loadUserWatchlist();
    setAdding(null);
  };

  const handleRemove = async (symbol: string) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    await supabase.from('user_watchlist').delete().eq('user_id', user.id).eq('symbol', symbol);
    await loadUserWatchlist();
  };

  const regionFiltered = watchlist.filter(item => {
    const isIndian = isIndianSymbol(item.yahooSymbol);
    return marketRegion === 'IN' ? isIndian : !isIndian;
  });

  const filtered = search
    ? regionFiltered.filter(i => i.symbol.toLowerCase().includes(search.toLowerCase()) || i.name.toLowerCase().includes(search.toLowerCase()))
    : regionFiltered;

  const filteredMaster = modalSearch
    ? masterStocks.filter(s => s.symbol.toLowerCase().includes(modalSearch.toLowerCase()) || s.name.toLowerCase().includes(modalSearch.toLowerCase()))
    : masterStocks;

  const displayPrice = (item: { price: number; yahooSymbol?: string }) => {
    const isUS = !isIndianSymbol(item.yahooSymbol);
    const price = isUS ? item.price * usdToInr : item.price;
    return '₹' + price.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };

  return (
    <div className="flex flex-col h-full rounded-2xl bg-card/40 overflow-hidden">
      {/* Header */}
      <div className="px-4 py-2.5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-[12px] font-semibold text-foreground/80">Watchlist</span>
          <span className="text-[9px] text-muted-foreground/40 font-mono">{marketRegion === 'IN' ? '🇮🇳 NSE' : '🇺🇸 US'}</span>
        </div>
        <div className="flex items-center gap-2">
          {marketRegion === 'US' && (
            <span className="text-[8px] text-muted-foreground/40 font-mono">1 USD = ₹{usdToInr.toFixed(2)}</span>
          )}
          <button
            onClick={() => setShowSearchModal(true)}
            className="p-1.5 rounded-lg hover:bg-card/60 transition-colors text-muted-foreground/50 hover:text-foreground"
            title="Search & add stocks"
          >
            <Search className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Quick filter */}
      {regionFiltered.length > 0 && (
        <div className="px-3 pb-2">
          <div className="flex items-center gap-2 bg-card/30 rounded-xl px-3 py-1.5">
            <Search className="w-3 h-3 text-muted-foreground/30" />
            <input
              type="text"
              placeholder="Filter…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="bg-transparent text-xs text-foreground placeholder:text-muted-foreground/30 outline-none flex-1"
            />
          </div>
        </div>
      )}

      <div className="flex-1 overflow-y-auto scrollbar-thin">
        {regionFiltered.length === 0 && (
          <div className="p-6 text-center">
            <Star className="w-8 h-8 text-muted-foreground/20 mx-auto mb-2" />
            <p className="text-xs text-muted-foreground/50 mb-2">
              No {marketRegion === 'IN' ? 'Indian' : 'US'} stocks in your watchlist
            </p>
            <button
              onClick={() => setShowSearchModal(true)}
              className="text-xs text-primary/70 hover:text-primary font-medium transition-colors"
            >
              Search & add stocks
            </button>
          </div>
        )}
        {filtered.map(item => (
          <div
            key={item.symbol}
            className={`group w-full flex items-center justify-between px-4 py-2.5 transition-all duration-150 cursor-pointer hover:bg-card/60 ${
              selectedSymbol === item.symbol ? 'bg-primary/5' : ''
            }`}
            onClick={() => navigate(`/stock/${item.symbol}`)}
          >
            <div className="text-left min-w-0">
              <div className="font-mono text-[11px] font-bold text-foreground/85 truncate">{item.symbol}</div>
              <span className="text-[9px] text-muted-foreground/40 truncate block">{item.name}</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="text-right flex-shrink-0">
                {item.price === 0 ? (
                  <div className="text-[10px] text-muted-foreground/30 animate-pulse">…</div>
                ) : (
                  <>
                    <div className="font-mono text-[11px] font-semibold text-foreground/80">
                      {displayPrice(item)}
                    </div>
                    <div className={`font-mono text-[10px] font-semibold ${item.change >= 0 ? 'text-gain' : 'text-loss'}`}>
                      {item.change >= 0 ? '+' : ''}{item.changePercent.toFixed(2)}%
                    </div>
                  </>
                )}
              </div>
              <button
                onClick={(e) => { e.stopPropagation(); handleRemove(item.symbol); }}
                className="opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground/30 hover:text-loss"
                title="Remove from watchlist"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          </div>
        ))}
        {filtered.length === 0 && regionFiltered.length > 0 && (
          <div className="p-4 text-center text-xs text-muted-foreground/40">No matching stocks</div>
        )}
      </div>

      {/* Search & Add Modal */}
      <Dialog open={showSearchModal} onOpenChange={setShowSearchModal}>
        <DialogContent className="max-w-md max-h-[70vh] flex flex-col rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base">
              Search {marketRegion === 'IN' ? 'Indian (NSE)' : 'US'} Stocks
            </DialogTitle>
          </DialogHeader>
          <div className="flex items-center gap-2 bg-card/40 rounded-xl px-3 py-2">
            <Search className="w-4 h-4 text-muted-foreground/40" />
            <input
              type="text"
              placeholder="Search by name or symbol…"
              value={modalSearch}
              onChange={(e) => setModalSearch(e.target.value)}
              className="bg-transparent text-sm text-foreground placeholder:text-muted-foreground/30 outline-none flex-1"
              autoFocus
            />
          </div>
          <p className="text-[11px] text-muted-foreground/40">{masterStocks.length} {marketRegion === 'IN' ? 'NSE' : 'US'} stocks available</p>
          <div className="flex-1 overflow-y-auto -mx-6 px-6 space-y-0.5 min-h-0">
            {filteredMaster.map(stock => {
              const isAdded = userSymbols.has(stock.symbol);
              return (
                <div
                  key={stock.symbol}
                  className="flex items-center justify-between py-2.5 px-2 rounded-xl hover:bg-card/40 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-mono text-sm font-semibold text-foreground">{stock.symbol}</div>
                    <div className="text-xs text-muted-foreground/50 truncate">{stock.name}</div>
                  </div>
                  {isAdded ? (
                    <button
                      onClick={() => handleRemove(stock.symbol)}
                      className="text-xs text-loss/70 hover:text-loss font-medium px-3 py-1.5 rounded-lg bg-loss/5 transition-colors flex items-center gap-1"
                    >
                      <X className="w-3 h-3" />
                      Remove
                    </button>
                  ) : (
                    <button
                      onClick={() => handleAdd(stock)}
                      disabled={adding === stock.symbol}
                      className="text-xs text-primary/70 hover:text-primary font-medium px-3 py-1.5 rounded-lg bg-primary/5 hover:bg-primary/10 transition-colors disabled:opacity-50 flex items-center gap-1"
                    >
                      <BookmarkPlus className="w-3 h-3" />
                      {adding === stock.symbol ? 'Adding…' : 'Add'}
                    </button>
                  )}
                </div>
              );
            })}
            {filteredMaster.length === 0 && (
              <div className="py-8 text-center text-sm text-muted-foreground/40">
                No {marketRegion === 'IN' ? 'NSE' : 'US'} stocks found
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}