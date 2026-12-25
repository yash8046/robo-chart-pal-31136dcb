import { supabase } from '@/integrations/supabase/client';
import { formatInCurrency, getCachedUsdToInrRate } from '@/lib/exchangeRate';
import { readDevice, writeDevice } from '@/lib/deviceCache';

/**
 * Price alerts. With an account they live on the server, which checks them about once a minute
 * (watch-prices), so they also work while the app is closed. A guest keeps them on the device,
 * where they can only be checked while the chart is open.
 */
export interface PriceAlert {
  id: string;
  kind: 'stock' | 'crypto';
  symbol: string;
  condition: 'above' | 'below';
  /** In the currency of the exchange: rupees for Indian shares, dollars for US shares and crypto. */
  price: number;
  /** The level as the user saw it when setting it. */
  label: string;
  triggered: boolean;
  createdAt: number;
}
export type NewPriceAlert = Pick<PriceAlert, 'kind' | 'symbol' | 'condition' | 'price' | 'label'>;
export interface AlertList { onServer: boolean; alerts: PriceAlert[] }

const DEVICE_KEY = 'price_alerts';
const cacheKey = (userId: string) => `price_alerts:${userId}`;
const COLUMNS = 'id,kind,symbol,condition,price,label,status,created_at';
/** The table arrives with migration 20261224180000; until then alerts stay on the device. */
const NO_TABLE = new Set(['PGRST205', '42P01']);

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the table is not in the generated types yet
const table = () => (supabase as any).from('price_alerts');

interface Row { id: string; kind: 'stock' | 'crypto'; symbol: string; condition: 'above' | 'below'; price: number | string; label: string; status: string; created_at: string }
const fromRow = (r: Row): PriceAlert => ({
  id: r.id, kind: r.kind, symbol: r.symbol, condition: r.condition, price: Number(r.price), label: r.label,
  triggered: r.status === 'triggered', createdAt: Date.parse(r.created_at),
});

export const alertLabel = (price: number, currency: 'INR' | 'USD') => formatInCurrency(price, currency, { decimals: price < 1 ? 8 : 2 });

/** Older versions stored neither kind nor label, and crypto levels in rupees. */
export function readDeviceAlerts(): PriceAlert[] {
  const list = readDevice<(Partial<PriceAlert> & { symbol: string; price: number })[]>(DEVICE_KEY);
  if (!Array.isArray(list)) return [];
  return list.filter((a) => a?.symbol && Number(a.price) > 0).map((a) => {
    const old = !a.kind;
    const kind = a.kind ?? (/(USDT|USDC|BUSD)$/.test(a.symbol) ? 'crypto' : 'stock');
    const rupees = kind === 'crypto' || /\.(NS|BO)$/i.test(a.symbol);
    return {
      id: String(a.id), kind, symbol: a.symbol, condition: a.condition === 'below' ? 'below' : 'above',
      price: old && kind === 'crypto' ? a.price / getCachedUsdToInrRate() : a.price,
      label: a.label ?? (rupees ? alertLabel(a.price, 'INR') : a.price.toFixed(2)),
      triggered: !!a.triggered, createdAt: a.createdAt ?? Date.now(),
    };
  });
}

/** What the screen can show at once, before the server has answered. */
export const cachedAlerts = (userId: string | null): PriceAlert[] =>
  userId ? readDevice<PriceAlert[]>(cacheKey(userId)) ?? readDeviceAlerts() : readDeviceAlerts();

export function rememberAlerts(userId: string | null, { onServer, alerts }: AlertList) {
  writeDevice(userId && onServer ? cacheKey(userId) : DEVICE_KEY, alerts);
}

export async function loadAlerts(userId: string): Promise<AlertList> {
  const { data, error } = await table().select(COLUMNS).eq('user_id', userId).order('created_at', { ascending: false }).limit(100);
  if (error) {
    if (NO_TABLE.has(error.code)) return { onServer: false, alerts: readDeviceAlerts() };
    throw error;
  }
  let alerts = (data as Row[]).map(fromRow);
  // Alerts set before signing in move to the account. What cannot move stays on the device.
  const device = readDeviceAlerts();
  if (device.length) {
    const left: PriceAlert[] = [];
    for (const alert of device.filter((a) => !a.triggered)) {
      try { alerts = [await insertAlert(alert), ...alerts]; } catch { left.push(alert); }
    }
    writeDevice(DEVICE_KEY, left);
  }
  return { onServer: true, alerts };
}

async function insertAlert({ kind, symbol, condition, price, label }: NewPriceAlert): Promise<PriceAlert> {
  const { data, error } = await table().insert({ kind, symbol, condition, price, label: label.slice(0, 24) }).select(COLUMNS).single();
  if (error) {
    throw new Error(/price_alert_limit/.test(error.message)
      ? 'You have 50 active alerts. Delete one to add another.'
      : 'The alert could not be saved. Check your connection and try again.');
  }
  return fromRow(data as Row);
}

export async function addAlert(onServer: boolean, alert: NewPriceAlert): Promise<PriceAlert> {
  if (onServer) return insertAlert(alert);
  return { ...alert, id: crypto.randomUUID(), triggered: false, createdAt: Date.now() };
}

export async function removeAlerts(onServer: boolean, ids: string[]): Promise<void> {
  if (!onServer || !ids.length) return;
  const { error } = await table().delete().in('id', ids);
  if (error) throw new Error('The alert could not be deleted. Check your connection and try again.');
}
