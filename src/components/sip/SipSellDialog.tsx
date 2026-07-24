import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, ChevronDown, Clock, ArrowLeft } from 'lucide-react';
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
import { haptics } from '@/lib/haptics';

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

function pnlClass(n: number) {
  if (n > 0) return 'text-gain';
  if (n < 0) return 'text-loss';
  return 'text-foreground';
}

function signed(n: number) {
  return `${n >= 0 ? '+' : ''}${formatINR(n)}`;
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

  const queuedForThis = useMemo(
    () => (sellOrders || []).filter(o => o.sip_holding_id === holdingId &&
      ['pending', 'open', 'triggered', 'executing'].includes(o.status)),
    [sellOrders, holdingId],
  );
  const reservedQty = queuedForThis.reduce((s, o) => s + Number(o.quantity || 0), 0);
  const sellableQty = Math.max(0, totalQty - reservedQty);

  const [stage, setStage] = useState<'build' | 'confirm' | 'success'>('build');
  const [unitsStr, setUnitsStr] = useState('');
  const [activePct, setActivePct] = useState<number | null>(null);
  const [limitPriceStr, setLimitPriceStr] = useState('');
  const [showDetails, setShowDetails] = useState(false);
  const [successInfo, setSuccessInfo] = useState<
    { queued: boolean; qty: number; pnl?: number; proceeds?: number } | null
  >(null);
  const qtyRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setStage('build');
      setUnitsStr('');
      setActivePct(null);
      setLimitPriceStr('');
      setShowDetails(false);
      setSuccessInfo(null);
      haptics.prepare();
      setTimeout(() => qtyRef.current?.focus(), 240);
    }
  }, [open]);

  const units = Math.min(Number(unitsStr) || 0, sellableQty);
  const unitsValid = units > 0 && units <= sellableQty;
  const pickedPrice = marketOpen
    ? marketPriceInr
    : (Number(limitPriceStr) > 0 ? Number(limitPriceStr) : marketPriceInr);

  const { data: fifo, isLoading: fifoLoading } = useSipFifoPreview(
    unitsValid ? holdingId : null,
    units,
  );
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
    haptics.selection();
    setActivePct(pct);
    // 100% must use the EXACT sellable quantity (no float drift, never over).
    if (pct === 100) {
      setUnitsStr(String(sellableQty));
      return;
    }
    const q = (sellableQty * pct) / 100;
    setUnitsStr((Math.floor(q * 10000) / 10000).toString());
  };

  const busy = sellNow.isPending || queueSell.isPending;
  const limitValid = marketOpen || Number(limitPriceStr) > 0 || limitPriceStr.trim() === '';
  const sellable = sellableQty > 0;

  const handleReview = () => {
    if (!unitsValid) return;
    haptics.medium();
    setStage('confirm');
  };

  const handlePlace = async () => {
    if (!unitsValid) return;
    haptics.heavy();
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
      haptics.success();
      setStage('success');
    } catch {
      /* toast in hook */
    }
  };

  return (
    <GlassPopup
      open={open}
      onClose={onClose}
      title={
        stage === 'success'
          ? successInfo?.queued ? 'Order queued' : 'Order placed'
          : stage === 'confirm'
            ? 'Confirm order'
            : `Sell ${displayStockSymbol(symbol)}`
      }
      subtitle={
        stage === 'build'
          ? `${sellableQty.toFixed(4)} units available`
          : undefined
      }
      maxWidth={420}
      closeOnBackdrop={!busy}
      swipeToClose={false}
    >
      <AnimatePresence mode="wait" initial={false}>
        {/* ─────────── BUILD ─────────── */}
        {stage === 'build' && (
          <motion.div
            key="build"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
            className="pt-1 space-y-5"
          >
            {/* Compact 3-column info strip — no horizontal scrolling. */}
            <div className="grid grid-cols-3 gap-2">
              <InfoCell label="Market" value={formatINR(marketPriceInr)} />
              <InfoCell label="Avg Price" value={formatINR(avgPrice)} />
              <InfoCell
                label="P/L"
                value={signed(unrealized)}
                valueClass={pnlClass(unrealized)}
              />
            </div>

            {!sellable ? (
              <div className="rounded-2xl p-4 text-[12px] text-muted-foreground bg-muted/30">
                All units are reserved by queued orders.
              </div>
            ) : (
              <>
                {/* Quantity */}
                <div className="space-y-3 min-w-0">
                  <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                    Quantity
                  </div>
                  <input
                    ref={qtyRef}
                    type="text"
                    inputMode="decimal"
                    placeholder="0.0000"
                    value={unitsStr}
                    onChange={e => {
                      const v = e.target.value.replace(/[^0-9.]/g, '');
                      setUnitsStr(v);
                      setActivePct(null);
                    }}
                    className="w-full bg-transparent text-[24px] font-semibold tracking-tight text-foreground placeholder:text-muted-foreground/40 focus:outline-none tabular-nums"
                    style={{ WebkitAppearance: 'none' }}
                  />
                  <div className="grid grid-cols-4 gap-2">
                    {PERCENTS.map(p => {
                      const active = activePct === p;
                      return (
                        <motion.button
                          key={p}
                          type="button"
                          onClick={() => setPercent(p)}
                          whileTap={{ scale: 0.94 }}
                          animate={{
                            backgroundColor: active
                              ? 'hsl(var(--primary) / 0.16)'
                              : 'hsl(var(--card) / 0.6)',
                            color: active
                              ? 'hsl(var(--primary))'
                              : 'hsl(var(--foreground))',
                          }}
                          transition={{ duration: 0.18 }}
                          className="py-2.5 rounded-xl text-[12px] font-semibold w-full"
                        >
                          {`${p}%`}
                        </motion.button>
                      );
                    })}
                  </div>
                  <AnimatePresence>
                    {units > 0 && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        className="text-[11px] text-muted-foreground tabular-nums"
                      >
                        Remaining after sell · {remainingQty.toFixed(4)} units
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                <div className="h-px bg-border/40" />

                {/* Price */}
                <div className="space-y-2">
                  <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                    Price
                  </div>
                  {marketOpen ? (
                    <div className="flex items-baseline justify-between">
                      <span className="text-[13px] text-muted-foreground">Market Price</span>
                      <span className="text-[18px] font-semibold text-foreground tabular-nums">
                        {formatINR(marketPriceInr)}
                      </span>
                    </div>
                  ) : (
                    <>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder={`Limit price · ${formatINR(marketPriceInr)}`}
                        value={limitPriceStr}
                        onChange={e => setLimitPriceStr(e.target.value.replace(/[^0-9.]/g, ''))}
                        className="w-full bg-card/60 rounded-xl px-4 py-3 text-[16px] font-medium text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-2 focus:ring-primary/40 tabular-nums"
                      />
                      <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                        <Clock className="w-3 h-3" />
                        Executes when the market reaches your price.
                      </div>
                    </>
                  )}
                </div>

                <div className="h-px bg-border/40" />

                {/* Summary */}
                <div className="space-y-3">
                  <SummaryRow
                    label="Estimated Proceeds"
                    value={formatINR(grossProceeds)}
                    loading={fifoLoading && unitsValid}
                  />
                  <SummaryRow
                    label="Estimated Profit"
                    value={
                      <span className={pnlClass(expectedPnl)}>
                        <motion.span
                          key={Math.round(expectedPnl)}
                          initial={{ opacity: 0, y: 3 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.18 }}
                          className="inline-block tabular-nums"
                        >
                          {signed(expectedPnl)}
                        </motion.span>
                        <span className={`ml-1 text-[11px] font-medium ${pnlClass(expectedPnl)}`}>
                          ({expectedPct >= 0 ? '+' : ''}{expectedPct.toFixed(2)}%)
                        </span>
                      </span>
                    }
                    loading={fifoLoading && unitsValid}
                  />

                  <button
                    type="button"
                    onClick={() => setShowDetails(v => !v)}
                    className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground transition-colors"
                  >
                    <motion.span
                      animate={{ rotate: showDetails ? 180 : 0 }}
                      transition={{ duration: 0.18 }}
                      className="inline-flex"
                    >
                      <ChevronDown className="w-3.5 h-3.5" />
                    </motion.span>
                    {showDetails ? 'Hide details' : 'View details'}
                  </button>

                  <AnimatePresence initial={false}>
                    {showDetails && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.22 }}
                        className="overflow-hidden"
                      >
                        <div className="space-y-2 pt-1 text-[12px]">
                          <MutedRow label="FIFO cost basis" value={formatINR(costBasis)} />
                          <MutedRow label="Remaining units" value={remainingQty.toFixed(4)} />
                          <MutedRow label="Remaining investment" value={formatINR(remainingInvested)} />
                          <MutedRow
                            label="Remaining unrealized"
                            value={signed(remainingPnl)}
                            valueClass={pnlClass(remainingPnl)}
                          />
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* Queued orders (compact) */}
                {queuedForThis.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                      Queued · {reservedQty.toFixed(4)} reserved
                    </div>
                    {queuedForThis.map(o => (
                      <div
                        key={o.id}
                        className="flex items-center justify-between rounded-xl bg-muted/30 px-3 py-2 text-[11px]"
                      >
                        <span className="font-mono text-muted-foreground">
                          {Number(o.quantity).toFixed(4)} @ {formatINR(Number(o.limit_price))}
                        </span>
                        <button
                          onClick={() => cancelOrder.mutate(o.id)}
                          disabled={cancelOrder.isPending}
                          className="px-2 py-0.5 rounded-md text-[10px] font-semibold text-loss active:scale-95 transition-transform"
                        >
                          Cancel
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <GlassButton
                  variant="primary"
                  disabled={!unitsValid || !limitValid}
                  onClick={handleReview}
                >
                  Review Order
                </GlassButton>
              </>
            )}
          </motion.div>
        )}

        {/* ─────────── CONFIRM ─────────── */}
        {stage === 'confirm' && (
          <motion.div
            key="confirm"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
            className="pt-1 space-y-5"
          >
            <button
              onClick={() => setStage('build')}
              className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="w-3 h-3" /> Edit
            </button>

            <div className="space-y-1">
              <div className="text-[11px] text-muted-foreground">You're selling</div>
              <div className="text-[22px] font-semibold text-foreground tabular-nums">
                {units.toFixed(4)} <span className="text-muted-foreground text-[14px] font-normal">units</span>
              </div>
              <div className="text-[12px] text-muted-foreground">
                of {displayStockSymbol(symbol)} · @ {formatINR(pickedPrice)}
              </div>
            </div>

            <div className="h-px bg-border/40" />

            <div className="space-y-3">
              <SummaryRow label="Estimated Proceeds" value={formatINR(grossProceeds)} />
              <SummaryRow
                label="Estimated Profit"
                value={
                  <span className={pnlClass(expectedPnl)}>
                    {signed(expectedPnl)}{' '}
                    <span className="text-[11px] font-medium">
                      ({expectedPct >= 0 ? '+' : ''}{expectedPct.toFixed(2)}%)
                    </span>
                  </span>
                }
              />
              <SummaryRow
                label="Market"
                value={
                  <span className={marketOpen ? 'text-gain' : 'text-warning'}>
                    {marketOpen ? 'Open' : 'Closed · will queue'}
                  </span>
                }
              />
            </div>

            {!marketOpen && (
              <div className="text-[11px] text-muted-foreground leading-relaxed">
                Auto-executes when the market opens and price ≥ {formatINR(pickedPrice)}.
              </div>
            )}

            <GlassButton
              variant="primary"
              disabled={busy}
              onClick={handlePlace}
            >
              {busy
                ? (marketOpen ? 'Placing…' : 'Queueing…')
                : 'Place Sell Order'}
            </GlassButton>
          </motion.div>
        )}

        {/* ─────────── SUCCESS ─────────── */}
        {stage === 'success' && successInfo && (
          <motion.div
            key="success"
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
            className="pt-2 pb-1 text-center space-y-4"
          >
            <motion.div
              initial={{ scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 260, damping: 18 }}
              className="mx-auto w-14 h-14 rounded-full bg-gain/15 grid place-items-center"
            >
              <CheckCircle2 className="w-7 h-7 text-gain" />
            </motion.div>
            <div className="text-[16px] font-semibold text-foreground">
              {successInfo.queued ? 'Order queued' : 'Order placed'}
            </div>
            <div className="text-[12px] text-muted-foreground">
              {successInfo.qty.toFixed(4)} units of {displayStockSymbol(symbol)}
              {successInfo.queued && ' — executes when market opens'}
            </div>
            {!successInfo.queued && successInfo.pnl != null && (
              <div className={`text-[13px] font-semibold tabular-nums ${pnlClass(successInfo.pnl)}`}>
                Realized {signed(successInfo.pnl)}
              </div>
            )}
            <GlassButton variant="primary" onClick={onClose}>Done</GlassButton>
          </motion.div>
        )}
      </AnimatePresence>
    </GlassPopup>
  );
}

/* ─────────── bits ─────────── */

function Chip({
  label, value, valueClass,
}: { label: string; value: string; valueClass?: string }) {
  return (
    <div className="flex items-baseline gap-1.5 shrink-0 rounded-xl bg-muted/40 px-3 py-2">
      <span className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</span>
      <span className={`text-[12px] font-semibold tabular-nums ${valueClass ?? 'text-foreground'}`}>
        {value}
      </span>
    </div>
  );
}

function InfoCell({
  label, value, valueClass,
}: { label: string; value: string; valueClass?: string }) {
  return (
    <div className="min-w-0 rounded-xl bg-muted/30 px-3 py-2">
      <div className="text-[9px] uppercase tracking-[0.14em] text-muted-foreground/80 font-semibold">
        {label}
      </div>
      <div
        className={`mt-0.5 text-[13px] font-semibold tabular-nums truncate ${valueClass ?? 'text-foreground'}`}
        title={value}
      >
        {value}
      </div>
    </div>
  );
}

function SummaryRow({
  label, value, loading,
}: { label: string; value: React.ReactNode; loading?: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-[12px] text-muted-foreground">{label}</span>
      {loading ? (
        <span className="inline-block h-4 w-20 rounded-md bg-muted/50 animate-pulse" />
      ) : (
        <span className="text-[15px] font-semibold text-foreground tabular-nums">{value}</span>
      )}
    </div>
  );
}

function MutedRow({
  label, value, valueClass,
}: { label: string; value: string; valueClass?: string }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span className={`font-mono tabular-nums ${valueClass ?? 'text-foreground'}`}>{value}</span>
    </div>
  );
}
