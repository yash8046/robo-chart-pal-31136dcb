import { lazy } from 'react';
import { Capacitor } from '@capacitor/core';

/**
 * React.lazy that recovers from a chunk that no longer exists after a new website
 * release: one hard reload fetches the new index.html with the new file names.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- any component, as in React.lazy itself
export const lazyWithRetry = <T extends React.ComponentType<any>>(factory: () => Promise<{ default: T }>) =>
  lazy(async () => {
    try {
      return await factory();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isChunkError =
        msg.includes('Failed to fetch dynamically imported module') ||
        msg.includes('Importing a module script failed') ||
        msg.includes('error loading dynamically imported module');
      if (isChunkError && typeof window !== 'undefined') {
        const KEY = '__chunk_reload_at__';
        const NATIVE_KEY = '__native_chunk_reload_done__';
        const lastReloadAt = Number(sessionStorage.getItem(KEY) || 0);
        const nativeAlreadyReloaded = Capacitor.isNativePlatform() && sessionStorage.getItem(NATIVE_KEY) === '1';
        if (!nativeAlreadyReloaded && Date.now() - lastReloadAt > 10 * 60_000) {
          sessionStorage.setItem(KEY, String(Date.now()));
          if (Capacitor.isNativePlatform()) sessionStorage.setItem(NATIVE_KEY, '1');
          window.location.reload();
          // Never resolves: the page is reloading.
          return new Promise<never>(() => {});
        }
      }
      throw err;
    }
  });
