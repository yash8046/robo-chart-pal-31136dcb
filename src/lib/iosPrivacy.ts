import { Capacitor } from '@capacitor/core';

/** Native iOS only: never apply a device privacy policy to Android/web. */
export function usesLocalIosPreferences(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios';
}

export interface IosDevicePreferences {
  appleName?: string;
  user_region?: 'INDIA' | 'GLOBAL';
  display_currency?: 'INR' | 'USD';
  region_chosen_at?: string;
  notification_timezone?: string;
  notification_markets?: ('IN_STOCKS' | 'US_STOCKS' | 'CRYPTO')[];
  /** Set once the account's existing saved region has been read (read-only). */
  server_region_checked?: boolean;
}

const keyFor = (owner: string) => `algoinsight:ios-preferences:${owner}`;
export function readIosPreferences(owner: string): IosDevicePreferences {
  try {
    const value = JSON.parse(localStorage.getItem(keyFor(owner)) || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}

export function saveIosPreferences(owner: string, patch: IosDevicePreferences): void {
  localStorage.setItem(keyFor(owner), JSON.stringify({ ...readIosPreferences(owner), ...patch }));
  window.dispatchEvent(new Event('ios-device-preferences-updated'));
}

export function iosDisplayName(owner: string, providerName: string): string {
  return readIosPreferences(owner).appleName?.trim() || providerName.trim() || 'Trader';
}