import { useState } from 'react';
import { useSipHoldings } from '@/hooks/useSipData';
import SipSellDialog from '@/components/sip/SipSellDialog';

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
 * Trigger button for the dedicated SIP sell experience.
 * The actual sell flow (live FIFO preview, percent shortcuts, queueing) lives
 * in <SipSellDialog/> so it can be reused from any surface.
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
  const [open, setOpen] = useState(false);
  const { data: holdings } = useSipHoldings();
  const holding = (holdings || []).find(h => h.id === holdingId);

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

  const triggerClass =
    className ??
    (variant === 'cta'
      ? 'min-h-11 rounded-xl bg-loss/25 backdrop-blur-md border border-loss/45 shadow-[inset_0_1px_0_hsl(0_0%_100%/0.10)] text-xs font-bold text-loss active:scale-[0.97] transition-transform'
      : 'min-h-11 rounded-xl bg-loss/50 backdrop-blur-md border border-loss/70 shadow-[inset_0_1px_0_hsl(0_0%_100%/0.14)] py-2 text-[11px] font-bold text-loss active:scale-95 transition-transform');

  return (
    <>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setOpen(true); }}
        className={triggerClass}
      >
        Sell
      </button>

      {open && (
        <SipSellDialog
          open={open}
          onClose={() => setOpen(false)}
          holdingId={holdingId}
          symbol={symbol}
          assetType={assetType}
          marketPriceInr={price}
          totalQty={Number(holding?.total_qty ?? quantity)}
          avgPrice={Number(holding?.avg_price ?? 0)}
          totalInvested={Number(holding?.total_invested ?? 0)}
        />
      )}
    </>
  );
}
