import type { CapacitorConfig } from '@capacitor/cli';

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
    // Deep link support: Android handles com.algo.insight:// scheme
    // IMPORTANT: You must also add the intent-filter to AndroidManifest.xml
    // See instructions in the deep link setup section below
    SplashScreen: {
      launchShowDuration: 2000,
      launchAutoHide: false, // we hide manually after React mounts
      launchFadeOutDuration: 400,
      backgroundColor: "#0B0F1A",
      androidSplashResourceName: "splash",
      androidScaleType: "CENTER_CROP",
      showSpinner: false,
      splashFullScreen: true,
      splashImmersive: true,
      useDialog: false,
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
