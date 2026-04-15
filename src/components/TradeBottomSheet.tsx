import { useState, useEffect } from 'react';
import { X, TrendingUp, TrendingDown, AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import { useTradingStore } from '@/stores/tradingStore';
import { toast } from 'sonner';

interface Props {
  open: boolean;
  onClose: () => void;
  side: 'buy' | 'sell';
  symbol: string;
  price: number;
  stockName: string;
}

export default function TradeBottomSheet({ open, onClose, side, symbol, price, stockName }: Props) {
  const { balance, positions, executeTrade, loadFromDB } = useTradingStore();
  const [quantity, setQuantity] = useState('1');
  const [processing, setProcessing] = useState(false);
  const [success, setSuccess] = useState(false);

  const position = positions.find(p => p.symbol === symbol);
  const heldQty = position?.quantity || 0;
  const qty = Number(quantity) || 0;
  const total = price * qty;
  const isBuy = side === 'buy';

  const canExecute = qty > 0 && price > 0 && (
    isBuy ? total <= balance : (heldQty > 0 && qty <= heldQty)
  );

  const errorMsg = qty > 0 ? (
    isBuy && total > balance ? 'Insufficient balance' :
    !isBuy && heldQty === 0 ? 'No shares to sell' :
    !isBuy && qty > heldQty ? `Max ${heldQty} shares available` :
    null
  ) : null;

  useEffect(() => {
    if (open) {
      setQuantity('1');
      setProcessing(false);
      setSuccess(false);
      loadFromDB();
    }
  }, [open]);

  if (!open) return null;

  const handleConfirm = async () => {
    if (!canExecute || processing) return;
    setProcessing(true);
    try {
      await executeTrade(symbol, side, price, qty);
      setSuccess(true);
      toast.success(`${isBuy ? 'Buy' : 'Sell'} order executed`);
      setTimeout(() => { onClose(); }, 1200);
    } catch {
      toast.error('Order failed. Try again.');
      setProcessing(false);
    }
  };

  const quickQty = isBuy
    ? [1, 5, 10, 25]
    : [Math.floor(heldQty * 0.25), Math.floor(heldQty * 0.5), Math.floor(heldQty * 0.75), heldQty].filter(v => v > 0);

  return (
    <div className="fixed inset-0 z-[200] flex items-end justify-center">
      <div className="absolute inset-0 bg-background/80 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-md rounded-t-3xl bg-card border-t border-border/30 safe-area-bottom animate-in slide-in-from-bottom-4 duration-300">
        {/* Success overlay */}
        {success && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center rounded-t-3xl bg-card/95 backdrop-blur-sm animate-in fade-in duration-300">
            <div className={`w-16 h-16 rounded-full flex items-center justify-center mb-4 ${isBuy ? 'bg-gain/10' : 'bg-loss/10'}`}>
              <CheckCircle2 className={`w-8 h-8 ${isBuy ? 'text-gain' : 'text-loss'}`} />
            </div>
            <p className="text-lg font-bold text-foreground">Order Executed</p>
            <p className="text-sm text-muted-foreground mt-1">{qty} {symbol} {isBuy ? 'bought' : 'sold'}</p>
          </div>
        )}

        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-5 pb-3">
          <div className="flex items-center gap-2.5">
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${isBuy ? 'bg-gain/10' : 'bg-loss/10'}`}>
              {isBuy ? <TrendingUp className="w-4.5 h-4.5 text-gain" /> : <TrendingDown className="w-4.5 h-4.5 text-loss" />}
            </div>
            <div>
              <h2 className="text-base font-bold text-foreground">{isBuy ? 'Buy' : 'Sell'} {symbol}</h2>
              <p className="text-[10px] text-muted-foreground/50">{stockName}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 rounded-full hover:bg-muted/30 transition-colors">
            <X className="w-4 h-4 text-muted-foreground" />
          </button>
        </div>

        <div className="px-5 pb-5 space-y-4">
          {/* Price */}
          <div className="flex items-center justify-between rounded-xl bg-muted/20 px-4 py-3">
            <span className="text-[10px] text-muted-foreground/50 uppercase tracking-wider font-semibold">Market Price</span>
            <span className="font-mono text-lg font-bold text-foreground">
              ₹{price.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>

          {/* Quantity */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-[10px] text-muted-foreground/50 uppercase tracking-wider font-semibold">Quantity</label>
              {!isBuy && heldQty > 0 && (
                <span className="text-[10px] text-muted-foreground/40 font-mono">Held: {heldQty}</span>
              )}
            </div>
            <input
              type="number"
              min="1"
              step="1"
              value={quantity}
              onChange={e => setQuantity(e.target.value)}
              className="w-full bg-muted/20 rounded-xl px-4 py-3 font-mono text-lg font-bold text-foreground border border-border/20 focus:outline-none focus:ring-2 focus:ring-primary/20 transition-all"
              autoFocus
            />
            {/* Quick qty pills */}
            {quickQty.length > 0 && (
              <div className="flex gap-2">
                {quickQty.map((q, i) => (
                  <button
                    key={i}
                    onClick={() => setQuantity(String(q))}
                    className={`flex-1 py-1.5 rounded-lg text-[11px] font-semibold transition-all border ${
                      Number(quantity) === q
                        ? 'border-primary/30 bg-primary/10 text-primary'
                        : 'border-border/20 text-muted-foreground/50 hover:bg-muted/20'
                    }`}
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Summary */}
          <div className="space-y-2 rounded-xl bg-muted/10 p-4">
            <div className="flex justify-between text-xs">
              <span className="text-muted-foreground/50">Order Value</span>
              <span className="font-mono font-bold text-foreground">
                ₹{total.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </span>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-muted-foreground/50">Available Balance</span>
              <span className="font-mono text-muted-foreground/70">
                ₹{balance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </span>
            </div>
            {isBuy && qty > 0 && (
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground/50">Balance After</span>
                <span className={`font-mono font-semibold ${total > balance ? 'text-loss' : 'text-foreground/70'}`}>
                  ₹{(balance - total).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </span>
              </div>
            )}
          </div>

          {/* Error */}
          {errorMsg && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-loss/5 border border-loss/10">
              <AlertCircle className="w-3.5 h-3.5 text-loss flex-shrink-0" />
              <span className="text-[11px] text-loss font-medium">{errorMsg}</span>
            </div>
          )}

          {/* CTA */}
          <button
            onClick={handleConfirm}
            disabled={!canExecute || processing}
            className={`w-full py-4 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 transition-all active:scale-[0.98] disabled:opacity-30 disabled:cursor-not-allowed ${
              isBuy
                ? 'bg-gradient-to-r from-gain to-emerald-500 text-white shadow-lg shadow-gain/20'
                : 'bg-gradient-to-r from-loss to-rose-500 text-white shadow-lg shadow-loss/20'
            }`}
          >
            {processing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                {isBuy ? <TrendingUp className="w-4 h-4" /> : <TrendingDown className="w-4 h-4" />}
                Confirm {isBuy ? 'Buy' : 'Sell'}
              </>
            )}
          </button>

          {/* Disclaimer */}
          <p className="text-[9px] text-center text-muted-foreground/30">
            Virtual trading only · No real money involved
          </p>
        </div>
      </div>
    </div>
  );
}
