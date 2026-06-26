import { useMemo, useState } from 'react';
import { AlertTriangle, Clock, ListChecks } from 'lucide-react';
import GlassPopup, { GlassButton } from '@/components/ui/glass-popup';
import { useSellSipUnits, useQueueSipSell, useSipSellOrders, useCancelSipSellOrder } from '@/hooks/useSipData';
import { getMarketStatus } from '@/lib/tradingCalendar';
import { isMarketOpenNow } from '@/lib/sipSchedule';
import { displayStockSymbol } from '@/lib/displaySymbols';
import { formatINR } from '@/lib/exchangeRate';

interface Props {
  holdingId: string;
  quantity: number;
  /** Live market price in INR (after FX conversion for US stocks/crypto). */
  price: number;
  hasUnits: boolean;
  symbol: string;
  assetType: 'stock' | 'crypto';
  /** Visual variant — `compact` for portfolio grid, `cta` for detail page. */
  variant?: 'compact' | 'cta';
  className?: string;
}

/**
 * Glassmorphic SIP sell flow.
 * - Market OPEN  → fills immediately at live price (via useSellSipUnits)
 * - Market CLOSED → queues a limit-sell order at the user's confirmed price.
 *   sip-cron fills it at market open + 15 min when live ≥ user's price.
 */
export default function SipSellInlineButton({
  holdingId,
  quantity,
  price,
  hasUnits,
  symbol,
  assetType,
  variant = 'compact',
  className,
}: Props) {
  const sellSipUnits = useSellSipUnits();
  const queueSell = useQueueSipSell();
  const cancelOrder = useCancelSipSellOrder();
  const { data: sellOrders } = useSipSellOrders();
  const [popupOpen, setPopupOpen] = useState(false);
  const [limitPriceStr, setLimitPriceStr] = useState<string>('');

  const region: 'IN' | 'US' | 'CRYPTO' =
    assetType === 'crypto'
      ? 'CRYPTO'
      : /\.(NS|BO)$/i.test(symbol)
        ? 'IN'
        : 'US';

  const marketOpen =
    region === 'CRYPTO'
      ? true
      : getMarketStatus(region).open && isMarketOpenNow(region);

  const regionLabel = region === 'IN' ? 'Indian' : region === 'US' ? 'US' : 'Crypto';

  const queuedForThis = useMemo(
    () => (sellOrders || []).filter(o => o.holding_id === holdingId && o.status === 'queued'),
    [sellOrders, holdingId],
  );

  if (!hasUnits) {
    return (
      <button
        type="button"
        disabled
        className={
          className ??
          'min-h-11 rounded-xl bg-muted/20 py-2 text-[11px] font-bold text-muted-foreground/50'
        }
      >
        No units
      </button>
    );
  }

  const limitPrice = limitPriceStr.trim() === '' ? price : Number(limitPriceStr);
  const limitValid = Number.isFinite(limitPrice) && limitPrice > 0;
  const proceeds = (marketOpen ? price : limitPrice) * quantity;

  const triggerLabel = queuedForThis.length > 0 ? `Sell · ${queuedForThis.length} queued` : 'Sell';

  const triggerClass =
    className ??
    (variant === 'cta'
      ? 'min-h-11 rounded-xl bg-loss/25 backdrop-blur-md border border-loss/45 shadow-[inset_0_1px_0_hsl(0_0%_100%/0.10)] text-xs font-bold text-loss active:scale-[0.97] transition-transform'
      : 'min-h-11 rounded-xl bg-loss/50 backdrop-blur-md border border-loss/70 shadow-[inset_0_1px_0_hsl(0_0%_100%/0.14)] py-2 text-[11px] font-bold text-loss active:scale-95 transition-transform');

  const handleConfirm = () => {
    if (marketOpen) {
      sellSipUnits.mutate({ holdingId, quantity, price });
    } else {
      if (!limitValid) return;
      queueSell.mutate({
        holdingId,
        symbol,
        assetType,
        quantity,
        limitPrice,
      });
    }
    setPopupOpen(false);
    setLimitPriceStr('');
  };

  const busy = sellSipUnits.isPending || queueSell.isPending;

  return (
    <>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setPopupOpen(true); }}
        className={triggerClass}
      >
        {triggerLabel}
      </button>

      <GlassPopup
        open={popupOpen}
        onClose={() => setPopupOpen(false)}
        title={marketOpen ? 'Sell SIP Units' : `Queue Sell · ${regionLabel} Market Closed`}
        subtitle={
          marketOpen
            ? `${quantity.toFixed(4)} units of ${displayStockSymbol(symbol)}`
            : `Set your price — order fills automatically when market opens (+15 min) and live price ≥ your price.`
        }
        icon={
          marketOpen
            ? <AlertTriangle className="w-4 h-4 text-loss" />
            : <Clock className="w-4 h-4 text-warning" />
        }
        maxWidth={360}
        closeOnBackdrop={!busy}
        swipeToClose={false}
      >
        <div className="space-y-3 pt-1">
          {/* Existing queued orders for this holding */}
          {queuedForThis.length > 0 && (
            <div
              className="rounded-xl p-3 space-y-2"
              style={{
                background: 'hsl(var(--bg-secondary) / 0.72)',
                border: '1px solid hsl(var(--border-color))',
              }}
            >
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
                <ListChecks className="w-3.5 h-3.5 text-warning" />
                Queued sell orders
              </div>
              {queuedForThis.map(o => (
                <div key={o.id} className="flex items-center justify-between gap-2 text-[11px]">
                  <div className="font-mono text-muted-foreground">
                    {Number(o.quantity).toFixed(4)} @ {formatINR(Number(o.limit_price))}
                  </div>
                  <button
                    onClick={() => cancelOrder.mutate(o.id)}
                    disabled={cancelOrder.isPending}
                    className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-loss/20 border border-loss/40 text-loss active:scale-95 transition-transform"
                  >
                    Cancel
                  </button>
                </div>
              ))}
            </div>
          )}

          {marketOpen ? (
            <div
              className="rounded-xl p-3 space-y-1.5"
              style={{
                background: 'hsl(var(--bg-secondary) / 0.72)',
                border: '1px solid hsl(var(--border-color))',
              }}
            >
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-muted-foreground">Market price</span>
                <span className="font-mono font-semibold text-foreground">{formatINR(price)}</span>
              </div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-muted-foreground">Estimated proceeds</span>
                <span className="font-mono font-semibold text-gain">{formatINR(proceeds)}</span>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <div
                className="rounded-xl p-3 space-y-2"
                style={{
                  background: 'hsl(var(--bg-secondary) / 0.72)',
                  border: '1px solid hsl(var(--border-color))',
                }}
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-muted-foreground">Last price</span>
                  <span className="font-mono font-semibold text-foreground">{formatINR(price)}</span>
                </div>
                <label className="block">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">
                    Your sell price (INR)
                  </div>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    placeholder={price.toFixed(2)}
                    value={limitPriceStr}
                    onChange={(e) => setLimitPriceStr(e.target.value)}
                    className="w-full rounded-lg px-3 py-2 font-mono text-sm text-foreground bg-background/60 border border-border focus:outline-none focus:ring-2 focus:ring-loss/50"
                  />
                </label>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-muted-foreground">Est. proceeds @ your price</span>
                  <span className="font-mono font-semibold text-gain">
                    {limitValid ? formatINR(proceeds) : '—'}
                  </span>
                </div>
              </div>
              <div className="text-[10px] text-muted-foreground leading-relaxed px-1">
                {region === 'IN' && 'NSE trades Mon–Fri 9:15 AM – 3:30 PM IST. Fills start 15 min after open.'}
                {region === 'US' && 'NYSE/Nasdaq trade Mon–Fri 9:30 AM – 4:00 PM ET. Fills start 15 min after open.'}
              </div>
            </div>
          )}

          <GlassButton
            variant={marketOpen ? 'danger' : 'primary'}
            disabled={busy || (!marketOpen && !limitValid)}
            onClick={handleConfirm}
          >
            {busy
              ? (marketOpen ? 'Selling…' : 'Queueing…')
              : marketOpen
                ? 'Confirm Sell'
                : `Queue Sell @ ${limitValid ? formatINR(limitPrice) : '—'}`}
          </GlassButton>

          <button
            onClick={() => setPopupOpen(false)}
            className="w-full py-1.5 text-[11px] transition-colors"
            style={{ color: 'hsl(var(--muted-foreground))' }}
          >
            Close
          </button>
        </div>
      </GlassPopup>
    </>
  );
}
