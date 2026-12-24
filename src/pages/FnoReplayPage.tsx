import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import DesktopLayout from '@/components/DesktopLayout';
import FnoDisabled from '@/components/fno/FnoDisabled';
import ReplayPanel from '@/components/replay/ReplayPanel';
import '@/components/replay/replay.css';
import { useFeatureEnabled } from '@/lib/featureFlags';
import { useFnoRuntimeConfig } from '@/lib/fno/config';

/**
 * Replay is a tab of the single F&O screen (/fno?tab=replay). This page only:
 *  - redirects the retired /fno/futures and /fno/options links into it, and
 *  - hosts the same ReplayPanel for Charts F&O mode (/charts?market=fno).
 */
export default function FnoReplayPage({ chartMode = false }: { chartMode?: boolean }) {
  const fnoEnabled = useFeatureEnabled('fno_enabled', true);
  if (!fnoEnabled) return <FnoDisabled />;
  return chartMode ? <ChartsReplay /> : <LegacyReplayRedirect />;
}

function LegacyReplayRedirect() {
  const { kind } = useParams();
  const [params] = useSearchParams();
  const next = new URLSearchParams(params);
  if (params.get('feed') === 'live') { next.delete('feed'); next.set('tab', kind === 'options' ? 'chain' : 'futures'); }
  else { next.set('tab', 'replay'); next.set('kind', kind === 'options' ? 'options' : 'futures'); }
  return <Navigate to={`/fno?${next.toString()}`} replace />;
}

function ChartsReplay() {
  const [params, setParams] = useSearchParams();
  const { instruments } = useFnoRuntimeConfig();
  const symbol = instruments.find(i => i.symbol === params.get('symbol'))?.symbol ?? instruments[0]?.symbol ?? 'NIFTY';
  const kind = params.get('kind') === 'options' ? 'options' : 'futures';
  return <DesktopLayout><main className="replay-workspace flex h-[100dvh] min-w-0 flex-col bg-background safe-area-top pb-[calc(var(--app-safe-area-inset-bottom)+76px)] lg:pb-0 [@media(orientation:landscape)_and_(max-height:560px)]:pb-0">
    <h1 className="sr-only">F&amp;O replay</h1>
    <nav aria-label="Chart market" className="replay-glass flex shrink-0 items-center gap-1 border-b border-border px-1 lg:px-3 lg:py-1">
      <Button asChild variant="ghost" size="icon" className="min-h-11 min-w-11" aria-label="Back to charts"><Link to="/charts"><ArrowLeft /></Link></Button>
      <Button asChild variant="ghost" className="min-h-11 px-2 text-xs lg:px-4 lg:text-sm"><Link to="/charts">Stocks / Crypto</Link></Button>
      <Button variant="secondary" className="min-h-9 px-2 text-xs lg:min-h-11 lg:px-4 lg:text-sm" disabled>F&O replay</Button>
      <Button asChild variant="ghost" className="ml-auto min-h-11 px-2 text-xs lg:px-4 lg:text-sm"><Link to={`/fno?tab=chain&symbol=${encodeURIComponent(symbol)}`}>Live chain</Link></Button>
    </nav>
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <ReplayPanel symbol={symbol} initialKind={kind} initialSessionId={params.get('session')} onSymbolChange={value => setParams(current => { const next = new URLSearchParams(current); next.set('symbol', value); return next; }, { replace: true })} />
    </div>
  </main></DesktopLayout>;
}
