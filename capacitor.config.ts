import type { CapacitorConfig } from '@capacitor/cli';

const nodeEnv = (globalThis as typeof globalThis & { process?: { env?: Record<string, string | undefined> } }).process?.env;
const GOOGLE_WEB_CLIENT_ID = nodeEnv?.VITE_GOOGLE_WEB_CLIENT_ID || '824601819203-tjv0qh87k7np2s1ad93kgddgn6co8smp.apps.googleusercontent.com';

const config: CapacitorConfig = {
  appId: 'com.algo.insight',
  appName: 'Algo Insight',
  webDir: 'dist',
  server: {
    // For dev: uncomment below line and replace with your sandbox URL
    // url: 'https://a7e49e9c-df92-462b-b2eb-f8503170d316.lovableproject.com?forceHideBadge=true',
    // For production: comment out the url above
    androidScheme: 'https',
  },
  plugins: {
    SplashScreen: {
      // Hard fallback only — we hide manually from JS once the custom splash mounts.
      launchShowDuration: 3000,
      launchAutoHide: false,
      launchFadeOutDuration: 250,
      backgroundColor: "#0B0F1A",
      androidSplashResourceName: "launch_background",
      androidScaleType: "CENTER_CROP",
      showSpinner: false,
      splashFullScreen: true,
      splashImmersive: true,
      useDialog: false,
    },
    FirebaseAuthentication: {
      skipNativeAuth: false,
      providers: ["google.com"],
      googleClientId: GOOGLE_WEB_CLIENT_ID,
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
