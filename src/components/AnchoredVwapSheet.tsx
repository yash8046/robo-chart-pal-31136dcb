// Anchored VWAP bottom sheet — Quick anchors, Custom picker, Active list, Settings.

import { useMemo, useState } from 'react';
import ToolBottomSheet from '@/components/ToolBottomSheet';
import { Anchor, Calendar, Clock, TrendingDown, TrendingUp, X, ChevronRight, BookOpen } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/hooks/use-toast';
import type { OHLCV } from '@/lib/technicalIndicators';
import type { AnchoredVwapInstance, AnchoredVwapSettings, AnchorType } from '@/lib/anchoredVwap';

interface Props {
  open: boolean;
  onClose: () => void;
  candles: OHLCV[];
  anchors: AnchoredVwapInstance[];
  settings: AnchoredVwapSettings;
  onAdd: (type: AnchorType, customIndex?: number) => { ok: boolean; reason?: string };
  onRemove: (id: string) => void;
  onClearAll: () => void;
  onSettingsChange: (patch: Partial<AnchoredVwapSettings>) => void;
  region: 'IN' | 'US' | 'CRYPTO';
}

const QUICK: Array<{ type: AnchorType; icon: any; title: string; sub: string }> = [
  { type: 'session_open',     icon: Calendar,    title: "Today's Open",     sub: 'Average price since today started' },
  { type: 'prev_session_open',icon: Clock,       title: "Yesterday's Open", sub: 'Compare today vs. the prior session' },
  { type: 'swing_high',       icon: TrendingDown,title: 'Last Swing High',  sub: 'Are sellers from the top in profit?' },
  { type: 'swing_low',        icon: TrendingUp,  title: 'Last Swing Low',   sub: 'Are buyers from the bottom in profit?' },
];

const fmt = (t: any) => {
  const ms = typeof t === 'number' ? t * 1000 : Date.parse(String(t));
  if (!Number.isFinite(ms)) return '';
  return new Date(ms).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
  });
};

const fmtPrice = (n: number) => Number.isFinite(n) ? n.toLocaleString('en-IN', { maximumFractionDigits: 2 }) : '—';

export default function AnchoredVwapSheet({
  open, onClose, candles, anchors, settings, onAdd, onRemove, onClearAll, onSettingsChange,
}: Props) {
  const { toast } = useToast();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [tab, setTab] = useState<'anchors' | 'settings' | 'learn'>('anchors');

  const lastBars = useMemo(() => {
    if (!candles?.length) return [];
    return candles.slice(-200).reverse().map((c, i) => ({
      ...c,
      _index: candles.length - 1 - i,
    }));
  }, [candles]);

  const handleAdd = (type: AnchorType, idx?: number) => {
    const r = onAdd(type, idx);
    if (!r.ok && r.reason) toast({ title: 'Anchored VWAP', description: r.reason });
  };

  const isActive = (type: AnchorType) => anchors.some(a => a.anchorType === type);

  return (
    <ToolBottomSheet open={open} onClose={onClose} title="Anchored VWAP" heightPct={70}>
      {/* Tabs */}
      <div className="flex gap-1 mb-3 px-1">
        {(['anchors', 'settings', 'learn'] as const).map(t => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className="flex-1 h-9 rounded-lg text-xs font-semibold capitalize transition-colors"
            style={{
              background: tab === t ? 'hsl(var(--primary) / 0.16)' : 'hsl(var(--foreground) / 0.04)',
              color: tab === t ? 'hsl(var(--primary))' : 'hsl(var(--foreground) / 0.7)',
            }}
          >
            {t === 'anchors' ? 'Anchors' : t === 'settings' ? 'Settings' : 'Learn'}
          </button>
        ))}
      </div>

      {tab === 'anchors' && (
        <div className="space-y-3 px-1 pb-4">
          <div className="text-[11px] uppercase tracking-wider text-muted-foreground px-1">Quick Anchors</div>
          <div className="grid grid-cols-2 gap-2">
            {QUICK.map(({ type, icon: Icon, title, sub }) => {
              const active = isActive(type);
              return (
                <button
                  key={type}
                  onClick={() => handleAdd(type)}
                  className="flex flex-col items-start gap-1.5 p-3 rounded-xl text-left active:scale-[0.98] transition-transform"
                  style={{
                    background: active ? 'hsl(var(--primary) / 0.14)' : 'hsl(var(--foreground) / 0.04)',
                    border: `1px solid ${active ? 'hsl(var(--primary) / 0.45)' : 'hsl(var(--border) / 0.28)'}`,
                  }}
                >
                  <div className="flex items-center gap-2 w-full">
                    <Icon className="w-4 h-4" style={{ color: active ? 'hsl(var(--primary))' : 'hsl(var(--foreground) / 0.7)' }} />
                    <span className="text-xs font-semibold flex-1">{title}</span>
                    {active && <span className="text-[9px] font-bold uppercase" style={{ color: 'hsl(var(--primary))' }}>On</span>}
                  </div>
                  <span className="text-[10px] text-muted-foreground leading-tight">{sub}</span>
                </button>
              );
            })}
          </div>

          <button
            onClick={() => setPickerOpen(o => !o)}
            className="w-full flex items-center justify-between p-3 rounded-xl text-left"
            style={{
              background: 'hsl(var(--foreground) / 0.04)',
              border: '1px solid hsl(var(--border) / 0.28)',
            }}
          >
            <div className="flex items-center gap-2">
              <Anchor className="w-4 h-4 text-muted-foreground" />
              <div>
                <div className="text-xs font-semibold">Custom Anchor</div>
                <div className="text-[10px] text-muted-foreground">Pick any recent candle</div>
              </div>
            </div>
            <ChevronRight className={`w-4 h-4 transition-transform ${pickerOpen ? 'rotate-90' : ''}`} />
          </button>

          {pickerOpen && (
            <div className="max-h-[180px] overflow-y-auto rounded-xl border p-1 space-y-0.5" style={{ borderColor: 'hsl(var(--border) / 0.28)' }}>
              {lastBars.map((b) => (
                <button
                  key={b._index}
                  onClick={() => { handleAdd('custom', b._index); setPickerOpen(false); }}
                  className="w-full flex items-center justify-between px-2 h-8 rounded-md text-[11px] hover:bg-white/5"
                >
                  <span className="text-muted-foreground">{fmt((b as any).time)}</span>
                  <span className="font-mono font-semibold">{fmtPrice(b.close)}</span>
                </button>
              ))}
              {lastBars.length === 0 && (
                <div className="text-[11px] text-muted-foreground p-3 text-center">No candles loaded.</div>
              )}
            </div>
          )}

          {/* Active anchors */}
          <div className="text-[11px] uppercase tracking-wider text-muted-foreground px-1 pt-2 flex items-center justify-between">
            <span>Active ({anchors.length}/{settings.maxAnchors})</span>
            {anchors.length > 0 && (
              <button onClick={onClearAll} className="text-[10px] text-destructive font-semibold normal-case tracking-normal">
                Clear all
              </button>
            )}
          </div>
          {anchors.length === 0 ? (
            <div className="text-[11px] text-muted-foreground text-center py-6 rounded-xl"
              style={{ background: 'hsl(var(--foreground) / 0.03)' }}>
              No anchors yet. Tap a quick anchor above to plot your first AVWAP.
            </div>
          ) : (
            <div className="space-y-1.5">
              {anchors.map(a => (
                <div key={a.id} className="flex items-center gap-2 p-2 rounded-lg"
                  style={{ background: 'hsl(var(--foreground) / 0.04)', border: '1px solid hsl(var(--border) / 0.28)' }}>
                  <span className="w-3 h-3 rounded-full flex-shrink-0" style={{ background: a.color }} />
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-semibold truncate">{a.label}</div>
                    <div className="text-[10px] text-muted-foreground font-mono">@ {fmtPrice(a.anchorPrice)}</div>
                  </div>
                  <button
                    onClick={() => onRemove(a.id)}
                    className="w-7 h-7 rounded-md flex items-center justify-center text-muted-foreground hover:text-destructive active:scale-90"
                    aria-label="Remove anchor"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="text-[10px] text-muted-foreground text-center pt-2 px-3">
            AI Insight • Observational. For education only — not investment advice.
          </div>
        </div>
      )}

      {tab === 'settings' && (
        <div className="space-y-3 px-1 pb-4">
          <SettingRow
            title="Max simultaneous anchors"
            sub="Too many lines clutter the chart."
          >
            <div className="flex gap-1">
              {[1, 2, 3].map(n => (
                <button
                  key={n}
                  onClick={() => onSettingsChange({ maxAnchors: n })}
                  className="w-9 h-8 rounded-md text-xs font-semibold"
                  style={{
                    background: settings.maxAnchors === n ? 'hsl(var(--primary) / 0.18)' : 'hsl(var(--foreground) / 0.05)',
                    color: settings.maxAnchors === n ? 'hsl(var(--primary))' : 'hsl(var(--foreground) / 0.7)',
                  }}
                >{n}</button>
              ))}
            </div>
          </SettingRow>

          <SettingRow title="Line style" sub="Dashed helps distinguish AVWAP from indicators.">
            <div className="flex gap-1">
              {(['solid', 'dashed'] as const).map(s => (
                <button
                  key={s}
                  onClick={() => onSettingsChange({ lineStyle: s })}
                  className="px-3 h-8 rounded-md text-xs font-semibold capitalize"
                  style={{
                    background: settings.lineStyle === s ? 'hsl(var(--primary) / 0.18)' : 'hsl(var(--foreground) / 0.05)',
                    color: settings.lineStyle === s ? 'hsl(var(--primary))' : 'hsl(var(--foreground) / 0.7)',
                  }}
                >{s}</button>
              ))}
            </div>
          </SettingRow>

          <SettingRow title="Show anchor labels" sub="Tiny ⚓ flag on the anchor candle.">
            <Switch checked={settings.showAnchorLabels} onCheckedChange={(v) => onSettingsChange({ showAnchorLabels: v })} />
          </SettingRow>

          <SettingRow title="Auto-remove session anchors on new session" sub="Yesterday's session anchor clears when a new day begins.">
            <Switch checked={settings.autoRemoveSessionOnNewSession} onCheckedChange={(v) => onSettingsChange({ autoRemoveSessionOnNewSession: v })} />
          </SettingRow>
        </div>
      )}

      {tab === 'learn' && (
        <div className="space-y-2 px-1 pb-4">
          <LearnCard
            title="What is VWAP?"
            body="VWAP is the average price paid for an asset, weighted by how much was traded at each price. Big institutions use it as a benchmark for 'fair value'."
          />
          <LearnCard
            title='Why "Anchored"?'
            body="Regular VWAP starts at the day's open. Anchored VWAP lets YOU pick the starting moment — like a recent high, a low, or any moment that matters to your view."
          />
          <LearnCard
            title="As Support / Resistance"
            body="Price often returns to an anchored VWAP and reacts there. Above the line = buyers since the anchor are in profit (line may act as support). Below = they're underwater (line may act as resistance)."
          />
          <LearnCard
            title="Common Mistakes"
            body="Plotting too many anchors at once, anchoring random candles instead of meaningful pivots, or using AVWAP without checking the broader trend."
          />
          <LearnCard
            title="Pro Tips"
            body="Combine session-open AVWAP with last swing-high/low AVWAP — when both line up at the same price, it's a stronger reference level."
          />
        </div>
      )}
    </ToolBottomSheet>
  );
}

function SettingRow({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 p-3 rounded-xl"
      style={{ background: 'hsl(var(--foreground) / 0.04)', border: '1px solid hsl(var(--border) / 0.28)' }}>
      <div className="flex-1 min-w-0">
        <div className="text-xs font-semibold">{title}</div>
        <div className="text-[10px] text-muted-foreground">{sub}</div>
      </div>
      {children}
    </div>
  );
}

function LearnCard({ title, body }: { title: string; body: string }) {
  return (
    <div className="p-3 rounded-xl"
      style={{ background: 'hsl(var(--foreground) / 0.04)', border: '1px solid hsl(var(--border) / 0.28)' }}>
      <div className="flex items-center gap-2 mb-1">
        <BookOpen className="w-3.5 h-3.5 text-primary" />
        <span className="text-xs font-bold">{title}</span>
      </div>
      <p className="text-[11px] text-muted-foreground leading-relaxed">{body}</p>
    </div>
  );
}
