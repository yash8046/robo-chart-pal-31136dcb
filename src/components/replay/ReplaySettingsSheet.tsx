// Replay Settings — bottom sheet for user-tunable brokerage + margin, so a
// user can replay with their own broker's per-order fee (₹20 default) and
// leverage (12% margin default) instead of the shipped execution block.

import { useState } from 'react';
import { Info } from 'lucide-react';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { clampFee, clampMargin, DEFAULT_REPLAY_OVERRIDES, type ReplayOverrides } from '@/lib/replay/settings';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: ReplayOverrides;
  onChange: (next: ReplayOverrides) => void;
}

export default function ReplaySettingsSheet({ open, onOpenChange, value, onChange }: Props) {
  const [fee, setFee] = useState(String(value.feePerOrder));
  const [margin, setMargin] = useState(String(Math.round(value.marginPct * 1000) / 10)); // percent
  const [preferMargin, setPreferMargin] = useState(value.preferMarginCollateral);

  const save = () => {
    const next: ReplayOverrides = {
      feePerOrder: clampFee(Number(fee) || 0),
      marginPct: clampMargin((Number(margin) || 0) / 100),
      preferMarginCollateral: preferMargin,
    };
    onChange(next);
    onOpenChange(false);
  };

  const reset = () => {
    setFee(String(DEFAULT_REPLAY_OVERRIDES.feePerOrder));
    setMargin(String(Math.round(DEFAULT_REPLAY_OVERRIDES.marginPct * 1000) / 10));
    setPreferMargin(DEFAULT_REPLAY_OVERRIDES.preferMarginCollateral);
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="z-[200] rounded-t-3xl border-t border-border/40">
        <SheetHeader className="pb-3">
          <SheetTitle>Replay Settings</SheetTitle>
        </SheetHeader>

        <div className="space-y-5 pb-6">
          {/* Brokerage per order */}
          <section className="space-y-2">
            <label htmlFor="replay-fee" className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold">Brokerage per order</span>
              <span className="text-[10px] text-muted-foreground">entry + exit, ₹</span>
            </label>
            <div className="flex items-center gap-2">
              <Input
                id="replay-fee"
                inputMode="decimal"
                value={fee}
                onChange={e => setFee(e.target.value)}
                className="min-h-11 flex-1 rounded-xl font-mono"
                placeholder="20"
              />
              <span className="text-xs text-muted-foreground">per order</span>
            </div>
            <p className="text-[11px] leading-snug text-muted-foreground">
              Use ₹20 for discount brokers (Zerodha / the upstream), ₹0 for free-brokerage challenges,
              or your actual broker's rate to practise realistic P&L.
            </p>
          </section>

          {/* Margin % */}
          <section className="space-y-2">
            <label htmlFor="replay-margin" className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold">Margin per lot</span>
              <span className="text-[10px] text-muted-foreground">% of notional locked</span>
            </label>
            <div className="flex items-center gap-2">
              <Input
                id="replay-margin"
                inputMode="decimal"
                value={margin}
                onChange={e => setMargin(e.target.value)}
                className="min-h-11 flex-1 rounded-xl font-mono"
                placeholder="12"
                disabled={!preferMargin}
              />
              <span className="text-xs text-muted-foreground">%</span>
            </div>
            <p className="text-[11px] leading-snug text-muted-foreground">
              NSE index futures sit around 12%; set higher for stock futures (18–25%) or lower
              only if your broker actually offers it.
            </p>
          </section>

          {/* Collateral mode */}
          <section className="flex items-start justify-between gap-3 rounded-xl bg-card/40 p-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold">Use margin collateral</p>
              <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                On: locks only Margin% × notional per lot (matches live F&O).
                Off: locks the full contract value (₹17 L per NIFTY lot) — eats cash fast.
              </p>
            </div>
            <Switch aria-label="Prefer margin orders" checked={preferMargin} onCheckedChange={setPreferMargin} />
          </section>

          <div className="flex items-start gap-2 rounded-xl border border-border/30 bg-muted/20 p-3 text-[11px] text-muted-foreground">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <p>
              Settings apply to this device only and never change server-side paper trading
              charges. A new setting takes effect on your next fill — existing positions keep
              the fee that was active when they opened.
            </p>
          </div>

          <div className="flex gap-2 pt-1">
            <Button variant="ghost" className="min-h-11 flex-1 rounded-full" onClick={reset}>
              Reset defaults
            </Button>
            <Button className="min-h-11 flex-1 rounded-full" onClick={save}>
              Save
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
