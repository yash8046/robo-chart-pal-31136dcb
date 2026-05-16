package com.algo.insight;

import android.app.Application;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Looper;
import android.util.Log;

import androidx.appcompat.app.AppCompatDelegate;

import com.google.android.gms.ads.MobileAds;

/**
 * Custom Application class.
 *
 * IMPORTANT — cold start performance:
 * MobileAds.initialize() does significant synchronous disk + process work on
 * the calling thread (despite the async callback). Running it in
 * Application.onCreate on the main thread BLOCKS the very first frame and is
 * the dominant cause of the 200–300ms black flash before the branded splash
 * paints. We defer it to a background HandlerThread and only touch the main
 * thread once init has completed. The launch theme + WebView background already
 * paint the brand surface, so first-frame is guaranteed to be branded.
 */
public class AlgoInsightApp extends Application {

    private static final String TAG = "AlgoInsightApp";
    private AppOpenAdManager appOpenAdManager;
    private HandlerThread adsThread;

    @Override
    public void onCreate() {
        // CRITICAL: Apply the user-selected app theme BEFORE anything else so
        // Android resolves values/ vs values-night/ resources (including the
        // splash window theme & @color/splash_background) using the app theme,
        // not the device system theme. This runs before MainActivity exists,
        // before the splash window is drawn, on every cold start.
        applyStoredNightMode();

        super.onCreate();

        adsThread = new HandlerThread("ads-init");
        adsThread.start();
        new Handler(adsThread.getLooper()).post(() -> {
            try {
                MobileAds.initialize(this, initializationStatus -> {
                    Log.d(TAG, "MobileAds SDK initialized (deferred)");
                    new Handler(Looper.getMainLooper()).post(() -> {
                        appOpenAdManager = new AppOpenAdManager(AlgoInsightApp.this);
                        appOpenAdManager.loadAd();
                    });
                });
            } catch (Throwable t) {
                Log.e(TAG, "MobileAds init failed", t);
            }
        });
    }

    public AppOpenAdManager getAppOpenAdManager() {
        return appOpenAdManager;
    }

    /**
     * Reads the persisted app theme written by ThemePrefsPlugin and forces the
     * AppCompat night-mode for the whole process. This makes Android resolve
     * the launch theme (values vs values-night) using the in-app selection so
     * the very first OS-painted splash frame matches the user's choice — even
     * when it differs from the device system theme.
     */
    private void applyStoredNightMode() {
        try {
            String theme = ThemePrefsPlugin.readTheme(this); // "light" | "dark" | "system"
            int mode;
            if ("dark".equals(theme)) {
                mode = AppCompatDelegate.MODE_NIGHT_YES;
            } else if ("light".equals(theme)) {
                mode = AppCompatDelegate.MODE_NIGHT_NO;
            } else {
                mode = AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM;
            }
            AppCompatDelegate.setDefaultNightMode(mode);
        } catch (Throwable t) {
            Log.e(TAG, "applyStoredNightMode failed", t);
        }
    }
}
