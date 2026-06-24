// Volume Profile bottom sheet — Type picker, Active list, Settings.
//
// MVP scope: Visible Range + Session (PR-5). Fixed / Auto-Anchored are
// surfaced as disabled "Pro" rows here and wired in PR-7 / PR-8.

import ToolBottomSheet from '@/components/ToolBottomSheet';
import { Eye, Clock, Crosshair, Sparkles, X, Info } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import type {
  Sensitivity,
  VolumeProfileConfig,
  VolumeProfileResult,
  VolumeProfileType,
} from '@/lib/volumeProfile';

interface Props {
  open: boolean;
  onClose: () => void;
  configs: VolumeProfileConfig[];
  results: Record<string, VolumeProfileResult | null>;
  onAdd: (patch: Partial<VolumeProfileConfig> & { type: VolumeProfileType }) => string;
  onUpdate: (id: string, patch: Partial<VolumeProfileConfig>) => void;
  onRemove: (id: string) => void;
}

const TYPE_META: Record<VolumeProfileType, { icon: any; title: string; sub: string; pro?: boolean }> = {
  visible:       { icon: Eye,       title: 'Visible Range',    sub: 'Updates as you pan and zoom' },
  session:       { icon: Clock,     title: 'Session',           sub: "Today's session (regular hours only)" },
  fixed:         { icon: Crosshair, title: 'Fixed Range',       sub: 'Drag two handles to pick a range', pro: true },
  auto_anchored: { icon: Sparkles,  title: 'Auto-Anchored',     sub: 'Anchored to last swing high / low', pro: true },
};

const fmtPrice = (n: number) =>
  Number.isFinite(n) ? n.toLocaleString('en-IN', { maximumFractionDigits: 2 }) : '—';

const SENSITIVITY_DIVISOR: Record<Sensitivity, number> = { fine: 20, normal: 10, coarse: 5 };

export default function VolumeProfileSheet({
  open, onClose, configs, results, onAdd, onUpdate, onRemove,
}: Props) {
  const selected = configs[configs.length - 1];      // settings target = most recent
  const selectedResult = selected ? results[selected.id] : null;

  const canAdd = configs.length < 3;

  return (
    <ToolBottomSheet open={open} onClose={onClose} title="Volume Profile">
      <div className="space-y-5 pb-6">
        {/* Approximation disclaimer */}
        <div className="flex items-start gap-2 rounded-md bg-muted/40 px-3 py-2 text-[11px] leading-snug text-muted-foreground">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>Approximated from candle data (OHLCV). Not tick-accurate — actual intrabar volume per price is estimated, not measured.</span>
        </div>

        {/* Type picker */}
        <div>
          <div className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Add profile</div>
          <div className="grid grid-cols-2 gap-2">
            {(Object.keys(TYPE_META) as VolumeProfileType[]).map((t) => {
              const meta = TYPE_META[t];
              const Icon = meta.icon;
              const disabled = !canAdd || !!meta.pro;
              return (
                <button
                  key={t}
                  disabled={disabled}
                  onClick={() => onAdd({ type: t })}
                  className="flex flex-col items-start gap-1 rounded-lg border border-border bg-card/60 p-2.5 text-left transition active:scale-[0.98] disabled:opacity-50 disabled:active:scale-100"
                >
                  <div className="flex w-full items-center gap-1.5">
                    <Icon className="h-3.5 w-3.5 text-primary" />
                    <span className="text-xs font-semibold">{meta.title}</span>
                    {meta.pro && <span className="ml-auto rounded bg-primary/15 px-1 py-0.5 text-[9px] font-bold text-primary">PRO</span>}
                  </div>
                  <span className="text-[10px] leading-snug text-muted-foreground">{meta.sub}</span>
                </button>
              );
            })}
          </div>
          {!canAdd && (
            <p className="mt-2 text-[10px] text-muted-foreground">Max 3 profiles — remove one to add another.</p>
          )}
        </div>

        {/* Active profiles */}
        <div>
          <div className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Active profiles ({configs.length}/3)
          </div>
          {configs.length === 0 ? (
            <div className="rounded-md border border-dashed border-border/60 px-3 py-4 text-center text-xs text-muted-foreground">
              No profiles yet — add one above.
            </div>
          ) : (
            <ul className="space-y-1.5">
              {configs.map((c) => {
                const r = results[c.id];
                const meta = TYPE_META[c.type];
                const Icon = meta.icon;
                return (
                  <li key={c.id} className="flex items-center gap-2 rounded-md border border-border bg-card/60 px-2.5 py-2">
                    <Icon className="h-3.5 w-3.5 text-primary" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-medium">{meta.title}</div>
                      <div className="truncate text-[10px] text-muted-foreground">
                        POC {fmtPrice(r?.poc ?? NaN)} · VAH {fmtPrice(r?.vah ?? NaN)} · VAL {fmtPrice(r?.val ?? NaN)}
                      </div>
                    </div>
                    <button
                      onClick={() => onRemove(c.id)}
                      className="rounded-md p-1 text-muted-foreground transition hover:bg-muted hover:text-foreground"
                      aria-label="Remove profile"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Settings — apply to most recently added */}
        {selected && (
          <div className="space-y-3 border-t border-border/60 pt-4">
            <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Settings · {TYPE_META[selected.type].title}
            </div>

            {/* Session selector — only relevant for type=session */}
            {selected.type === 'session' && (() => {
              const ref = selected.sessionRef ?? 'today';
              const refKey = ref === 'today' ? 'today'
                : ref === 'yesterday' ? 'yesterday'
                : typeof ref === 'object' && 'offset' in ref ? `last${ref.offset}` : 'today';
              const opts: Array<{ key: string; label: string; value: VolumeProfileConfig['sessionRef'] }> = [
                { key: 'today',     label: 'Today',     value: 'today' },
                { key: 'yesterday', label: 'Yesterday', value: 'yesterday' },
                { key: 'last3',     label: 'Last 3',    value: { offset: 3 } },
                { key: 'last5',     label: 'Last 5',    value: { offset: 5 } },
              ];
              return (
                <div>
                  <div className="mb-1.5 text-xs">Session</div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {opts.map((o) => (
                      <button
                        key={o.key}
                        onClick={() => onUpdate(selected.id, { sessionRef: o.value })}
                        className={`rounded-md px-2 py-1.5 text-[11px] transition ${
                          refKey === o.key
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-muted/50 text-foreground hover:bg-muted'
                        }`}
                      >{o.label}</button>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* Sensitivity */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-xs">Sensitivity</span>
                <span className="text-[10px] text-muted-foreground">
                  {selectedResult ? `${selectedResult.numBins} bins` : '—'}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(['fine', 'normal', 'coarse'] as Sensitivity[]).map((s) => (
                  <button
                    key={s}
                    onClick={() => onUpdate(selected.id, { sensitivity: s })}
                    className={`rounded-md px-2 py-1.5 text-xs capitalize transition ${
                      selected.sensitivity === s
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-muted/50 text-foreground hover:bg-muted'
                    }`}
                  >
                    {s}
                    <span className="ml-1 text-[9px] opacity-60">ATR/{SENSITIVITY_DIVISOR[s]}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Value area % */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-xs">Value Area %</span>
                <span className="text-xs font-mono">{selected.valueAreaPct}%</span>
              </div>
              <input
                type="range" min={50} max={95} step={1}
                value={selected.valueAreaPct}
                onChange={(e) => onUpdate(selected.id, { valueAreaPct: Number(e.target.value) })}
                className="w-full"
              />
            </div>

            {/* Profile width */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-xs">Profile width</span>
                <span className="text-xs font-mono">{selected.widthPct}%</span>
              </div>
              <input
                type="range" min={10} max={50} step={1}
                value={selected.widthPct}
                onChange={(e) => onUpdate(selected.id, { widthPct: Number(e.target.value) })}
                className="w-full"
              />
            </div>

            {/* Side */}
            <div>
              <div className="mb-1.5 text-xs">Side</div>
              <div className="grid grid-cols-3 gap-1.5">
                {(['right', 'left', 'symmetric'] as const).map((s) => (
                  <button
                    key={s}
                    onClick={() => onUpdate(selected.id, { side: s })}
                    className={`rounded-md px-2 py-1.5 text-xs capitalize transition ${
                      selected.side === s
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-muted/50 text-foreground hover:bg-muted'
                    }`}
                  >{s}</button>
                ))}
              </div>
            </div>

            {/* Toggles */}
            <div className="space-y-2 rounded-md bg-muted/30 p-2.5">
              <label className="flex items-center justify-between text-xs">
                <span>Show POC line</span>
                <Switch checked={selected.showPoc} onCheckedChange={(v) => onUpdate(selected.id, { showPoc: !!v })} />
              </label>
              <label className="flex items-center justify-between text-xs">
                <span>Show VAH / VAL</span>
                <Switch checked={selected.showVa} onCheckedChange={(v) => onUpdate(selected.id, { showVa: !!v })} />
              </label>
              <label className="flex items-center justify-between text-xs opacity-60">
                <span>Show HVN / LVN <span className="ml-1 rounded bg-primary/15 px-1 py-0.5 text-[9px] font-bold text-primary">PRO</span></span>
                <Switch checked={selected.showHvnLvn} disabled onCheckedChange={(v) => onUpdate(selected.id, { showHvnLvn: !!v })} />
              </label>
            </div>
          </div>
        )}
      </div>
    </ToolBottomSheet>
  );
}
