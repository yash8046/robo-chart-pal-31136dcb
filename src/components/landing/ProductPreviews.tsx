// Lightweight, pure-SVG/CSS renderings of the Algo Insight interface used as
// product visuals on the landing page. No raster assets, no layout shift, and
// they inherit the live theme tokens so they look correct in light + dark.

import { cn } from '@/lib/utils';
import type { ReactNode } from 'react';

function Frame({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'group/frame relative overflow-hidden rounded-2xl border border-border/70 bg-card/80',
        'shadow-[0_24px_60px_-32px_hsl(var(--foreground)/0.35)] transition-transform duration-500',
        'motion-safe:hover:-translate-y-1',
        className,
      )}
    >
      <div className="flex items-center gap-2 border-b border-border/60 px-3 py-2">
        <span className="h-2 w-2 rounded-full bg-muted-foreground/30" />
        <span className="h-2 w-2 rounded-full bg-muted-foreground/20" />
        <span className="h-2 w-2 rounded-full bg-muted-foreground/10" />
        <span className="ml-1 truncate text-[10px] font-medium tracking-wide text-muted-foreground">
          {label}
        </span>
      </div>
      <div className="p-3 sm:p-4">{children}</div>
    </div>
  );
}

const CANDLES: Array<[number, number, number, number]> = [
  // x, openY, closeY, wickSpan
  [4, 78, 62, 12], [14, 62, 68, 10], [24, 68, 50, 14], [34, 50, 56, 9],
  [44, 56, 40, 13], [54, 40, 46, 8], [64, 46, 33, 12], [74, 33, 41, 10],
  [84, 41, 28, 11], [94, 28, 34, 8], [104, 34, 22, 12], [114, 22, 27, 7],
  [124, 27, 16, 10], [134, 16, 24, 9], [144, 24, 12, 11],
];

export function ChartPreview({ className }: { className?: string }) {
  return (
    <Frame label="Charts · NIFTY 50 · 15m" className={className}>
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        {['1D', '1W', '1M', '1Y'].map((t, i) => (
          <span
            key={t}
            className={cn(
              'rounded-md px-2 py-0.5 text-[10px] font-medium',
              i === 1 ? 'bg-primary/15 text-primary' : 'text-muted-foreground',
            )}
          >
            {t}
          </span>
        ))}
        <span className="ml-auto rounded-md bg-muted/60 px-2 py-0.5 text-[10px] text-muted-foreground">
          EMA · RSI · VWAP
        </span>
      </div>
      <svg viewBox="0 0 160 90" preserveAspectRatio="none" className="h-40 w-full sm:h-52 lg:h-[23.5rem]" role="img" aria-label="Candlestick chart preview">
        {[18, 36, 54, 72].map((y) => (
          <line key={y} x1="0" y1={y} x2="160" y2={y} stroke="hsl(var(--border))" strokeWidth="0.4" />
        ))}
        <path
          d="M4 70 L24 58 L44 48 L64 40 L84 34 L104 27 L124 20 L144 14"
          fill="none"
          stroke="hsl(var(--primary))"
          strokeWidth="0.9"
          strokeOpacity="0.55"
        />
        {CANDLES.map(([x, o, c, w], i) => {
          const up = c < o;
          const color = up ? 'hsl(var(--gain))' : 'hsl(var(--loss))';
          const top = Math.min(o, c);
          const h = Math.max(Math.abs(o - c), 1.4);
          return (
            <g key={i}>
              <line x1={x} y1={top - w / 3} x2={x} y2={top + h + w / 3} stroke={color} strokeWidth="0.7" />
              <rect x={x - 2.4} y={top} width="4.8" height={h} fill={color} rx="0.6" />
            </g>
          );
        })}
        <line x1="0" y1="14" x2="160" y2="14" stroke="hsl(var(--primary))" strokeWidth="0.5" strokeDasharray="2 2" />
      </svg>
    </Frame>
  );
}

export function PortfolioPreview({ className }: { className?: string }) {
  const rows = [
    { s: 'RELIANCE', q: 'Qty 25', up: true },
    { s: 'AAPL', q: 'Qty 10', up: true },
    { s: 'HDFCBANK', q: 'Qty 40', up: false },
  ];
  return (
    <Frame label="Portfolio · Paper trading" className={className}>
      <div className="flex items-end justify-between">
        <div>
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Virtual balance</div>
          <div className="text-xl font-semibold tracking-tight sm:text-2xl">₹1,00,00,000</div>
        </div>
        <span className="rounded-md bg-gain/10 px-2 py-1 text-[10px] font-semibold text-gain">Simulated</span>
      </div>
      <div className="mt-3 space-y-1.5">
        {rows.map((r) => (
          <div key={r.s} className="flex items-center justify-between rounded-lg bg-muted/40 px-2.5 py-2">
            <div className="min-w-0">
              <div className="truncate text-xs font-medium">{r.s}</div>
              <div className="text-[10px] text-muted-foreground">{r.q}</div>
            </div>
            <svg viewBox="0 0 48 16" className="h-4 w-12 shrink-0">
              <path
                d={r.up ? 'M0 13 L12 9 L22 11 L32 5 L48 2' : 'M0 3 L12 7 L22 5 L32 11 L48 14'}
                fill="none"
                stroke={r.up ? 'hsl(var(--gain))' : 'hsl(var(--loss))'}
                strokeWidth="1.4"
                strokeLinecap="round"
              />
            </svg>
          </div>
        ))}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <div className="rounded-lg bg-gain/10 py-2 text-center text-[11px] font-semibold text-gain">Buy</div>
        <div className="rounded-lg bg-loss/10 py-2 text-center text-[11px] font-semibold text-loss">Sell</div>
      </div>
    </Frame>
  );
}

export function InsightPreview({ className }: { className?: string }) {
  return (
    <Frame label="AI Insight · Observational" className={className}>
      <div className="flex items-center justify-between">
        <span className="rounded-md bg-primary/12 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-primary">
          Neutral bias
        </span>
        <span className="text-[10px] text-muted-foreground">Updated just now</span>
      </div>
      <div className="mt-3 space-y-1.5">
        {['w-full', 'w-11/12', 'w-10/12', 'w-8/12'].map((w, i) => (
          <div key={i} className={cn('h-2 rounded-full bg-muted-foreground/15', w)} />
        ))}
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2 text-center">
        {[
          { k: 'Trend', v: 'Range' },
          { k: 'Volatility', v: 'Low' },
          { k: 'Volume', v: 'Avg' },
        ].map((m) => (
          <div key={m.k} className="rounded-lg bg-muted/40 px-1 py-2">
            <div className="text-[9px] uppercase tracking-wide text-muted-foreground">{m.k}</div>
            <div className="mt-0.5 text-[11px] font-semibold">{m.v}</div>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[10px] leading-relaxed text-muted-foreground">
        Observational only. Algo Insight never issues buy or sell recommendations.
      </p>
    </Frame>
  );
}

export function BacktestPreview({ className }: { className?: string }) {
  return (
    <Frame label="Backtest · EMA crossover" className={className}>
      <svg viewBox="0 0 160 64" className="h-24 w-full sm:h-28" role="img" aria-label="Equity curve preview">
        <defs>
          <linearGradient id="lp-eq" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity="0.28" />
            <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d="M0 52 L20 46 L38 50 L58 36 L78 40 L98 26 L120 22 L140 12 L160 8 L160 64 L0 64 Z" fill="url(#lp-eq)" />
        <path
          d="M0 52 L20 46 L38 50 L58 36 L78 40 L98 26 L120 22 L140 12 L160 8"
          fill="none"
          stroke="hsl(var(--primary))"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
      </svg>
      <div className="mt-2 grid grid-cols-3 divide-x divide-border/60 text-center">
        {['Equity curve', 'Drawdown', 'Trade log'].map((k) => (
          <div key={k} className="px-1 text-[10px] text-muted-foreground">
            {k}
          </div>
        ))}
      </div>
    </Frame>
  );
}
