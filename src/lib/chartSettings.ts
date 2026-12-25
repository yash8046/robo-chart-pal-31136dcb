/**
 * How charts look. One set of settings for every chart in the app, kept on the device
 * and copied to the account by lib/chartUiPrefsSync.
 */
import { useSyncExternalStore } from 'react';
import { readDevice, writeDevice } from '@/lib/deviceCache';

export type ChartPalette = 'classic' | 'mint' | 'blue' | 'mono' | 'custom';
export type ChartBackground = 'theme' | 'black' | 'slate' | 'white' | 'cream';

export interface ChartSettings {
  palette: ChartPalette;
  /** Used by the palette "custom". */
  up: string;
  down: string;
  borders: boolean;
  wicks: boolean;
  readout: boolean;
  volume: boolean;
  priceLine: boolean;
  priceLabel: boolean;
  countdown: boolean;
  highLow: boolean;
  scale: 'linear' | 'log' | 'percent';
  clock: '24' | '12';
  textSize: 'small' | 'normal' | 'large';
  background: ChartBackground;
  gridV: boolean;
  gridH: boolean;
  dayBreaks: boolean;
  crosshair: 'free' | 'snap';
  keepTool: boolean;
}

export const DEFAULT_CHART_SETTINGS: ChartSettings = {
  palette: 'classic', up: '#089981', down: '#F23645', borders: false, wicks: true,
  readout: true, volume: true, priceLine: true, priceLabel: true, countdown: true, highLow: true,
  scale: 'linear', clock: '24', textSize: 'normal',
  background: 'theme', gridV: true, gridH: true, dayBreaks: true, crosshair: 'free', keepTool: false,
};

const CHOICES: { [K in keyof ChartSettings]?: readonly string[] } = {
  palette: ['classic', 'mint', 'blue', 'mono', 'custom'],
  scale: ['linear', 'log', 'percent'],
  clock: ['24', '12'],
  textSize: ['small', 'normal', 'large'],
  background: ['theme', 'black', 'slate', 'white', 'cream'],
  crosshair: ['free', 'snap'],
};
const HEX = /^#[0-9a-f]{6}$/i;

/** Fills gaps and drops what this version does not know (another device may be older or newer). */
export function cleanChartSettings(value: unknown): ChartSettings {
  const given = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const out: Record<string, unknown> = { ...DEFAULT_CHART_SETTINGS };
  for (const key of Object.keys(out) as (keyof ChartSettings)[]) {
    const v = given[key];
    const ok = key === 'up' || key === 'down' ? typeof v === 'string' && HEX.test(v)
      : CHOICES[key] ? CHOICES[key]!.includes(v as string)
      : typeof v === 'boolean';
    if (ok) out[key] = v;
  }
  return out as unknown as ChartSettings;
}

export const CHART_SETTINGS_KEY = 'algoinsight:chart-settings:v1';
let current = cleanChartSettings(readDevice(CHART_SETTINGS_KEY));
const listeners = new Set<() => void>();

export const chartSettings = () => current;

export function setChartSettings(patch: Partial<ChartSettings>) {
  const next = cleanChartSettings({ ...current, ...patch });
  if (JSON.stringify(next) === JSON.stringify(current)) return;
  current = next;
  writeDevice(CHART_SETTINGS_KEY, next);
  listeners.forEach(l => l());
  window.dispatchEvent(new StorageEvent('storage', { key: CHART_SETTINGS_KEY, newValue: JSON.stringify(next) }));
}

if (typeof window !== 'undefined') {
  // From another tab, or from the account.
  window.addEventListener('storage', e => {
    if (e.key !== CHART_SETTINGS_KEY) return;
    const next = cleanChartSettings(readDevice(CHART_SETTINGS_KEY));
    if (JSON.stringify(next) === JSON.stringify(current)) return;
    current = next;
    listeners.forEach(l => l());
  });
}

export function useChartSettings(): ChartSettings {
  return useSyncExternalStore(l => { listeners.add(l); return () => { listeners.delete(l); }; }, chartSettings, chartSettings);
}

// ── Colours ───────────────────────────────────────────────────────────────

export const PALETTES: Record<Exclude<ChartPalette, 'custom'>, { label: string; up: string; down: string }> = {
  classic: { label: 'Green and red', up: '#089981', down: '#F23645' },
  mint: { label: 'Mint and coral', up: '#00C795', down: '#FF6B7A' },
  blue: { label: 'Blue and orange', up: '#2F81F7', down: '#F0883E' },
  mono: { label: 'Grey', up: '#9CA3AF', down: '#4B5563' },
};

/** Rising and falling candles. */
export function chartColors(s: ChartSettings = current): { up: string; down: string } {
  if (s.palette === 'custom') return { up: s.up, down: s.down };
  const { up, down } = PALETTES[s.palette];
  return { up, down };
}

export function withAlpha(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** Colour of a volume bar: the candle's, but quiet enough to stay behind the price. */
export const volumeColor = (rising: boolean, s?: ChartSettings) => withAlpha(chartColors(s)[rising ? 'up' : 'down'], 0.35);

const DARK = { '--foreground': '0 0% 98%', '--muted-foreground': '0 0% 70%', '--border': '0 0% 16%' };
const LIGHT = { '--foreground': '222 47% 11%', '--muted-foreground': '215 16% 38%', '--border': '214 20% 86%' };
export const BACKGROUNDS: Record<ChartBackground, { label: string; tokens: Record<string, string> }> = {
  theme: { label: 'App theme', tokens: {} },
  black: { label: 'Black', tokens: { ...DARK, '--chart-bg': '0 0% 0%' } },
  slate: { label: 'Slate', tokens: { ...DARK, '--chart-bg': '222 18% 11%' } },
  white: { label: 'White', tokens: { ...LIGHT, '--chart-bg': '0 0% 100%' } },
  cream: { label: 'Cream', tokens: { ...LIGHT, '--chart-bg': '42 55% 94%' } },
};
/** Put on the element around a chart, so that labels on top of it follow the chosen background too. */
export const chartScope = (s: ChartSettings) => BACKGROUNDS[s.background].tokens as React.CSSProperties;

/** Colours of the canvas, read where the chart stands: the F&O terminal has its own dark tokens. */
export function chartTheme(element: Element) {
  const background = getComputedStyle(element).getPropertyValue('--chart-bg').trim() || '0 0% 0%';
  const dark = parseFloat(background.split(/\s+/)[2]) < 50;
  return dark
    ? { dark, background: `hsl(${background})`, text: 'hsl(0 0% 74% / 0.85)', strong: '#fafafa', grid: 'hsl(0 0% 100% / 0.08)', border: 'hsl(0 0% 100% / 0.1)', label: '#26282d' }
    : { dark, background: `hsl(${background})`, text: 'hsl(215 16% 34% / 0.95)', strong: '#0f172a', grid: 'hsl(214 25% 50% / 0.16)', border: 'hsl(214 25% 55% / 0.35)', label: '#334155' };
}
export type ChartTheme = ReturnType<typeof chartTheme>;

/** Prices with two decimals; small coins keep the digits that matter. */
export const readoutPrice = (p: number) => p.toLocaleString('en-IN', Math.abs(p) >= 1 || p === 0
  ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumSignificantDigits: 4 });
