// Text Size slider — device-local app zoom. Scales the root font size, which
// cascades through all rem-based Tailwind utilities. Lives in Tools so it
// sits alongside the other per-device preferences.

import { RotateCcw } from 'lucide-react';
import ToolLayout from '@/components/tools/ToolLayout';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { cn } from '@/lib/utils';
import {
  DEFAULT_TEXT_SIZE, MIN_TEXT_SIZE, MAX_TEXT_SIZE, useTextSize,
} from '@/lib/appPreferences';

const PRESETS = [80, 90, 100, 110, 125] as const;

export default function TextSizePage() {
  const [size, setSize] = useTextSize();
  return (
    <ToolLayout title="Text Size">
      <section className="glass-card space-y-4 rounded-2xl p-5">
        <div className="flex items-baseline justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">Text size</h2>
            <p className="text-[11px] text-muted-foreground">Scales everything: menus, prices, charts' tick labels.</p>
          </div>
          <span className="font-mono text-2xl font-bold text-primary tabular-nums">{size}%</span>
        </div>

        <div className="rounded-xl border border-border/40 bg-background/60 p-4 text-center" style={{ fontSize: `${(size / 100) * 16}px` }}>
          <p className="text-sm font-semibold">The quick brown fox jumps over the lazy dog.</p>
          <p className="text-[11px] text-muted-foreground">Preview at the selected size.</p>
        </div>

        <Slider
          min={MIN_TEXT_SIZE}
          max={MAX_TEXT_SIZE}
          step={5}
          value={[size]}
          onValueChange={([next]) => typeof next === 'number' && setSize(next)}
          aria-label="Text size"
        />

        <div className="flex flex-wrap gap-2">
          {PRESETS.map(p => (
            <button
              key={p}
              type="button"
              onClick={() => setSize(p)}
              className={cn(
                'rounded-full border border-border/50 px-3 py-1.5 text-[11px] font-semibold',
                size === p ? 'bg-primary/15 text-primary border-primary/40' : 'text-muted-foreground',
              )}
            >
              {p}%
            </button>
          ))}
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto gap-1.5 text-[11px]"
            onClick={() => setSize(DEFAULT_TEXT_SIZE)}
            aria-label="Reset text size"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset
          </Button>
        </div>

        <p className="text-[10px] text-muted-foreground">
          This setting is saved on this device. It affects only this app — the system Android / iOS text size still rules everywhere else.
        </p>
      </section>
    </ToolLayout>
  );
}
