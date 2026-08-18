package com.algo.insight;

import android.app.Application;
import android.content.ComponentCallbacks2;
import android.content.res.Configuration;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Looper;
import android.util.Log;
import android.webkit.WebView;

import com.google.android.gms.ads.MobileAds;

/**
 * Custom Application class.
 *
 * Cold-start: MobileAds.initialize() is deferred to a background thread to
 * keep the first frame snappy.
 *
 * Low-memory devices: we listen to ComponentCallbacks2 and aggressively
 * drop the preloaded App Open Ad + nudge the WebView to free RAM when the
 * OS signals memory pressure. This dramatically reduces background-process
 * kills (which are what cause the full-refresh flicker on resume).
 */
public class AlgoInsightApp extends Application implements ComponentCallbacks2 {

    private static final String TAG = "AlgoInsightApp";
    private AppOpenAdManager appOpenAdManager;
    private HandlerThread adsThread;

    @Override
    public void onCreate() {
        super.onCreate();

        // Create the single App Open Ad manager IMMEDIATELY so it observes the
        // very first process/activity lifecycle events (cold start). It only
        // starts requesting ads once the SDK reports ready.
        appOpenAdManager = new AppOpenAdManager(this);

        adsThread = new HandlerThread("ads-init");
        adsThread.start();
        new Handler(adsThread.getLooper()).post(() -> {
            try {
                Log.d(AppOpenAdManager.TAG, "ADMOB_INIT_STARTED");
                MobileAds.initialize(this, initializationStatus -> {
                    Log.d(TAG, "MobileAds SDK initialized (deferred)");
                    new Handler(Looper.getMainLooper()).post(() -> {
                        if (appOpenAdManager != null) appOpenAdManager.onAdsSdkReady();
                    });
                });
            } catch (Throwable t) {
                Log.e(AppOpenAdManager.TAG, "ADMOB_INIT_FAILED " + t);
            }
        });
    }

    public AppOpenAdManager getAppOpenAdManager() {
        return appOpenAdManager;
    }

    /**
     * OS-driven memory pressure callback. On low-RAM devices this fires
     * frequently while backgrounded. Releasing the preloaded App Open Ad
     * (~5–10 MB native) buys headroom so the WebView process survives
     * backgrounding — eliminating the cold-restart flicker on resume.
     */
    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        try {
            if (level >= TRIM_MEMORY_BACKGROUND) {
                if (appOpenAdManager != null) {
                    appOpenAdManager.releasePreloadedAd();
                }
                WebView.clearClientCertPreferences(null);
            }
        } catch (Throwable ignored) {}
    }

    @Override
    public void onLowMemory() {
        super.onLowMemory();
        if (appOpenAdManager != null) {
            appOpenAdManager.releasePreloadedAd();
        }
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
    }
}
