import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Clock, CheckCircle2, ListChecks, ArrowLeft } from 'lucide-react';
import GlassPopup, { GlassButton } from '@/components/ui/glass-popup';
import {
  useSellSipUnits,
  useQueueSipSell,
  useSipSellOrders,
  useCancelSipSellOrder,
  useSipFifoPreview,
} from '@/hooks/useSipData';
import { getMarketStatus } from '@/lib/tradingCalendar';
import { isMarketOpenNow } from '@/lib/sipSchedule';
import { displayStockSymbol } from '@/lib/displaySymbols';
import { formatINR } from '@/lib/exchangeRate';

type Region = 'IN' | 'US' | 'CRYPTO';

interface Props {
  open: boolean;
  onClose: () => void;
  holdingId: string;
  symbol: string;
  assetType: 'stock' | 'crypto';
  /** Live market price in INR (already FX-converted upstream). */
  marketPriceInr: number;
  totalQty: number;
  avgPrice: number;
  totalInvested: number;
}

const PERCENTS = [25, 50, 75, 100] as const;

function colorClass(n: number) {
  if (n > 0) return 'text-gain';
  if (n < 0) return 'text-loss';
  return 'text-foreground';
}

export default function SipSellDialog({
  open,
  onClose,
  holdingId,
  symbol,
  assetType,
  marketPriceInr,
  totalQty,
  avgPrice,
  totalInvested,
}: Props) {
  const sellNow = useSellSipUnits();
  const queueSell = useQueueSipSell();
  const cancelOrder = useCancelSipSellOrder();
  const { data: sellOrders } = useSipSellOrders();

  const region: Region =
    assetType === 'crypto'
      ? 'CRYPTO'
      : /\.(NS|BO)$/i.test(symbol)
        ? 'IN'
        : 'US';

  const marketOpen =
    region === 'CRYPTO' ? true : getMarketStatus(region).open && isMarketOpenNow(region);

  // Reserved by previously-queued sip sell orders for this holding.
  const queuedForThis = useMemo(
    () => (sellOrders || []).filter(o => o.sip_holding_id === holdingId &&
      ['pending', 'open', 'triggered', 'executing'].includes(o.status)),
    [sellOrders, holdingId],
  );
  const reservedQty = queuedForThis.reduce((s, o) => s + Number(o.quantity || 0), 0);
  const sellableQty = Math.max(0, totalQty - reservedQty);

  const [stage, setStage] = useState<'build' | 'confirm' | 'success'>('build');
  const [unitsStr, setUnitsStr] = useState('');
  const [limitPriceStr, setLimitPriceStr] = useState('');
  const [successInfo, setSuccessInfo] = useState<{ queued: boolean; qty: number; pnl?: number; proceeds?: number } | null>(null);

  // Reset on open.
  useEffect(() => {
    if (open) {
      setStage('build');
      setUnitsStr('');
      setLimitPriceStr('');
      setSuccessInfo(null);
    }
  }, [open]);

  const units = Math.min(Number(unitsStr) || 0, sellableQty);
  const unitsValid = units > 0 && units <= sellableQty;
  const pickedPrice = marketOpen
    ? marketPriceInr
    : (Number(limitPriceStr) > 0 ? Number(limitPriceStr) : marketPriceInr);

  const { data: fifo } = useSipFifoPreview(unitsValid ? holdingId : null, units);
  const costBasis = fifo?.costBasis ?? (avgPrice * units);
  const grossProceeds = pickedPrice * units;
  const expectedPnl = grossProceeds - costBasis;
  const expectedPct = costBasis > 0 ? (expectedPnl / costBasis) * 100 : 0;
  const remainingQty = Math.max(0, totalQty - units);
  const remainingInvested = Math.max(0, totalInvested - costBasis);
  const remainingValue = remainingQty * marketPriceInr;
  const remainingPnl = remainingValue - remainingInvested;

  const currentValue = totalQty * marketPriceInr;
  const unrealized = currentValue - totalInvested;
  const unrealizedPct = totalInvested > 0 ? (unrealized / totalInvested) * 100 : 0;

  const setPercent = (pct: number) => {
    const q = (sellableQty * pct) / 100;
    // Round to a reasonable precision per asset
    setUnitsStr((Math.floor(q * 10000) / 10000).toString());
  };

  const busy = sellNow.isPending || queueSell.isPending;
  const limitValid = marketOpen || Number(limitPriceStr) > 0 || limitPriceStr.trim() === '';

  const handlePlace = async () => {
    if (!unitsValid) return;
    try {
      if (marketOpen) {
        const res = await sellNow.mutateAsync({ holdingId, quantity: units, price: marketPriceInr });
        setSuccessInfo({
          queued: false,
          qty: units,
          pnl: expectedPnl,
          proceeds: Number(res?.proceeds ?? grossProceeds),
        });
      } else {
        await queueSell.mutateAsync({
          holdingId,
          quantity: units,
          limitPrice: pickedPrice,
        });
        setSuccessInfo({ queued: true, qty: units });
      }
      setStage('success');
    } catch {
      // toast already shown by hook
    }
  };

  const sellable = sellableQty > 0;

  return (
    <GlassPopup
      open={open}
      onClose={onClose}
      title={
        stage === 'success'
          ? successInfo?.queued ? 'Order queued' : 'Order executed'
          : stage === 'confirm'
            ? marketOpen ? 'Confirm sell' : 'Confirm queued sell'
            : 'Sell SIP units'
      }
      subtitle={
        stage === 'build'
          ? `${displayStockSymbol(symbol)} · ${totalQty.toFixed(4)} units held`
          : undefined
      }
      icon={
        stage === 'success'
          ? <CheckCircle2 className="w-4 h-4 text-gain" />
          : marketOpen
            ? <AlertTriangle className="w-4 h-4 text-loss" />
            : <Clock className="w-4 h-4 text-warning" />
      }
      maxWidth={400}
      closeOnBackdrop={!busy}
      swipeToClose={false}
    >
      {/* ─────────── BUILD ─────────── */}
      {stage === 'build' && (
        <div className="space-y-3 pt-1">
          {/* Holding summary */}
          <div
            className="rounded-xl p-3 grid grid-cols-2 gap-y-1.5 gap-x-3 text-[11px]"
            style={{
              background: 'hsl(var(--bg-secondary) / 0.72)',
              border: '1px solid hsl(var(--border-color))',
            }}
          >
            <Stat label="Market price" value={formatINR(marketPriceInr)} />
            <Stat label="Avg buy" value={formatINR(avgPrice)} />
            <Stat label="Total units" value={totalQty.toFixed(4)} />
            <Stat label="Invested" value={formatINR(totalInvested)} />
            <Stat label="Current value" value={formatINR(currentValue)} />
            <Stat
              label="Unrealized P/L"
              value={`${unrealized >= 0 ? '+' : ''}${formatINR(unrealized)} (${unrealizedPct.toFixed(2)}%)`}
              valueClass={colorClass(unrealized)}
            />
          </div>

          {/* Already queued orders */}
          {queuedForThis.length > 0 && (
            <div
              className="rounded-xl p-2.5 space-y-1.5"
              style={{
                background: 'hsl(var(--bg-secondary) / 0.72)',
                border: '1px solid hsl(var(--border-color))',
              }}
            >
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
                <ListChecks className="w-3.5 h-3.5 text-warning" />
                Queued sell orders · {reservedQty.toFixed(4)} units reserved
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

          {!sellable ? (
            <div className="rounded-xl p-3 text-[11px] text-muted-foreground border border-border bg-muted/10">
              No sellable units — all units are reserved by queued orders.
            </div>
          ) : (
            <>
              {/* Units + percent */}
              <div className="space-y-2">
                <label className="block">
                  <div className="flex items-baseline justify-between mb-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                      Units to sell
                    </span>
                    <span className="text-[10px] font-mono text-muted-foreground">
                      Max {sellableQty.toFixed(4)}
                    </span>
                  </div>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.0001"
                    min="0"
                    max={sellableQty}
                    placeholder="0.0000"
                    value={unitsStr}
                    onChange={e => setUnitsStr(e.target.value)}
                    className="w-full rounded-lg px-3 py-2 font-mono text-base text-foreground bg-background/60 border border-border focus:outline-none focus:ring-2 focus:ring-loss/50"
                  />
                </label>
                <div className="grid grid-cols-4 gap-1.5">
                  {PERCENTS.map(p => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPercent(p)}
                      className="py-1.5 rounded-lg text-[11px] font-semibold bg-card/80 border border-border text-foreground active:scale-95 transition-transform"
                    >
                      {p}%
                    </button>
                  ))}
                </div>
              </div>

              {/* Limit price when market closed */}
              {!marketOpen && (
                <label className="block">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">
                    Your sell price (INR)
                  </div>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    placeholder={marketPriceInr.toFixed(2)}
                    value={limitPriceStr}
                    onChange={e => setLimitPriceStr(e.target.value)}
                    className="w-full rounded-lg px-3 py-2 font-mono text-sm text-foreground bg-background/60 border border-border focus:outline-none focus:ring-2 focus:ring-warning/50"
                  />
                  <div className="text-[10px] text-muted-foreground mt-1">
                    Fills when live price ≥ your price (15 min after open).
                  </div>
                </label>
              )}

              {/* Live preview */}
              <div
                className="rounded-xl p-3 space-y-1.5 text-[11px]"
                style={{
                  background: 'hsl(var(--bg-secondary) / 0.72)',
                  border: '1px solid hsl(var(--border-color))',
                }}
              >
                <Row label="Selling" value={`${units.toFixed(4)} units`} />
                <Row label="Gross sale value" value={formatINR(grossProceeds)} />
                <Row label="Cost basis (FIFO)" value={formatINR(costBasis)} />
                <Row
                  label="Expected P/L"
                  value={`${expectedPnl >= 0 ? '+' : ''}${formatINR(expectedPnl)} (${expectedPct.toFixed(2)}%)`}
                  valueClass={colorClass(expectedPnl)}
                />
                <div className="my-1 border-t border-border/60" />
                <Row label="Remaining units" value={remainingQty.toFixed(4)} muted />
                <Row label="Remaining invested" value={formatINR(remainingInvested)} muted />
                <Row
                  label="Remaining unrealized"
                  value={`${remainingPnl >= 0 ? '+' : ''}${formatINR(remainingPnl)}`}
                  valueClass={colorClass(remainingPnl)}
                />
              </div>

              {/* Highlight summary */}
              <div
                className="rounded-xl p-3 border"
                style={{
                  background: expectedPnl >= 0 ? 'hsl(var(--gain) / 0.10)' : 'hsl(var(--loss) / 0.10)',
                  borderColor: expectedPnl >= 0 ? 'hsl(var(--gain) / 0.35)' : 'hsl(var(--loss) / 0.35)',
                }}
              >
                <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">
                  Order summary
                </div>
                <div className="text-[13px] font-bold text-foreground">
                  Selling {units.toFixed(4)} units of {displayStockSymbol(symbol)}
                </div>
                <div className="text-[11px] font-mono text-muted-foreground mt-0.5">
                  @ {formatINR(pickedPrice)} · proceeds {formatINR(grossProceeds)}
                </div>
                <div className={`text-[12px] font-mono font-bold mt-1 ${colorClass(expectedPnl)}`}>
                  Est. P/L {expectedPnl >= 0 ? '+' : ''}{formatINR(expectedPnl)} ({expectedPct.toFixed(2)}%)
                </div>
              </div>

              <GlassButton
                variant={marketOpen ? 'danger' : 'primary'}
                disabled={!unitsValid || !limitValid}
                onClick={() => setStage('confirm')}
              >
                {marketOpen ? 'Review sell order' : 'Review queued order'}
              </GlassButton>
            </>
          )}

          <button
            onClick={onClose}
            className="w-full py-1.5 text-[11px]"
            style={{ color: 'hsl(var(--muted-foreground))' }}
          >
            Close
          </button>
        </div>
      )}

      {/* ─────────── CONFIRM ─────────── */}
      {stage === 'confirm' && (
        <div className="space-y-3 pt-1">
          <button
            onClick={() => setStage('build')}
            className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"
          >
            <ArrowLeft className="w-3 h-3" /> Edit order
          </button>

          <div className="text-[14px] font-bold text-foreground">
            Sell {units.toFixed(4)} units of {displayStockSymbol(symbol)}?
          </div>

          <div
            className="rounded-xl p-3 space-y-1.5 text-[11px]"
            style={{
              background: 'hsl(var(--bg-secondary) / 0.72)',
              border: '1px solid hsl(var(--border-color))',
            }}
          >
            <Row label={marketOpen ? 'Market price' : 'Your price'} value={formatINR(pickedPrice)} />
            <Row label="Estimated sale value" value={formatINR(grossProceeds)} />
            <Row label="Cost basis (FIFO)" value={formatINR(costBasis)} />
            <Row
              label="Estimated profit"
              value={`${expectedPnl >= 0 ? '+' : ''}${formatINR(expectedPnl)} (${expectedPct.toFixed(2)}%)`}
              valueClass={colorClass(expectedPnl)}
            />
            <Row
              label="Market status"
              value={marketOpen ? 'Open' : 'Closed'}
              valueClass={marketOpen ? 'text-gain' : 'text-warning'}
            />
          </div>

          {!marketOpen && (
            <div className="text-[11px] text-muted-foreground leading-relaxed">
              Your order will be queued and automatically executed when the market opens and live price ≥ {formatINR(pickedPrice)}.
            </div>
          )}

          <GlassButton
            variant={marketOpen ? 'danger' : 'primary'}
            disabled={busy}
            onClick={handlePlace}
          >
            {busy
              ? (marketOpen ? 'Selling…' : 'Queueing…')
              : marketOpen
                ? 'Execute sell order'
                : 'Queue sell order'}
          </GlassButton>

          <button
            onClick={() => setStage('build')}
            disabled={busy}
            className="w-full py-1.5 text-[11px]"
            style={{ color: 'hsl(var(--muted-foreground))' }}
          >
            Cancel
          </button>
        </div>
      )}

      {/* ─────────── SUCCESS ─────────── */}
      {stage === 'success' && successInfo && (
        <div className="space-y-3 pt-1 text-center">
          <div className="mx-auto w-12 h-12 rounded-full bg-gain/20 grid place-items-center">
            <CheckCircle2 className="w-6 h-6 text-gain" />
          </div>
          <div className="text-[14px] font-bold text-foreground">
            {successInfo.queued ? 'SIP sell order queued' : 'SIP sell executed'}
          </div>
          <div className="text-[12px] text-muted-foreground leading-relaxed">
            {successInfo.queued
              ? `${successInfo.qty.toFixed(4)} units of ${displayStockSymbol(symbol)} queued. The order executes automatically when the market opens.`
              : `${successInfo.qty.toFixed(4)} units sold.`}
          </div>
          {!successInfo.queued && successInfo.pnl != null && (
            <div className={`text-[12px] font-mono font-bold ${colorClass(successInfo.pnl)}`}>
              Realized P/L · {successInfo.pnl >= 0 ? '+' : ''}{formatINR(successInfo.pnl)}
            </div>
          )}
          <GlassButton variant="primary" onClick={onClose}>Done</GlassButton>
        </div>
      )}
    </GlassPopup>
  );
}

function Stat({
  label, value, valueClass,
}: { label: string; value: string; valueClass?: string }) {
  return (
    <div>
      <div className="text-[9px] uppercase tracking-wide text-muted-foreground/70">{label}</div>
      <div className={`font-mono text-[12px] font-semibold ${valueClass || 'text-foreground'}`}>{value}</div>
    </div>
  );
}

function Row({
  label, value, valueClass, muted,
}: { label: string; value: string; valueClass?: string; muted?: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <span className={muted ? 'text-muted-foreground/70' : 'text-muted-foreground'}>{label}</span>
      <span className={`font-mono font-semibold ${valueClass || (muted ? 'text-muted-foreground' : 'text-foreground')}`}>{value}</span>
    </div>
  );
}
