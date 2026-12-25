import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.algo.insight',
  appName: 'Algo Insight',
  webDir: 'dist',
  // Paints the WebView surface BEFORE any HTML is parsed. Identical to
  // windowBackground + splash_background to eliminate the black cold-start
  // frame between the native splash dismiss and React's first paint.
  backgroundColor: '#000000',
  android: {
    backgroundColor: '#000000',
  },
  ios: {
    // Same brand surface as Android so the cold-start handoff never flashes.
    backgroundColor: '#000000',
    // The WebView must extend under the status bar / home indicator; the app
    // handles spacing itself with env(safe-area-inset-*).
    contentInset: 'never',
    // Native rubber-band scrolling on the outer WebView fights our own
    // scroll containers (charts, bottom sheets) — the page owns scrolling.
    scrollEnabled: true,
    limitsNavigationsToAppBoundDomains: false,
  },
  server: {
    androidScheme: 'https',
    iosScheme: 'capacitor',
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 3000,
      // React hides the native shield only after its splash surface has painted.
      // The independent JS failsafe still releases it if React cannot mount.
      launchAutoHide: false,
      // No fade — the moment React paints, the Capacitor shield is gone.
      // Every ms spent fading is cold-start time the user has to sit through.
      launchFadeOutDuration: 0,
      backgroundColor: '#000000',
      // Original brand logo on the launch theme's resolved light/dark surface.
      androidSplashResourceName: 'launch_background',
      // iOS uses the Splash image set in Assets.xcassets, which is now a plain
      // light/dark colour (no logo) matching the device theme.
      iosSplashResourceName: 'Splash',
      androidScaleType: 'FIT_XY',
      showSpinner: false,
      splashFullScreen: true,
      splashImmersive: true,
      useDialog: false,
    },
    // Native Google / Apple sign-in. `skipNativeAuth: false` means the plugin
    // completes the provider flow with the native iOS SDKs (GoogleSignIn /
    // ASAuthorization) INSIDE the app; the returned ID token is then exchanged
    // with our backend, exactly like the Android GoogleAuth plugin does.
    FirebaseAuthentication: {
      skipNativeAuth: false,
      providers: ['google.com', 'apple.com'],
    },
    // The same one-colour status icon as for push messages (AndroidManifest.xml).
    LocalNotifications: {
      smallIcon: 'ic_stat_notify',
      iconColor: '#0E9F8E',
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
