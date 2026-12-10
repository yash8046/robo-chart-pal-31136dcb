// Contract-note-style charges breakdown shown in the trade confirmation sheet
// (equity/crypto + F&O). Mirrors what a real Indian broker surfaces so paper
// trades feel identical to a live account — Brokerage, STT/CTT, exchange,
// SEBI, GST and stamp duty, each labelled with the rule we're applying.
//
// Pure presentational. The parent passes the already-computed breakdown
// from `calculateDetailedCharges()` so the number shown here and the number
// the backend charges can never drift.

import { useState } from 'react';
import { ChevronDown, Info } from 'lucide-react';
import { CHARGE_LABELS, type DetailedChargeBreakdown } from '@/lib/tradingCharges';
import { cn } from '@/lib/utils';

const fmtInr = (value: number) => value.toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
const fmtInrSign = (value: number) => (value < 0 ? '−' : '') + fmtInr(Math.abs(value));

export default function ChargesBreakdown({ charges, defaultOpen = false }: { charges: DetailedChargeBreakdown; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const sideLabel = charges.side === 'buy' ? 'Total debit' : 'Net credit';
  return (
    <div className="rounded-xl border border-border/40 bg-background/40">
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left"
        aria-expanded={open}
      >
        <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
          <Info className="h-3.5 w-3.5 text-muted-foreground" />
          Charges & taxes
        </span>
        <span className="flex items-center gap-2">
          <span className="font-mono text-xs font-semibold tabular-nums text-foreground">{fmtInr(charges.total)}</span>
          <ChevronDown className={cn('h-4 w-4 text-muted-foreground transition-transform', open && 'rotate-180')} />
        </span>
      </button>
      {open && (
        <div className="border-t border-border/40 px-3 py-2.5 text-[11px]">
          <div className="grid gap-1.5">
            {CHARGE_LABELS.map(({ key, label, hint }) => {
              const value = charges[key] as number;
              if (!value) return null;
              return (
                <div key={key} className="flex items-baseline justify-between gap-3">
                  <span className="text-muted-foreground" title={hint}>{label}</span>
                  <span className="font-mono tabular-nums text-foreground">{fmtInr(value)}</span>
                </div>
              );
            })}
          </div>
          <div className="mt-2.5 flex items-center justify-between border-t border-border/30 pt-2">
            <span className="text-[10px] uppercase tracking-wider text-muted-foreground">{sideLabel}</span>
            <span className={cn('font-mono text-[13px] font-semibold tabular-nums', charges.side === 'buy' ? 'text-foreground' : 'text-gain')}>
              {charges.side === 'buy' ? fmtInr(charges.net) : fmtInrSign(charges.net)}
            </span>
          </div>
          <p className="mt-1.5 text-[10px] leading-snug text-muted-foreground/70">
            Paper-trade charges modelled on live discount-broker rates (Zerodha/the upstream published fee tables, Dec 2026).
            Actual broker fees may differ by plan.
          </p>
        </div>
      )}
    </div>
  );
}
