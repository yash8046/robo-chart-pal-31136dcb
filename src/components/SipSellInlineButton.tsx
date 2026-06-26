import { useState } from 'react';
import { AlertTriangle, Clock } from 'lucide-react';
import GlassPopup, { GlassButton } from '@/components/ui/glass-popup';
import { useSellSipUnits } from '@/hooks/useSipData';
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
 * Glassmorphic SIP sell confirmation popup. Reused across Portfolio and
 * detail pages so SIP units are NEVER routed through TradeBottomSheet
 * (which thinks of paper-trade positions and shows raw USD prices).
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
  const [popupOpen, setPopupOpen] = useState(false);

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

  const proceeds = price * quantity;

  const triggerClass =
    className ??
    (variant === 'cta'
      ? 'min-h-11 rounded-xl bg-loss/25 backdrop-blur-md border border-loss/45 shadow-[inset_0_1px_0_hsl(0_0%_100%/0.10)] text-xs font-bold text-loss active:scale-[0.97] transition-transform'
      : 'min-h-11 rounded-xl bg-loss/50 backdrop-blur-md border border-loss/70 shadow-[inset_0_1px_0_hsl(0_0%_100%/0.14)] py-2 text-[11px] font-bold text-loss active:scale-95 transition-transform');

  return (
    <>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setPopupOpen(true); }}
        className={triggerClass}
      >
        Sell
      </button>

      <GlassPopup
        open={popupOpen}
        onClose={() => setPopupOpen(false)}
        title={marketOpen ? 'Sell SIP Units' : `${regionLabel} Market Closed`}
        subtitle={
          marketOpen
            ? `${quantity.toFixed(4)} units of ${displayStockSymbol(symbol)}`
            : `SIP units can only be sold while the ${regionLabel} market is open.`
        }
        icon={
          marketOpen
            ? <AlertTriangle className="w-4 h-4 text-loss" />
            : <Clock className="w-4 h-4 text-warning" />
        }
        maxWidth={340}
        closeOnBackdrop={!sellSipUnits.isPending}
        swipeToClose={false}
      >
        <div className="space-y-3 pt-1">
          {marketOpen && (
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
          )}

          {!marketOpen && (
            <div
              className="rounded-xl p-3 text-[11px] text-muted-foreground leading-relaxed"
              style={{
                background: 'hsl(var(--bg-secondary) / 0.72)',
                border: '1px solid hsl(var(--border-color))',
              }}
            >
              {region === 'IN' && 'NSE trades Mon–Fri, 9:15 AM – 3:30 PM IST (excluding holidays).'}
              {region === 'US' && 'NYSE/Nasdaq trade Mon–Fri, 9:30 AM – 4:00 PM ET (excluding holidays).'}
            </div>
          )}

          <GlassButton
            variant={marketOpen ? 'danger' : 'primary'}
            disabled={!marketOpen || sellSipUnits.isPending}
            onClick={() => {
              if (!marketOpen) return;
              sellSipUnits.mutate({ holdingId, quantity, price });
              setPopupOpen(false);
            }}
          >
            {sellSipUnits.isPending ? 'Selling…' : marketOpen ? 'Confirm Sell' : 'Market Closed'}
          </GlassButton>

          <button
            onClick={() => setPopupOpen(false)}
            className="w-full py-1.5 text-[11px] transition-colors"
            style={{ color: 'hsl(var(--muted-foreground))' }}
          >
            Cancel
          </button>
        </div>
      </GlassPopup>
    </>
  );
}
