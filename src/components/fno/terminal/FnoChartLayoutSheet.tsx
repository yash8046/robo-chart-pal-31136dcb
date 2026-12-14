// Chart-layout picker — the ZeroStake "Chart layout" bottom sheet.
//
// Four modes, matching ZS's ChartLayoutMode enum (verified via REA on
// libapp.so string pool: "Chart layout", "Index + Option", "Option + Option:
// CE and PE by default.", "chartLayoutMode"):
//
//   index          Single chart: the underlying / index.
//   option         Single chart: the currently selected option contract.
//   index-option   Stacked: underlying on top, selected option below.
//   option-option  Stacked: CE on top, PE on bottom (same expiry + strike).
//
// Mode is stored device-local (per src/AGENTS.md "chart UI stays device-local")
// in FnoTerminalLayout under `fno_chart_layout_mode:v1`. Modes that need an
// option selection are disabled when no strike is set yet.

import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';

export type ChartLayoutMode = 'index' | 'option' | 'index-option' | 'option-option';

export const isChartLayoutMode = (v: unknown): v is ChartLayoutMode =>
  v === 'index' || v === 'option' || v === 'index-option' || v === 'option-option';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: ChartLayoutMode;
  onModeChange: (mode: ChartLayoutMode) => void;
  /** e.g. "NIFTY". Shown as the index chip label. */
  indexLabel: string;
  /** e.g. "25900 CE". Shown on single-option and dual cards. May be null
   *  when the user hasn't picked a strike yet; option-modes are then disabled. */
  optionLabel: string | null;
  /** The other side's label (if `optionLabel` is "25900 CE", this is "25900 PE"
   *  for the same expiry + strike). Null when no strike. */
  otherOptionLabel: string | null;
}

export default function FnoChartLayoutSheet({
  open,
  onOpenChange,
  mode,
  onModeChange,
  indexLabel,
  optionLabel,
  otherOptionLabel,
}: Props) {
  const optionReady = !!optionLabel;
  const pairReady = !!(optionLabel && otherOptionLabel);

  const pick = (next: ChartLayoutMode) => {
    onModeChange(next);
    onOpenChange(false);
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="z-[200] rounded-t-2xl border-t border-border/60 px-0 pb-6">
        <SheetHeader className="px-5 pb-4 pt-2">
          <SheetTitle className="text-center text-lg font-semibold">Chart layout</SheetTitle>
        </SheetHeader>
        <div className="grid grid-cols-2 gap-3 px-4">
          <LayoutCard
            active={mode === 'index'}
            disabled={false}
            onSelect={() => pick('index')}
            label={indexLabel}
            caption={indexLabel}
          >
            <SinglePreview text={indexLabel} active={mode === 'index'} />
          </LayoutCard>

          <LayoutCard
            active={mode === 'option'}
            disabled={!optionReady}
            onSelect={() => pick('option')}
            label={optionLabel ?? 'Option'}
            caption={optionLabel ?? 'Pick a strike'}
          >
            <SinglePreview text={optionLabel ?? '—'} active={mode === 'option'} highlighted />
          </LayoutCard>

          <LayoutCard
            active={mode === 'index-option'}
            disabled={!optionReady}
            onSelect={() => pick('index-option')}
            label="Index + Option"
            caption="Index + Option"
          >
            <StackedPreview
              top={{ text: indexLabel, highlighted: false }}
              bottom={{ text: optionLabel ?? '—', highlighted: true }}
            />
          </LayoutCard>

          <LayoutCard
            active={mode === 'option-option'}
            disabled={!pairReady}
            onSelect={() => pick('option-option')}
            label="Option + Option"
            caption="Option + Option"
          >
            <StackedPreview
              top={{ text: optionLabel ?? '—', highlighted: true }}
              bottom={{ text: otherOptionLabel ?? '—', highlighted: false }}
            />
          </LayoutCard>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function LayoutCard({
  active,
  disabled,
  onSelect,
  label,
  caption,
  children,
}: {
  active: boolean;
  disabled: boolean;
  onSelect: () => void;
  label: string;
  caption: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={disabled ? undefined : onSelect}
      aria-pressed={active}
      aria-label={`Use ${label} layout`}
      disabled={disabled}
      className={cn(
        'flex w-full flex-col items-stretch gap-2 rounded-2xl p-3 text-left transition-colors',
        active
          ? 'border-2 border-primary/60 bg-primary/5'
          : 'border border-border/50 bg-card/40 hover:bg-card/60',
        disabled && 'cursor-not-allowed opacity-40',
      )}
    >
      {children}
      <span
        className={cn(
          'text-center text-[12.5px] font-medium',
          active ? 'text-primary' : 'text-foreground/80',
        )}
      >
        {caption}
      </span>
    </button>
  );
}

function SinglePreview({ text, active, highlighted = false }: { text: string; active: boolean; highlighted?: boolean }) {
  return (
    <div
      className={cn(
        'flex h-24 items-center justify-center rounded-xl border px-2 text-center font-semibold tracking-tight',
        highlighted
          ? 'border-primary/40 bg-primary/30 text-foreground'
          : 'border-border/70 bg-background text-foreground/80',
        active && 'ring-1 ring-primary/40',
      )}
    >
      <span className="text-[13px] font-semibold">{text}</span>
    </div>
  );
}

function StackedPreview({
  top,
  bottom,
}: {
  top: { text: string; highlighted: boolean };
  bottom: { text: string; highlighted: boolean };
}) {
  return (
    <div className="flex h-24 flex-col gap-1.5">
      <PreviewRow text={top.text} highlighted={top.highlighted} />
      <PreviewRow text={bottom.text} highlighted={bottom.highlighted} />
    </div>
  );
}

function PreviewRow({ text, highlighted }: { text: string; highlighted: boolean }) {
  return (
    <div
      className={cn(
        'flex flex-1 items-center justify-center rounded-md border px-2 text-[11px] font-semibold tracking-tight',
        highlighted
          ? 'border-primary/40 bg-primary/30 text-foreground'
          : 'border-border/70 bg-background text-foreground/85',
      )}
    >
      {text}
    </div>
  );
}
