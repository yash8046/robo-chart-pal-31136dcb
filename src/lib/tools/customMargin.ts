// Rules of the custom margin settings. The server checks the same limits (save_custom_margin) and
// applies them (tools_stock_margin, tools_effective_margin); nothing here decides about money.

export type MarginMarket = 'IN' | 'US' | 'fno' | 'crypto';

export interface MarginSettings {
  stock_leverage: number;
  stock_interest_pct: number;
  pledge_charge: number;
  unpledge_charge: number;
  us_stock_leverage: number;
  us_stock_interest_pct: number;
  crypto_leverage: number;
  /** Share of the contract value, 0.05 to 1. Null: the margin of the app. */
  fno_margin_pct: number | null;
}
export type MarginKey = keyof MarginSettings;

export const MARGIN_DEFAULTS: MarginSettings = {
  stock_leverage: 1, stock_interest_pct: 0, pledge_charge: 0, unpledge_charge: 0,
  us_stock_leverage: 1, us_stock_interest_pct: 0, crypto_leverage: 1, fno_margin_pct: null,
};

export interface MarginField {
  key: MarginKey; label: string; hint: string; min: number; max: number; unit: '×' | '%' | '₹';
  /** One step of the slider. Fields without it are only typed. */
  step?: number;
  /** The stored value is this many times smaller than the shown one. */
  scale?: number; optional?: boolean;
}

const leverage = (key: MarginKey, hint: string): MarginField => ({ key, label: 'Leverage', hint, min: 1, max: 10, step: 0.5, unit: '×' });
const interest = (key: MarginKey, hint: string): MarginField => ({ key, label: 'Interest a year', hint, min: 0, max: 36, step: 0.5, unit: '%' });

export const MARGIN_FIELDS: Record<MarginMarket, MarginField[]> = {
  IN: [
    leverage('stock_leverage', 'For delivery orders. Intraday always uses 5×.'),
    interest('stock_interest_pct', 'On the borrowed part, for each day you hold.'),
    { key: 'pledge_charge', label: 'Pledge charge', hint: 'Once per buy order on leverage.', min: 0, max: 1000, unit: '₹' },
    { key: 'unpledge_charge', label: 'Unpledge charge', hint: 'Once when you sell them.', min: 0, max: 1000, unit: '₹' },
  ],
  US: [
    leverage('us_stock_leverage', 'For orders you keep overnight. US brokers usually allow 2×. Intraday always uses 5×.'),
    interest('us_stock_interest_pct', 'On the borrowed part, for each day you hold.'),
  ],
  fno: [{ key: 'fno_margin_pct', label: 'Margin', hint: 'Part of the contract value that is blocked when you sell options or trade futures.', min: 5, max: 100, step: 1, unit: '%', scale: 100, optional: true }],
  crypto: [leverage('crypto_leverage', 'For buy orders. No interest is charged.')],
};

const round = (n: number, digits = 2) => Math.round(n * 10 ** digits) / 10 ** digits;

export function fieldText(field: MarginField, settings: MarginSettings): string {
  const value = settings[field.key];
  return value === null ? '' : String(round(value * (field.scale ?? 1)));
}

/** The number to store, or what is wrong with the text. */
export function readField(field: MarginField, text: string): { value: number | null; error?: undefined } | { value?: undefined; error: string } {
  const clean = text.trim().replace(',', '.');
  if (!clean) return field.optional ? { value: null } : { error: `Enter a number from ${field.min} to ${field.max}.` };
  const n = Number(clean);
  if (!/^\d*\.?\d*$/.test(clean) || !Number.isFinite(n) || n < field.min || n > field.max) return { error: `Use a number from ${field.min} to ${field.max}.` };
  return { value: round(n / (field.scale ?? 1), 4) };
}

/** Reads what the server or the device stored; missing or broken values become the defaults. */
export function marginSettings(row: unknown): MarginSettings {
  const source = (row ?? {}) as Record<string, unknown>;
  const result = { ...MARGIN_DEFAULTS };
  for (const field of Object.values(MARGIN_FIELDS).flat()) {
    const raw = source[field.key];
    if (raw === null || raw === undefined || raw === '') continue;
    const n = Number(raw) * (field.scale ?? 1);
    if (Number.isFinite(n) && n >= field.min && n <= field.max) result[field.key] = Number(raw);
  }
  return result;
}

/** Cash and loan of a delivery buy. */
export function leveragedBuy(orderValue: number, multiple: number, interestPct: number) {
  const own = orderValue / Math.max(1, multiple);
  const borrowed = orderValue - own;
  return { own: round(own), borrowed: round(borrowed), interestPerDay: round((borrowed * interestPct) / 100 / 365) };
}

export const stockRule = (s: MarginSettings, us: boolean) => (us
  ? { leverage: s.us_stock_leverage, interestPct: s.us_stock_interest_pct, pledge: 0 }
  : { leverage: s.stock_leverage, interestPct: s.stock_interest_pct, pledge: s.stock_leverage > 1 ? s.pledge_charge : 0 });
