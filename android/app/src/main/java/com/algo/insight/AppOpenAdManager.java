package com.algo.insight;

import android.app.Activity;
import android.app.Application;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.util.Log;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.lifecycle.DefaultLifecycleObserver;
import androidx.lifecycle.LifecycleOwner;
import androidx.lifecycle.ProcessLifecycleOwner;

import com.google.android.gms.ads.AdError;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.FullScreenContentCallback;
import com.google.android.gms.ads.LoadAdError;
import com.google.android.gms.ads.appopen.AppOpenAd;

/**
 * Manages App Open Ads lifecycle.
 * Shows ad on cold start and when returning from background (>30s).
 * Only one ad per session to respect user experience.
 */
public class AppOpenAdManager implements Application.ActivityLifecycleCallbacks, DefaultLifecycleObserver {

    private static final String TAG = "AppOpenAdManager";

    // Test ad unit — replace with production ID for release
    private static final String TEST_AD_UNIT_ID = "ca-app-pub-3940256099942544/9257395921";
    private static final String PROD_AD_UNIT_ID = "ca-app-pub-8367984144739081/6340113106";

    // Test ads enabled for release validation
    private static final boolean USE_TEST_ADS = false;

    private static final long BACKGROUND_THRESHOLD_MS = 30_000; // 30 seconds
    private static final long AD_EXPIRY_MS = 4 * 60 * 60 * 1000; // 4 hours

    private final Application application;
    private AppOpenAd appOpenAd = null;
    private boolean isLoadingAd = false;
    private boolean isShowingAd = false;
    private long loadTime = 0;
    private long backgroundTimestamp = 0;
    private boolean hasShownColdStartAd = false;
    private Activity currentActivity = null;
    private boolean adFree = false;

    private static final String PREFS_NAME = "admob_prefs";
    private static final String KEY_AD_FREE = "ad_free";

    public AppOpenAdManager(Application application) {
        this.application = application;
        // Read cached ad-free flag synchronously so cold-start ads are
        // suppressed for Pro users even before JS bridge boots.
        SharedPreferences prefs = application.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        this.adFree = prefs.getBoolean(KEY_AD_FREE, false);
        application.registerActivityLifecycleCallbacks(this);
        ProcessLifecycleOwner.get().getLifecycle().addObserver(this);
    }

    /** Persist + apply ad-free flag. Called from JS via AppOpenAdPlugin. */
    public void setAdFree(boolean value) {
        this.adFree = value;
        application.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit().putBoolean(KEY_AD_FREE, value).apply();
        if (value) {
            appOpenAd = null; // drop any preloaded ad
        }
    }

    /**
     * Release any preloaded ad to free native memory. Called by the
     * Application's onTrimMemory/onLowMemory hooks so the process survives
     * backgrounding on low-RAM devices. The ad is transparently reloaded
     * the next time the app comes to the foreground.
     */
    public void releasePreloadedAd() {
        if (!isShowingAd) {
            appOpenAd = null;
            loadTime = 0;
        }
    }

    /** Load an app open ad. Safe to call multiple times — prevents duplicates. */
    public void loadAd() {
        if (adFree) return;
        if (isLoadingAd || isAdAvailable()) {
            return;
        }

        isLoadingAd = true;
        String adUnitId = USE_TEST_ADS ? TEST_AD_UNIT_ID : PROD_AD_UNIT_ID;
        AdRequest request = new AdRequest.Builder().build();

        Log.d(TAG, "Loading App Open Ad...");

        AppOpenAd.load(application, adUnitId, request, new AppOpenAd.AppOpenAdLoadCallback() {
            @Override
            public void onAdLoaded(@NonNull AppOpenAd ad) {
                appOpenAd = ad;
                isLoadingAd = false;
                loadTime = System.currentTimeMillis();
                Log.d(TAG, "App Open Ad loaded successfully");
            }

            @Override
            public void onAdFailedToLoad(@NonNull LoadAdError loadAdError) {
                isLoadingAd = false;
                Log.e(TAG, "App Open Ad failed to load: " + loadAdError.getMessage());
            }
        });
    }

    /** Check if a valid (non-expired) ad is available */
    private boolean isAdAvailable() {
        return appOpenAd != null && !isAdExpired();
    }

    private boolean isAdExpired() {
        return (System.currentTimeMillis() - loadTime) > AD_EXPIRY_MS;
    }

    /** Show ad if available. Returns true if shown, false otherwise. */
    public boolean showAdIfAvailable() {
        if (adFree) {
            Log.d(TAG, "Ad-free user — skipping App Open Ad");
            return false;
        }
        if (isShowingAd) {
            Log.d(TAG, "Already showing an ad");
            return false;
        }

        if (!isAdAvailable()) {
            Log.d(TAG, "No ad available, loading one");
            loadAd();
            return false;
        }

        if (currentActivity == null) {
            Log.d(TAG, "No current activity to show ad on");
            return false;
        }

        Log.d(TAG, "Showing App Open Ad");
        isShowingAd = true;

        appOpenAd.setFullScreenContentCallback(new FullScreenContentCallback() {
            @Override
            public void onAdDismissedFullScreenContent() {
                Log.d(TAG, "App Open Ad dismissed");
                appOpenAd = null;
                isShowingAd = false;
                loadAd();
            }

            @Override
            public void onAdFailedToShowFullScreenContent(@NonNull AdError adError) {
                Log.e(TAG, "App Open Ad failed to show: " + adError.getMessage());
                appOpenAd = null;
                isShowingAd = false;
                loadAd();
            }

            @Override
            public void onAdShowedFullScreenContent() {
                Log.d(TAG, "App Open Ad shown");
            }
        });

        appOpenAd.show(currentActivity);
        return true;
    }

    // ─── DefaultLifecycleObserver (process lifecycle) ───

    @Override
    public void onStart(@NonNull LifecycleOwner owner) {
        // App came to foreground
        if (!hasShownColdStartAd) {
            // Cold start — show ad
            hasShownColdStartAd = true;
            showAdIfAvailable();
        } else if (backgroundTimestamp > 0) {
            long elapsed = System.currentTimeMillis() - backgroundTimestamp;
            if (elapsed >= BACKGROUND_THRESHOLD_MS) {
                showAdIfAvailable();
            }
        }
    }

    @Override
    public void onStop(@NonNull LifecycleOwner owner) {
        // App went to background
        backgroundTimestamp = System.currentTimeMillis();
    }

    // ─── ActivityLifecycleCallbacks (track current activity) ───

    @Override
    public void onActivityCreated(@NonNull Activity activity, @Nullable Bundle savedInstanceState) {}

    @Override
    public void onActivityStarted(@NonNull Activity activity) {
        currentActivity = activity;
    }

    @Override
    public void onActivityResumed(@NonNull Activity activity) {
        currentActivity = activity;
    }

    @Override
    public void onActivityPaused(@NonNull Activity activity) {}

    @Override
    public void onActivityStopped(@NonNull Activity activity) {}

    @Override
    public void onActivitySaveInstanceState(@NonNull Activity activity, @NonNull Bundle outState) {}

    @Override
    public void onActivityDestroyed(@NonNull Activity activity) {
        if (currentActivity == activity) {
            currentActivity = null;
        }
    }
}
