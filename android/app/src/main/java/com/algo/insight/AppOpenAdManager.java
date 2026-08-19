package com.algo.insight;

import android.app.Activity;
import android.app.Application;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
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
 * Single, native-lifecycle-driven App Open Ad manager.
 *
 * Architecture (Google's official App Open Ads guidance):
 *   Application.onCreate -> new AppOpenAdManager (registers lifecycle observers)
 *   MobileAds init completes -> onAdsSdkReady() -> loadAd()
 *   ProcessLifecycleOwner ON_START -> show if a valid ad is available
 *   Cold start -> if the ad arrives inside the cold-start window, show it;
 *                 after that window a late ad is never slammed over content.
 *   Dismiss/fail-to-show -> clear + immediately preload the next ad.
 *
 * Only ONE instance may exist; it is owned by AlgoInsightApp.
 */
public class AppOpenAdManager implements Application.ActivityLifecycleCallbacks, DefaultLifecycleObserver {

    /** Unique Logcat tag requested for diagnostics. */
    public static final String TAG = "AlgoInsightAdMob";

    // ─── Central ad-unit configuration (single source of truth) ───
    /** Production App Open ad unit. */
    private static final String PROD_AD_UNIT_ID = "ca-app-pub-8367984144739081/6340113106";
    /** Google's official App Open test unit — DEBUG builds only. */
    private static final String TEST_AD_UNIT_ID = "ca-app-pub-3940256099942544/9257395921";
    /** Flip to false to force production units even in debug builds. */
    private static final boolean USE_TEST_ADS_IN_DEBUG = true;

    /** True only for debuggable (non-release) builds — no BuildConfig dependency. */
    private static boolean isDebuggable(Context context) {
        try {
            return (context.getApplicationInfo().flags
                & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        } catch (Throwable t) {
            return false;
        }
    }

    private String adUnitId() {
        return (USE_TEST_ADS_IN_DEBUG && isDebuggable(application)) ? TEST_AD_UNIT_ID : PROD_AD_UNIT_ID;
    }

    // ─── Timings ───
    /** Google: App Open Ads expire 4 hours after load. */
    private static final long AD_EXPIRY_MS = 4 * 60 * 60 * 1000L;
    /** Cold start: how long after process start a late-arriving ad may still show. */
    private static final long COLD_START_WINDOW_MS = 30_000L;
    /** Minimum time in background before a resume ad is allowed. */
    private static final long MIN_BACKGROUND_MS = 30_000L;
    /** Minimum gap between two App Open shows. */
    private static final long MIN_SHOW_INTERVAL_MS = 60_000L;
    /** Retry backoff after a failed load (no tight loops). */
    private static final long[] RETRY_BACKOFF_MS = { 15_000L, 60_000L, 300_000L };

    private static final String PREFS_NAME = "admob_prefs";
    private static final String KEY_AD_FREE = "ad_free";

    private final Application application;
    private final Handler main = new Handler(Looper.getMainLooper());

    private AppOpenAd appOpenAd = null;
    private boolean isLoadingAd = false;
    private boolean isShowingAd = false;
    private long loadTime = 0L;
    private Activity currentActivity = null;
    /**
     * True only between onActivityResumed and onActivityPaused. Showing a
     * fullscreen ad while the Activity is merely STARTED (ProcessLifecycleOwner
     * ON_START fires before onResume) leaves the window manager mid-transition
     * with no focused window — the exact "Input dispatching timed out (No
     * focused window)" ANR seen in Play Console.
     */
    private boolean activityResumed = false;
    /** Set when a show was requested before the Activity finished resuming. */
    private boolean showPendingOnResume = false;

    private boolean adsSdkReady = false;
    private boolean adFree = false;
    /** Set by JS while another fullscreen ad (interstitial/rewarded) is on screen. */
    private boolean suppressed = false;
    /**
     * When false, the native lifecycle (cold start / ON_START resume) never shows
     * an ad on its own — JS drives it through showAdIfAvailable() so the Admin
     * Panel ad-format configuration is always honoured.
     */
    private boolean startupAutoShowEnabled = true;
    private boolean resumeAutoShowEnabled = true;

    private final long processStartTime = System.currentTimeMillis();
    private boolean coldStartHandled = false;
    private boolean foreground = false;
    private long backgroundedAt = 0L;
    private long lastShownAt = 0L;
    private int retryAttempt = 0;
    private boolean retryScheduled = false;

    public AppOpenAdManager(Application application) {
        this.application = application;
        SharedPreferences prefs = application.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        this.adFree = prefs.getBoolean(KEY_AD_FREE, false);
        application.registerActivityLifecycleCallbacks(this);
        ProcessLifecycleOwner.get().getLifecycle().addObserver(this);
        Log.d(TAG, "AppOpenAdManager created (adFree=" + adFree + ", unit=" + adUnitId() + ")");
    }

    // ─── External control ───

    /** Called once MobileAds.initialize() has completed. */
    public void onAdsSdkReady() {
        if (adsSdkReady) return;
        adsSdkReady = true;
        Log.d(TAG, "ADMOB_INIT_COMPLETED");
        loadAd();
    }

    /** Persist + apply ad-free flag (Pro users / admin kill switch). */
    public void setAdFree(boolean value) {
        this.adFree = value;
        application.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit().putBoolean(KEY_AD_FREE, value).apply();
        if (value) {
            appOpenAd = null;
            loadTime = 0L;
        }
    }

    /** JS marks another fullscreen ad as active so App Open never overlaps it. */
    public void setSuppressed(boolean value) {
        this.suppressed = value;
    }

    /** JS enables/disables native lifecycle auto-show (admin config driven). */
    public void setAutoShow(boolean startup, boolean resume) {
        this.startupAutoShowEnabled = startup;
        this.resumeAutoShowEnabled = resume;
        // Admin config arrives from the WebView after ProcessLifecycleOwner's
        // first ON_START. If a cold-start ad is already cached, apply the newly
        // hydrated policy immediately instead of waiting for another lifecycle.
        if (startup && foreground && !coldStartHandled) {
            main.post(this::maybeShowOnColdStart);
        }
        // Policy says "no App Open here" — drop the pending cold-start attempt so a
        // late-loading ad can never slam over content after the admin disabled it.
        if (!startup) {
            coldStartHandled = true;
        }
    }

    public boolean isShowingAd() {
        return isShowingAd;
    }

    /** Drop the cached ad under memory pressure. */
    public void releasePreloadedAd() {
        if (!isShowingAd) {
            appOpenAd = null;
            loadTime = 0L;
        }
    }

    // ─── Loading ───

    public void loadAd() {
        if (adFree) return;
        if (!adsSdkReady) {
            Log.d(TAG, "APP_OPEN_PRELOAD_STARTED deferred — SDK not ready");
            return;
        }
        if (isLoadingAd || isAdAvailable()) return;

        isLoadingAd = true;
        final String unit = adUnitId();
        Log.d(TAG, "APP_OPEN_LOAD_STARTED unit=" + unit);

        AppOpenAd.load(application, unit, new AdRequest.Builder().build(),
            new AppOpenAd.AppOpenAdLoadCallback() {
                @Override
                public void onAdLoaded(@NonNull AppOpenAd ad) {
                    appOpenAd = ad;
                    isLoadingAd = false;
                    loadTime = System.currentTimeMillis();
                    retryAttempt = 0;
                    Log.d(TAG, "APP_OPEN_LOAD_SUCCESS unit=" + unit
                        + " responseInfo=" + ad.getResponseInfo());
                    Log.d(TAG, "APP_OPEN_PRELOAD_COMPLETED");
                    maybeShowOnColdStart();
                }

                @Override
                public void onAdFailedToLoad(@NonNull LoadAdError error) {
                    isLoadingAd = false;
                    Log.e(TAG, "APP_OPEN_LOAD_FAILED " + error.toString());
                    Log.e(TAG, "APP_OPEN_LOAD_ERROR_CODE " + error.getCode()
                        + " domain=" + error.getDomain());
                    Log.e(TAG, "APP_OPEN_LOAD_ERROR_MESSAGE " + error.getMessage()
                        + " responseInfo=" + error.getResponseInfo());
                    scheduleRetry();
                }
            });
    }

    private void scheduleRetry() {
        if (retryScheduled || adFree) return;
        long delay = RETRY_BACKOFF_MS[Math.min(retryAttempt, RETRY_BACKOFF_MS.length - 1)];
        retryAttempt++;
        retryScheduled = true;
        main.postDelayed(() -> {
            retryScheduled = false;
            loadAd();
        }, delay);
    }

    private boolean isAdExpired() {
        return (System.currentTimeMillis() - loadTime) > AD_EXPIRY_MS;
    }

    private boolean isAdAvailable() {
        if (appOpenAd == null) return false;
        if (isAdExpired()) {
            Log.d(TAG, "APP_OPEN_EXPIRED — dropping cached ad");
            appOpenAd = null;
            loadTime = 0L;
            return false;
        }
        return true;
    }

    // ─── Showing ───

    /**
     * Show the ad when everything is valid. Returns true if show() was invoked.
     * Safe to call from JS or from native lifecycle — all guards live here.
     */
    public boolean showAdIfAvailable() {
        Log.d(TAG, "APP_OPEN_SHOW_ATTEMPT");

        if (adFree) {
            Log.d(TAG, "APP_OPEN_NOT_AVAILABLE reason=ad-free");
            return false;
        }
        if (suppressed) {
            Log.d(TAG, "APP_OPEN_NOT_AVAILABLE reason=other-fullscreen-ad");
            return false;
        }
        if (isShowingAd) {
            Log.d(TAG, "APP_OPEN_ALREADY_SHOWING");
            return false;
        }
        if (System.currentTimeMillis() - lastShownAt < MIN_SHOW_INTERVAL_MS) {
            Log.d(TAG, "APP_OPEN_NOT_AVAILABLE reason=min-interval");
            return false;
        }
        if (!isAdAvailable()) {
            Log.d(TAG, "APP_OPEN_NOT_AVAILABLE reason=no-cached-ad");
            loadAd();
            return false;
        }

        final Activity activity = currentActivity;
        if (activity == null) {
            Log.d(TAG, "APP_OPEN_ACTIVITY_NULL");
            return false;
        }
        if (activity.isFinishing() || activity.isDestroyed()) {
            Log.d(TAG, "APP_OPEN_ACTIVITY_INVALID " + activity.getClass().getName());
            return false;
        }
        if (!activityResumed) {
            // Never start a fullscreen ad during an Activity/window transition.
            Log.d(TAG, "APP_OPEN_DEFERRED reason=activity-not-resumed");
            showPendingOnResume = true;
            return false;
        }

        final AppOpenAd ad = appOpenAd;
        isShowingAd = true;
        appOpenAd = null; // consume immediately: no double show

        ad.setFullScreenContentCallback(new FullScreenContentCallback() {
            @Override
            public void onAdShowedFullScreenContent() {
                isShowingAd = true;
                lastShownAt = System.currentTimeMillis();
                Log.d(TAG, "APP_OPEN_SHOW_SUCCESS activity=" + activity.getClass().getName());
            }

            @Override
            public void onAdImpression() {
                Log.d(TAG, "APP_OPEN_IMPRESSION");
            }

            @Override
            public void onAdClicked() {
                Log.d(TAG, "APP_OPEN_CLICKED");
            }

            @Override
            public void onAdDismissedFullScreenContent() {
                isShowingAd = false;
                loadTime = 0L;
                Log.d(TAG, "APP_OPEN_DISMISSED");
                loadAd();
            }

            @Override
            public void onAdFailedToShowFullScreenContent(@NonNull AdError adError) {
                isShowingAd = false;
                loadTime = 0L;
                Log.e(TAG, "APP_OPEN_SHOW_FAILED code=" + adError.getCode()
                    + " domain=" + adError.getDomain() + " message=" + adError.getMessage());
                loadAd();
            }
        });

        try {
            ad.show(activity);
            return true;
        } catch (Throwable t) {
            isShowingAd = false;
            Log.e(TAG, "APP_OPEN_SHOW_FAILED exception=" + t);
            loadAd();
            return false;
        }
    }

    /**
     * Cold start: only show a freshly loaded ad if we are still inside the
     * cold-start window and the user hasn't been interacting for long.
     */
    private void maybeShowOnColdStart() {
        if (coldStartHandled) return;
        if (!startupAutoShowEnabled) return;
        if (!foreground) return;
        if (System.currentTimeMillis() - processStartTime > COLD_START_WINDOW_MS) {
            coldStartHandled = true;
            Log.d(TAG, "APP_OPEN_NOT_AVAILABLE reason=cold-start-window-elapsed");
            return;
        }
        coldStartHandled = true;
        main.post(this::showAdIfAvailable);
    }

    // ─── Process lifecycle (foreground detection) ───

    @Override
    public void onStart(@NonNull LifecycleOwner owner) {
        foreground = true;

        if (isShowingAd) return; // returning from our own ad activity

        boolean isColdStart = backgroundedAt == 0L;
        if (isColdStart) {
            if (!startupAutoShowEnabled) {
                if (!isAdAvailable()) loadAd();
                return;
            }
            if (isAdAvailable()) {
                coldStartHandled = true;
                main.post(this::showAdIfAvailable);
            } else {
                loadAd(); // maybeShowOnColdStart() fires when it lands in time
            }
            return;
        }

        long away = System.currentTimeMillis() - backgroundedAt;
        if (!resumeAutoShowEnabled) {
            if (!isAdAvailable()) loadAd();
            return;
        }
        if (away < MIN_BACKGROUND_MS) {
            Log.d(TAG, "APP_OPEN_NOT_AVAILABLE reason=quick-switch away=" + away + "ms");
            loadAd();
            return;
        }

        if (isAdAvailable()) {
            main.post(this::showAdIfAvailable);
        } else {
            Log.d(TAG, "APP_OPEN_NOT_AVAILABLE reason=no-ad-on-resume");
            loadAd();
        }
    }

    @Override
    public void onStop(@NonNull LifecycleOwner owner) {
        foreground = false;
        if (!isShowingAd) {
            backgroundedAt = System.currentTimeMillis();
        }
        // Keep an ad warm for the next foreground.
        loadAd();
    }

    // ─── Activity lifecycle (current activity tracking) ───

    @Override
    public void onActivityCreated(@NonNull Activity activity, @Nullable Bundle savedInstanceState) {
        currentActivity = activity;
    }

    @Override
    public void onActivityStarted(@NonNull Activity activity) {
        if (!isShowingAd) currentActivity = activity;
    }

    @Override
    public void onActivityResumed(@NonNull Activity activity) {
        if (!isShowingAd) currentActivity = activity;
        activityResumed = true;
        if (showPendingOnResume && !isShowingAd) {
            showPendingOnResume = false;
            // Post so the resume transition (and window focus) completes first.
            main.post(this::showAdIfAvailable);
        }
    }

    @Override
    public void onActivityPaused(@NonNull Activity activity) {
        if (currentActivity == activity) activityResumed = false;
    }

    @Override
    public void onActivityStopped(@NonNull Activity activity) {}

    @Override
    public void onActivitySaveInstanceState(@NonNull Activity activity, @NonNull Bundle outState) {}

    @Override
    public void onActivityDestroyed(@NonNull Activity activity) {
        if (currentActivity == activity) {
            currentActivity = null;
            activityResumed = false;
            showPendingOnResume = false;
        }
    }
}
