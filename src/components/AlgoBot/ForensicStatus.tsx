import { useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';

/**
 * Institutional-feeling status cycler shown inside the assistant bubble
 * while a forensic/report stream is in flight. Never reveals prompt text —
 * only the friendly status message + spinner.
 */
const STATUSES = [
  'Initializing forensic engine…',
  'Pulling latest filings and disclosures…',
  'Scanning promoter & governance signals…',
  'Cross-checking financial statement anomalies…',
  'Reviewing balance sheet & liquidity health…',
  'Mapping business quality & concentration risk…',
  'Aggregating sentiment, news & rating actions…',
  'Running institutional risk model…',
  'Compiling category scores…',
  'Generating final research report…',
];

export default function ForensicStatus() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => {
      setI((v) => (v + 1) % STATUSES.length);
    }, 1600);
    return () => window.clearInterval(t);
  }, []);
  return (
    <div className="flex items-center gap-2 py-1">
      <div className="relative w-4 h-4 shrink-0">
        <span className="absolute inset-0 rounded-full border-2 border-amber-500/30 border-t-amber-400 animate-spin" />
      </div>
      <div className="flex items-center gap-1.5 min-w-0">
        <ShieldAlert className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400 shrink-0" />
        <span className="text-[12px] font-medium text-foreground/80 truncate">
          {STATUSES[i]}
        </span>
      </div>
    </div>
  );
}
