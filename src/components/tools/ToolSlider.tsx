// The slider of the Tools settings: a thin line, a large grip, and what the two ends mean.
import * as SliderPrimitive from '@radix-ui/react-slider';
import { cn } from '@/lib/utils';

export default function ToolSlider({ label, value, valueText, min, max, step = 1, low, high, disabled, onChange, className }: {
  label: string; value: number; min: number; max: number; step?: number;
  /** What a screen reader says instead of the bare number. */
  valueText?: string; low?: string; high?: string;
  disabled?: boolean; onChange: (value: number) => void; className?: string;
}) {
  return (
    <div className={cn(disabled && 'opacity-50', className)}>
      <SliderPrimitive.Root
        value={[Math.min(max, Math.max(min, value))]} min={min} max={max} step={step} disabled={disabled} onValueChange={([next]) => onChange(next)}
        className="relative flex h-9 w-full touch-none select-none items-center"
      >
        <SliderPrimitive.Track className="relative h-1 w-full grow overflow-hidden rounded-full bg-foreground/10"><SliderPrimitive.Range className="absolute h-full rounded-full bg-primary" /></SliderPrimitive.Track>
        <SliderPrimitive.Thumb
          aria-label={label} aria-valuetext={valueText}
          className="block h-[22px] w-[22px] rounded-full bg-white shadow-[0_1px_5px_rgb(0_0_0/0.35)] ring-1 ring-black/5 outline-none transition-transform duration-150 focus-visible:ring-2 focus-visible:ring-primary active:scale-110 motion-reduce:transition-none"
        />
      </SliderPrimitive.Root>
      {(low || high) && <div aria-hidden className="flex justify-between text-xs text-muted-foreground"><span>{low}</span><span>{high}</span></div>}
    </div>
  );
}
