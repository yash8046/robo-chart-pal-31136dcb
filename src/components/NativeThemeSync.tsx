import { useEffect } from 'react';
import { useTheme } from 'next-themes';
import { persistNativeTheme } from '@/lib/nativeTheme';

/**
 * Mirrors next-themes selection into native preferences. Android reads it
 * before Activity creation; iOS reads it before the WebView's first paint.
 *
 * Renders nothing; just a side-effect bridge.
 */
export default function NativeThemeSync() {
  const { theme } = useTheme();
  useEffect(() => {
    const t = theme === 'dark' || theme === 'light' ? theme : 'system';
    persistNativeTheme(t);
  }, [theme]);
  return null;
}
