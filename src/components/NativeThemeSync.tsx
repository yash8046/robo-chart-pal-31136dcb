import { useEffect } from 'react';
import { useTheme } from 'next-themes';
import { persistNativeTheme } from '@/lib/nativeTheme';

/**
 * Mirrors next-themes selection into Android SharedPreferences via the
 * ThemePrefs native plugin. MainActivity reads this value BEFORE
 * super.onCreate on the next cold start to paint the correct theme as the
 * very first window/WebView frame — no flash of the wrong theme.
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
