import type { CapacitorConfig } from '@capacitor/cli';

const nodeEnv = (globalThis as typeof globalThis & { process?: { env?: Record<string, string | undefined> } }).process?.env;
const GOOGLE_WEB_CLIENT_ID = nodeEnv?.VITE_GOOGLE_WEB_CLIENT_ID || '824601819203-tjv0qh87k7np2s1ad93kgddgn6co8smp.apps.googleusercontent.com';

const config: CapacitorConfig = {
  appId: 'com.algo.insight',
  appName: 'Algo Insight',
  webDir: 'dist',
  // Paints the WebView surface BEFORE any HTML is parsed. Identical to
  // windowBackground + splash_background to eliminate the black cold-start
  // frame between the native splash dismiss and React's first paint.
  backgroundColor: '#F4F7FB',
  android: {
    backgroundColor: '#F4F7FB',
  },
  server: {
    androidScheme: 'https',
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 3000,
      launchAutoHide: false,
      launchFadeOutDuration: 250,
      backgroundColor: '#F4F7FB',
      androidSplashResourceName: 'splash',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
      splashFullScreen: true,
      splashImmersive: true,
      useDialog: false,
    },
    FirebaseAuthentication: {
      skipNativeAuth: false,
      providers: ['google.com'],
      googleClientId: GOOGLE_WEB_CLIENT_ID,
    },
    // Stop the Android keyboard from physically resizing the WebView, which
    // would trigger full layout recalculations on every focus/blur. We handle
    // input visibility ourselves via scrollIntoView + safe-area padding.
    Keyboard: {
      resize: 'none' as any,
    },
  },
};

export default config;

/**
 * ═══════════════════════════════════════════════════════════════
 * ANDROID DEEP LINK SETUP (REQUIRED FOR GOOGLE LOGIN IN APP)
 * ═══════════════════════════════════════════════════════════════
 *
 * After running `npx cap sync android`, add this intent-filter to:
 *   android/app/src/main/AndroidManifest.xml
 *
 * Inside the <activity> tag (alongside the existing intent-filters):
 *
 * ```xml
 * <!-- Deep link for OAuth callback -->
 * <intent-filter>
 *     <action android:name="android.intent.action.VIEW" />
 *     <category android:name="android.intent.category.DEFAULT" />
 *     <category android:name="android.intent.category.BROWSABLE" />
 *     <data android:scheme="com.algo.insight" />
 * </intent-filter>
 * ```
 *
 * This allows Android to intercept com.algo.insight://auth/callback URLs
 * and open the native app instead of the browser.
 * ═══════════════════════════════════════════════════════════════
 */
