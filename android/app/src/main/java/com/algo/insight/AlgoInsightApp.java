package com.algo.insight;

import android.app.Application;
import android.content.ComponentCallbacks2;
import android.content.res.Configuration;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.webkit.WebView;

/**
 * Custom Application class.
 *
 * STARTUP CONTRACT: nothing ad-related may ever be able to abort
 * Application.onCreate(). A Throwable escaping onCreate kills the process
 * BEFORE MainActivity/Capacitor/WebView exist — the user sees an instant
 * "app keeps stopping" with no UI at all. Therefore:
 *
 *   - the ad subsystem is constructed inside its own isolated try/catch, and
 *   - SDK initialization is kicked off from a main-looper post, i.e. AFTER
 *     onCreate() has returned and Capacitor's own startup is underway, so the
 *     ads SDK can never contend for the first frame.
 *
 * Low-memory devices: we listen to ComponentCallbacks2 and aggressively drop
 * the preloaded App Open Ad + nudge the WebView to free RAM when the OS
 * signals memory pressure.
 */
public class AlgoInsightApp extends Application implements ComponentCallbacks2 {

    private static final String TAG = "STARTUP_AD";

    /** Null whenever the ad subsystem failed to construct — every caller null-checks. */
    private volatile AppOpenAdManager appOpenAdManager;

    @Override
    public void onCreate() {
        super.onCreate();

        // ── Isolated ad-subsystem bootstrap ─────────────────────────────
        // Constructing the manager only registers lifecycle observers; it does
        // not touch the Mobile Ads SDK. Still isolated: ProcessLifecycleOwner or
        // SharedPreferences can throw on odd OEM/direct-boot conditions.
        try {
            appOpenAdManager = new AppOpenAdManager(this);
        } catch (Throwable t) {
            appOpenAdManager = null;
            Log.e(TAG, "ad subsystem disabled for this process: " + t);
        }

        // Defer SDK initialization off the critical Application.onCreate path.
        // AdsInitializer itself runs MobileAds.initialize() on a background
        // thread with a watchdog, so nothing here can stall the first frame.
        new Handler(Looper.getMainLooper()).post(() -> {
            try {
                // Paid users see no automatic ads: leave the SDK (its WebView, memory and network
                // calls) off. It starts when they lose the plan or choose to watch a rewarded ad.
                AppOpenAdManager manager = appOpenAdManager;
                if (manager != null && manager.isAdFree()) {
                    Log.d(TAG, "initialization skipped: ad-free");
                    return;
                }
                Log.d(TAG, "initialization started");
                AdsInitializer.whenReady(this, () -> {
                    AppOpenAdManager m = appOpenAdManager;
                    if (m != null) m.onAdsSdkReady();
                });
            } catch (Throwable t) {
                Log.e(TAG, "initialization failed safely: " + t);
            }
        });
    }

    public AppOpenAdManager getAppOpenAdManager() {
        return appOpenAdManager;
    }

    /**
     * OS-driven memory pressure callback. Releasing the preloaded App Open Ad
     * (~5–10 MB native) buys headroom so the WebView process survives
     * backgrounding — eliminating the cold-restart flicker on resume.
     */
    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        try {
            if (level >= TRIM_MEMORY_BACKGROUND) {
                AppOpenAdManager m = appOpenAdManager;
                if (m != null) m.releasePreloadedAd();
                WebView.clearClientCertPreferences(null);
            }
        } catch (Throwable ignored) {}
    }

    @Override
    public void onLowMemory() {
        super.onLowMemory();
        try {
            AppOpenAdManager m = appOpenAdManager;
            if (m != null) m.releasePreloadedAd();
        } catch (Throwable ignored) {}
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
    }
}
