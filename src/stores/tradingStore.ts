import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { supabase } from '@/integrations/supabase/client';
import { OptionContract, settleOptionValue } from '@/lib/fno';

export interface Position {
  id: string;
  symbol: string;
  side: 'long' | 'short';
  entryPrice: number;
  quantity: number;
  currentPrice: number;
  timestamp: number;
  instrumentType?: 'stock' | 'option';
  lotSize?: number;
  option?: OptionContract;
}

export interface Trade {
  id: string;
  symbol: string;
  side: 'buy' | 'sell';
  price: number;
  quantity: number;
  total: number;
  timestamp: number;
  pnl?: number;
  instrumentType?: 'stock' | 'option';
  lotSize?: number;
}

export interface WatchlistItem {
  symbol: string;
  name: string;
  price: number;
  change: number;
  changePercent: number;
  volume: string;
  type: 'stock' | 'crypto';
  yahooSymbol: string;
}



interface TradingState {
  balance: number;
  initialBalance: number;
  positions: Position[];
  trades: Trade[];
  selectedSymbol: string;
  selectedTimeframe: string;
  watchlist: WatchlistItem[];
  watchlistLoaded: boolean;
  currentChartPrice: number;
  marketRegion: 'IN' | 'US';
  assetMode: 'stocks' | 'fno';
  selectedOption: OptionContract | null;
  setSelectedSymbol: (symbol: string) => void;
  setSelectedTimeframe: (tf: string) => void;
  setMarketRegion: (region: 'IN' | 'US') => void;
  setAssetMode: (mode: 'stocks' | 'fno') => void;
  setSelectedOption: (contract: OptionContract | null) => void;
  executeTrade: (symbol: string, side: 'buy' | 'sell', price: number, quantity: number) => void;
  executeOptionTrade: (contract: OptionContract, side: 'buy' | 'sell', premium: number, lots: number) => void;
  updateOptionPremiums: (spot: number, contracts?: OptionContract[]) => void;
  closePosition: (positionId: string) => void;
  updatePrice: (symbol: string, price: number, prevClose: number) => void;
  loadWatchlistFromDB: () => Promise<void>;
  loadUserWatchlist: () => Promise<void>;
  loadFromDB: () => Promise<void>;
}



async function getUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getUser();
  return data.user?.id ?? null;
}

export const useTradingStore = create<TradingState>()(persist((set, get) => ({
  balance: 1000000,
  initialBalance: 1000000,
  positions: [],
  trades: [],
  selectedSymbol: 'NIFTY 50',
  selectedTimeframe: '1D',
  watchlist: [],
  watchlistLoaded: false,
  currentChartPrice: 0,
  marketRegion: 'IN',
  assetMode: 'stocks',
  selectedOption: null,

  setSelectedSymbol: (symbol) => set({ selectedSymbol: symbol, currentChartPrice: 0 }),
  setSelectedTimeframe: (tf) => set({ selectedTimeframe: tf }),
  setMarketRegion: (region) => set({ marketRegion: region }),
  setAssetMode: (mode) => set({ assetMode: mode }),
  setSelectedOption: (contract) => set({ selectedOption: contract }),

  loadWatchlistFromDB: async () => {
    try {
      const { data, error } = await supabase
        .from('watchlist_stocks')
        .select('*')
        .eq('is_active', true)
        .order('symbol');
      if (error) throw error;
      if (data) {
        const watchlist: WatchlistItem[] = data.map((d: any) => ({
          symbol: d.symbol,
          name: d.name,
          price: 0,
          change: 0,
          changePercent: 0,
          volume: '—',
          type: d.stock_type as 'stock' | 'crypto',
          yahooSymbol: d.yahoo_symbol,
        }));
        set({ watchlist, watchlistLoaded: true });
      }
    } catch (e) {
      console.error('Failed to load watchlist from DB:', e);
    }
  },

  loadUserWatchlist: async () => {
    try {
      const userId = await getUserId();
      if (!userId) return;

      // Get user's personal watchlist symbols ordered by sort_order
      const { data: userItems, error: uwError } = await supabase
        .from('user_watchlist')
        .select('symbol, sort_order')
        .eq('user_id', userId)
        .order('sort_order', { ascending: true })
        .order('added_at', { ascending: true });
      if (uwError) throw uwError;

      if (!userItems || userItems.length === 0) {
        set({ watchlist: [], watchlistLoaded: true });
        return;
      }

      const symbols = userItems.map(u => u.symbol);

      // Get stock details from master list
      const { data: stocks, error: sError } = await supabase
        .from('watchlist_stocks')
        .select('*')
        .in('symbol', symbols)
        .eq('is_active', true);
      if (sError) throw sError;

      const stockMap = new Map((stocks || []).map((d: any) => [d.symbol, d]));
      const watchlist: WatchlistItem[] = symbols
        .map(s => stockMap.get(s))
        .filter(Boolean)
        .map((d: any) => ({
          symbol: d.symbol,
          name: d.name,
          price: 0,
          change: 0,
          changePercent: 0,
          volume: '—',
          type: d.stock_type as 'stock' | 'crypto',
          yahooSymbol: d.yahoo_symbol,
        }));
      set({ watchlist, watchlistLoaded: true });
    } catch (e) {
      console.error('Failed to load user watchlist:', e);
    }
  },

  loadFromDB: async () => {
    try {
      const userId = await getUserId();
      if (!userId) return;

      const { data: balData } = await supabase
        .from('portfolio_balance')
        .select('*')
        .eq('market', 'stock')
        .eq('user_id', userId)
        .single();
      if (balData) {
        set({ balance: Number(balData.balance), initialBalance: Number(balData.initial_balance) });
      }

      const { data: posData } = await supabase
        .from('paper_positions')
        .select('*')
        .eq('market', 'stock')
        .eq('user_id', userId);
      if (posData) {
        set({
          positions: posData.map((p: any) => ({
            id: p.id,
            symbol: p.symbol,
            side: p.side as 'long' | 'short',
            entryPrice: Number(p.entry_price),
            quantity: Number(p.quantity),
            currentPrice: Number(p.current_price) > 0 ? Number(p.current_price) : Number(p.entry_price),
            timestamp: new Date(p.created_at).getTime(),
          })),
        });
      }

      const { data: tradeData } = await supabase
        .from('paper_trades')
        .select('*')
        .eq('market', 'stock')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(50);
      if (tradeData) {
        set({
          trades: tradeData.map((t: any) => ({
            id: t.id,
            symbol: t.symbol,
            side: t.side as 'buy' | 'sell',
            price: Number(t.price),
            quantity: Number(t.quantity),
            total: Number(t.total),
            timestamp: new Date(t.created_at).getTime(),
            pnl: t.pnl ? Number(t.pnl) : undefined,
          })),
        });
      }
    } catch (e) {
      console.error('Failed to load from DB:', e);
    }
  },

  updatePrice: (symbol, price, prevClose) => {
    const state = get();
    const updates: any = {
      watchlist: state.watchlist.map(item =>
        item.symbol === symbol
          ? {
              ...item,
              price,
              change: price - prevClose,
              changePercent: prevClose ? ((price - prevClose) / prevClose) * 100 : 0,
            }
          : item
      ),
      positions: state.positions.map(pos =>
        pos.symbol === symbol ? { ...pos, currentPrice: price } : pos
      ),
    };
    if (symbol === state.selectedSymbol) {
      updates.currentChartPrice = price;
    }
    set(updates);
  },

  updateOptionPremiums: (spot, contracts) => {
    const state = get();
    const byId = new Map((contracts || []).map(c => [c.id, c]));
    set({
      selectedOption: state.selectedOption
        ? (byId.get(state.selectedOption.id) || { ...state.selectedOption, premium: state.selectedOption.premium, spot })
        : null,
      positions: state.positions.map(pos => {
        if (pos.instrumentType !== 'option' || !pos.option) return pos;
        const fresh = byId.get(pos.option.id);
        const isExpired = new Date(`${pos.option.expiry}T15:30:00+05:30`).getTime() <= Date.now();
        const currentPrice = isExpired ? settleOptionValue(pos.option, spot) : (fresh?.premium ?? pos.currentPrice);
        return { ...pos, currentPrice, option: fresh || { ...pos.option, spot, premium: currentPrice } };
      }).filter(pos => !(pos.instrumentType === 'option' && pos.currentPrice <= 0 && new Date(`${pos.option?.expiry}T15:30:00+05:30`).getTime() <= Date.now())),
    });
  },

  executeTrade: async (symbol, side, price, quantity) => {
    const userId = await getUserId();
    if (!userId) return;

    const total = price * quantity;
    const state = get();

    if (side === 'buy' && total > state.balance) return;

    const trade: Trade = {
      id: crypto.randomUUID(),
      symbol, side, price, quantity, total,
      timestamp: Date.now(),
    };

    if (side === 'buy') {
      const position: Position = {
        id: crypto.randomUUID(),
        symbol, side: 'long', entryPrice: price, quantity, currentPrice: price,
        timestamp: Date.now(),
      };
      const newBalance = state.balance - total;
      set({
        balance: newBalance,
        positions: [...state.positions, position],
        trades: [trade, ...state.trades],
      });

      await Promise.all([
        supabase.from('paper_trades').insert({ id: trade.id, symbol, side, price, quantity, total, market: 'stock', currency: 'INR', user_id: userId }),
        supabase.from('paper_positions').insert({ id: position.id, symbol, side: 'long', entry_price: price, quantity, current_price: price, market: 'stock', currency: 'INR', user_id: userId }),
        supabase.from('portfolio_balance').update({ balance: newBalance, updated_at: new Date().toISOString() }).eq('market', 'stock').eq('user_id', userId),
      ]);
    } else {
      const pos = state.positions.find(p => p.symbol === symbol);
      if (!pos) return;
      if (quantity > pos.quantity) return;

      const sellTotal = price * quantity;
      const pnl = (price - pos.entryPrice) * quantity;
      trade.pnl = pnl;
      trade.total = sellTotal;
      const remainingQty = pos.quantity - quantity;
      const newBalance = state.balance + sellTotal;

      if (remainingQty <= 0) {
        set({
          balance: newBalance,
          positions: state.positions.filter(p => p.id !== pos.id),
          trades: [trade, ...state.trades],
        });
        await Promise.all([
          supabase.from('paper_trades').insert({ id: trade.id, symbol, side, price, quantity, total: sellTotal, pnl, market: 'stock', currency: 'INR', user_id: userId }),
          supabase.from('paper_positions').delete().eq('id', pos.id),
          supabase.from('portfolio_balance').update({ balance: newBalance, updated_at: new Date().toISOString() }).eq('market', 'stock').eq('user_id', userId),
        ]);
      } else {
        set({
          balance: newBalance,
          positions: state.positions.map(p => p.id === pos.id ? { ...p, quantity: remainingQty } : p),
          trades: [trade, ...state.trades],
        });
        await Promise.all([
          supabase.from('paper_trades').insert({ id: trade.id, symbol, side, price, quantity, total: sellTotal, pnl, market: 'stock', currency: 'INR', user_id: userId }),
          supabase.from('paper_positions').update({ quantity: remainingQty }).eq('id', pos.id),
          supabase.from('portfolio_balance').update({ balance: newBalance, updated_at: new Date().toISOString() }).eq('market', 'stock').eq('user_id', userId),
        ]);
      }
    }
  },

  executeOptionTrade: async (contract, side, premium, lots) => {
    const total = premium * contract.lotSize * lots;
    const state = get();
    if (side === 'sell') return;
    if (total > state.balance || lots <= 0) return;
    const trade: Trade = {
      id: crypto.randomUUID(), symbol: `${contract.symbol} ${contract.strike} ${contract.type}`, side: 'buy',
      price: premium, quantity: lots, total, timestamp: Date.now(), instrumentType: 'option', lotSize: contract.lotSize,
    };
    const position: Position = {
      id: crypto.randomUUID(), symbol: trade.symbol, side: 'long', entryPrice: premium, quantity: lots,
      currentPrice: premium, timestamp: Date.now(), instrumentType: 'option', lotSize: contract.lotSize, option: contract,
    };
    set({ balance: state.balance - total, positions: [...state.positions, position], trades: [trade, ...state.trades] });
  },

  closePosition: async (positionId) => {
    const userId = await getUserId();
    if (!userId) return;

    const state = get();
    const pos = state.positions.find(p => p.id === positionId);
    if (!pos) return;
    const multiplier = pos.instrumentType === 'option' ? (pos.lotSize || pos.option?.lotSize || 1) : 1;
    const pnl = (pos.currentPrice - pos.entryPrice) * multiplier * pos.quantity;
    const trade: Trade = {
      id: crypto.randomUUID(),
      symbol: pos.symbol, side: 'sell',
      price: pos.currentPrice, quantity: pos.quantity,
      total: pos.currentPrice * multiplier * pos.quantity,
      timestamp: Date.now(), pnl, instrumentType: pos.instrumentType, lotSize: pos.lotSize,
    };
    const newBalance = state.balance + trade.total;
    set({
      balance: newBalance,
      positions: state.positions.filter(p => p.id !== positionId),
      trades: [trade, ...state.trades],
    });

    await Promise.all([
      supabase.from('paper_trades').insert({ id: trade.id, symbol: pos.symbol, side: 'sell', price: pos.currentPrice, quantity: pos.quantity, total: trade.total, pnl, market: 'stock', currency: 'INR', user_id: userId }),
      supabase.from('paper_positions').delete().eq('id', positionId),
      supabase.from('portfolio_balance').update({ balance: newBalance, updated_at: new Date().toISOString() }).eq('market', 'stock').eq('user_id', userId),
    ]);
  },
}), {
  name: 'trading-store',
  partialize: (state) => ({
    balance: state.balance,
    initialBalance: state.initialBalance,
    positions: state.positions,
    trades: state.trades,
    selectedSymbol: state.selectedSymbol,
    selectedTimeframe: state.selectedTimeframe,
    watchlist: state.watchlist,
    watchlistLoaded: state.watchlistLoaded,
    marketRegion: state.marketRegion,
    assetMode: state.assetMode,
    selectedOption: state.selectedOption,
  }),
}));
