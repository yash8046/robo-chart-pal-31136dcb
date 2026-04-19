import { useState, useEffect, useRef } from 'react';
import { X, Minus, Plus } from 'lucide-react';
import { useCreateSip } from '@/hooks/useSipData';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

interface Props {
  open: boolean;
  onClose: () => void;
  defaultAssetType?: 'stock' | 'crypto';
  defaultSymbol?: string;
}

const QUICK_AMOUNTS = [1000, 5000, 10000, 25000];
const STEP = 500;

export default function SipCreateModal({ open, onClose, defaultAssetType = 'stock', defaultSymbol = '' }: Props) {
  const createSip = useCreateSip();
  const amountRef = useRef<HTMLInputElement>(null);

  const [budget, setBudget] = useState('5000');
  // Always use today's date — auto-deducts on this day every month
  const startDate = new Date().toISOString().split('T')[0];

  useEffect(() => {
    if (open) {
      setBudget('5000');
      setTimeout(() => amountRef.current?.focus(), 350);
    }
  }, [open]);

  const adjustBudget = (delta: number) => {
    const current = Number(budget) || 0;
    const next = Math.max(0, current + delta);
    setBudget(String(next));
  };

  if (!open) return null;

  const numericAmount = Number(budget) || 0;
  const isValid = defaultSymbol.trim().length > 0 && numericAmount > 0;

  const handleSubmit = () => {
    if (!isValid) return;
    const symbol = defaultSymbol.toUpperCase().trim();
    createSip.mutate({
      asset_type: defaultAssetType,
      symbol,
      sip_type: 'fixed',
      monthly_budget: numericAmount,
      risk_level: 'medium',
      start_date: startDate,
    }, {
      onSuccess: async () => {
        toast.success('SIP Created Successfully ✅');
        supabase.functions.invoke('send-sip-confirmation', {
          body: { symbol, amount: numericAmount, startDate },
        }).then(({ error }) => {
          if (!error) toast.success('Confirmation email sent');
        }).catch(() => {});
        onClose();
      },
    });
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-end sm:items-center justify-center">
      <div
        className="absolute inset-0 bg-background/70 backdrop-blur-xl animate-in fade-in duration-300"
        onClick={onClose}
      />

      <div
        className="relative w-full max-w-md max-h-[90dvh] flex flex-col safe-area-bottom
                   rounded-t-3xl sm:rounded-3xl
                   border border-primary/15
                   bg-card/85
                   backdrop-blur-2xl
                   shadow-[0_20px_60px_-20px_hsl(var(--background)/0.9)]
                   animate-in slide-in-from-bottom-4 duration-300"
      >
        <div className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-64 h-64 rounded-full bg-primary/10 blur-3xl" />
        <div className="pointer-events-none absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-primary/30 to-transparent" />

        <div className="relative p-5 space-y-5 overflow-hidden">
          {/* Header */}
          <div className="flex items-start justify-between">
            <div>
              <h2 className="text-xl font-bold text-foreground tracking-tight leading-tight">Start SIP</h2>
              <p className="text-xs text-muted-foreground mt-0.5">Auto-invests on the {new Date(startDate).getDate()}{getOrdinal(new Date(startDate).getDate())} of every month</p>
            </div>
            <button
              onClick={onClose}
              aria-label="Close"
              className="p-1.5 rounded-full bg-muted/40 hover:bg-muted/60 transition-colors active:scale-95"
            >
              <X className="w-4 h-4 text-muted-foreground" />
            </button>
          </div>

          {/* Symbol — read-only display */}
          <div className="flex items-center justify-between px-4 h-12 rounded-xl bg-primary/8 border border-primary/20">
            <div>
              <p className="text-[10px] uppercase tracking-[0.18em] text-primary/70 font-semibold">Asset</p>
              <p className="text-base font-bold text-foreground mt-0.5">{defaultSymbol || '—'}</p>
            </div>
            <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
              {defaultAssetType === 'stock' ? 'Stock' : 'Crypto'}
            </span>
          </div>

          {/* Amount — hero input */}
          <div className="space-y-1.5">
            <label className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground font-semibold">
              Monthly Amount
            </label>
            <div className="flex items-center gap-1 px-4 h-14 rounded-2xl bg-muted/30 border border-border/60 focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-primary/15 transition-all">
              <span className="text-2xl font-bold text-primary">₹</span>
              <input
                ref={amountRef}
                type="number"
                inputMode="numeric"
                value={budget}
                onChange={e => setBudget(e.target.value)}
                placeholder="0"
                className="bg-transparent text-2xl font-bold text-foreground placeholder:text-muted-foreground outline-none flex-1 font-mono tracking-tight"
              />
            </div>
          </div>

          {/* Date */}
          <div className="space-y-1.5">
            <label className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground font-semibold">
              Start Date
            </label>
            <div className="flex items-center gap-2.5 px-3.5 h-11 rounded-xl bg-muted/30 border border-border/60 focus-within:border-primary/50 transition-colors">
              <CalendarIcon className="w-4 h-4 text-primary" />
              <input
                type="date"
                value={startDate}
                onChange={e => setStartDate(e.target.value)}
                min={new Date().toISOString().split('T')[0]}
                className="bg-transparent text-sm text-foreground outline-none flex-1 [color-scheme:dark]"
              />
            </div>
          </div>

          {/* CTA */}
          <button
            onClick={handleSubmit}
            disabled={!isValid || createSip.isPending}
            className="w-full h-12 mt-1 rounded-xl font-semibold text-sm
                       bg-gradient-to-r from-primary to-primary/85
                       text-primary-foreground tracking-wide
                       shadow-[0_4px_20px_-6px_hsl(var(--primary)/0.5)]
                       hover:brightness-110
                       active:scale-[0.97]
                       disabled:opacity-40 disabled:cursor-not-allowed disabled:shadow-none disabled:hover:brightness-100
                       transition-all duration-150"
          >
            {createSip.isPending ? 'Creating…' : 'Start SIP'}
          </button>
        </div>
      </div>
    </div>
  );
}

function getOrdinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return s[(v - 20) % 10] || s[v] || s[0];
}
