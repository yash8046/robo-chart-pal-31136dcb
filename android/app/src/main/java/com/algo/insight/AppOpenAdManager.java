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

import java.lang.ref.WeakReference;

/**
 * Single, native-lifecycle-driven App Open Ad manager.
 *
 * DESIGN CONTRACT — the app must open even if AdMob is completely broken:
 *
 *  1. MAIN-THREAD CONFINEMENT. Every Google Mobile Ads call (load/show/callback
 *     wiring) and every mutation of this object's state happens on the main
 *     looper. Public entry points may be called from ANY thread (Capacitor
 *     bridge worker, onTrimMemory, lifecycle) and simply post inward.
 *     Previously {@code AppOpenAdPlugin.preloadAd()} called {@code loadAd()}
 *     straight from a Capacitor worker thread, i.e. {@code AppOpenAd.load()}
 *     off the main thread — unsupported by the SDK and a real crash source.
 *
 *  2. EXPLICIT STATE MACHINE ({@link State}) makes duplicate load/show
 *     impossible without relying on a scatter of booleans.
 *
 *  3. NO STRONG ACTIVITY REFERENCE. The current Activity is held weakly and
 *     re-validated (null / finishing / destroyed / resumed) immediately before
 *     {@code show()}. Callbacks can therefore never resurrect a dead Activity.
 *
 *  4. TIMEOUTS EVERYWHERE. A load that never calls back is abandoned after
 *     {@link #LOAD_TIMEOUT_MS}; the cold-start opportunity closes after
 *     {@link #COLD_START_WINDOW_MS}. Nothing ever blocks the UI or the splash.
 *
 *  5. FAILURE IS SILENT. Every SDK boundary is isolated; a throw degrades to
 *     "no ad" and the app continues.
 *
 * Only ONE instance may exist; it is owned by AlgoInsightApp.
 */
public class AppOpenAdManager implements Application.ActivityLifecycleCallbacks, DefaultLifecycleObserver {

    /** Unique Logcat tag requested for diagnostics. */
    public static final String TAG = "STARTUP_AD";

    /** Ad lifecycle state. Mutated on the main thread only. */
    public enum State { NOT_INITIALIZED, INITIALIZING, INITIALIZED, LOADING, READY, SHOWING, DISMISSED, FAILED }

    // ─── Central ad-unit configuration (single source of truth) ───
    /** Production App Open ad unit — the ONLY place this ID exists. */
    private static final String PROD_AD_UNIT_ID = "ca-app-pub-8367984144739081/6340113106";
    /** Google's official App Open test unit — DEBUG builds only. */
    private static final String TEST_AD_UNIT_ID = "ca-app-pub-3940256099942544/9257395921";
    /** Flip to false to force production units even in debug builds. */
    private static final boolean USE_TEST_ADS_IN_DEBUG = true;

    // ─── Timings ───
    /** Google: App Open Ads expire 4 hours after load. */
    private static final long AD_EXPIRY_MS = 4 * 60 * 60 * 1000L;
    /** Cold start: how long after process start a late-arriving ad may still show. */
    private static final long COLD_START_WINDOW_MS = 10_000L;
    /** Abandon a load that never calls back. */
    private static final long LOAD_TIMEOUT_MS = 10_000L;
    /** Minimum time in background before a resume ad is allowed. */
    private static final long MIN_BACKGROUND_MS = 30_000L;
    /** Minimum gap between two App Open shows. */
    private static final long MIN_SHOW_INTERVAL_MS = 60_000L;
    /** Retry backoff after a failed load (no tight loops). */
    private static final long[] RETRY_BACKOFF_MS = { 15_000L, 60_000L, 300_000L };

    private static final String PREFS_NAME = "admob_prefs";
    private static final String KEY_AD_FREE = "ad_free";
    /** Persisted "signed in + sign-up finished". Default false: never an ad before login. */
    private static final String KEY_SIGNED_IN = "ads_signed_in";
    /** Persisted "App Open is switched on", so an ad can load while the WebView is still starting. */
    private static final String KEY_POLICY_ON = "app_open_on";

    private final Application application;
    private final Handler main = new Handler(Looper.getMainLooper());

    private State state = State.NOT_INITIALIZED;
    private AppOpenAd appOpenAd = null;
    private long loadTime = 0L;
    /** Invalidated on Activity destruction / load timeout so stale callbacks no-op. */
    private int loadGeneration = 0;

    /** Never a strong reference: this object outlives every Activity. */
    private WeakReference<Activity> currentActivity = new WeakReference<>(null);
    /**
     * True only between onActivityResumed and onActivityPaused. Showing a
     * fullscreen ad while the Activity is merely STARTED (ProcessLifecycleOwner
     * ON_START fires before onResume) leaves the window manager mid-transition
     * with no focused window — the "Input dispatching timed out (No focused
     * window)" ANR.
     */
    private boolean activityResumed = false;
    /** Set when a show was requested before the Activity finished resuming. */
    private boolean showPendingOnResume = false;

    private boolean adsSdkReady = false;
    private boolean adFree = false;
    private boolean signedIn = false;
    /** Set by JS while another fullscreen ad (interstitial/rewarded) is on screen. */
    private boolean suppressed = false;
    /**
     * When false, the native lifecycle never shows an ad on its own — JS drives
     * it through showAdIfAvailable() so the Admin Panel configuration is honoured.
     */
    private boolean startupAutoShowEnabled = false;
    private boolean resumeAutoShowEnabled = false;
    /** Last known policy. It only allows LOADING early; showing always waits for setAutoShow(). */
    private boolean policyOnLastTime = false;

    private final long processStartTime = System.currentTimeMillis();
    private boolean coldStartHandled = false;
    private boolean foreground = false;
    private long backgroundedAt = 0L;
    private long lastShownAt = 0L;
    private int retryAttempt = 0;
    private long nextLoadAllowedAt = 0L;

    public AppOpenAdManager(Application application) {
        this.application = application;

        boolean cachedAdFree = false;
        try {
            SharedPreferences prefs = application.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            cachedAdFree = prefs.getBoolean(KEY_AD_FREE, false);
            this.signedIn = prefs.getBoolean(KEY_SIGNED_IN, false);
            this.policyOnLastTime = prefs.getBoolean(KEY_POLICY_ON, false);
        } catch (Throwable t) {
            // Direct-boot / storage-not-ready. Default to "ads allowed"; the JS
            // entitlement sync corrects this within seconds.
            Log.w(TAG, "prefs unavailable: " + t);
        }
        this.adFree = cachedAdFree;

        // Activity tracking must never be the reason the process dies.
        try {
            application.registerActivityLifecycleCallbacks(this);
        } catch (Throwable t) {
            Log.w(TAG, "activity lifecycle registration failed: " + t);
        }

        // ProcessLifecycleOwner.get() throws if androidx.startup's initializer
        // has not run. Isolated: without it we still work, driven purely by the
        // Activity callbacks above.
        try {
            ProcessLifecycleOwner.get().getLifecycle().addObserver(this);
        } catch (Throwable t) {
            Log.w(TAG, "ProcessLifecycleOwner unavailable, using activity callbacks only: " + t);
        }

        Log.d(TAG, "manager created (adFree=" + adFree + ")");
    }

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

    private boolean onMain() {
        return Looper.myLooper() == Looper.getMainLooper();
    }

    /** Run on the main looper — inline when already there, otherwise posted. */
    private void runOnMain(Runnable r) {
        if (onMain()) {
            try { r.run(); } catch (Throwable t) { Log.e(TAG, "task failed safely: " + t); }
        } else {
            main.post(() -> {
                try { r.run(); } catch (Throwable t) { Log.e(TAG, "task failed safely: " + t); }
            });
        }
    }

    // ─── External control (thread-safe entry points) ───

    /** Called once MobileAds.initialize() has completed (or timed out). */
    public void onAdsSdkReady() {
        runOnMain(() -> {
            if (adsSdkReady) return;
            adsSdkReady = true;
            if (state == State.NOT_INITIALIZED || state == State.INITIALIZING) state = State.INITIALIZED;
            Log.d(TAG, "initialization completed");
            loadAd();
        });
    }

    /** Persist + apply the signed-in gate (JS: signed in AND onboarding finished). */
    public void setSignedIn(boolean value) {
        runOnMain(() -> {
            this.signedIn = value;
            try {
                application.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                    .edit().putBoolean(KEY_SIGNED_IN, value).apply();
            } catch (Throwable ignored) {}
            if (!value) discardCachedAd("signed-out");
        });
    }

    /** Persist + apply ad-free flag (Pro users / admin kill switch). */
    public void setAdFree(boolean value) {
        runOnMain(() -> {
            this.adFree = value;
            try {
                application.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                    .edit().putBoolean(KEY_AD_FREE, value).apply();
            } catch (Throwable ignored) {}
            if (value) discardCachedAd("ad-free");
            // An ad-free start leaves the SDK off (AlgoInsightApp); it is needed from here on.
            else AdsInitializer.whenReady(application, this::onAdsSdkReady);
        });
    }

    /** Remembered from the last run, before the WebView can say. */
    public boolean isAdFree() {
        return adFree;
    }

    /** JS marks another fullscreen ad as active so App Open never overlaps it. */
    public void setSuppressed(boolean value) {
        runOnMain(() -> this.suppressed = value);
    }

    /** JS enables/disables native lifecycle auto-show (admin config driven). */
    public void setAutoShow(boolean startup, boolean resume) {
        runOnMain(() -> {
            this.startupAutoShowEnabled = startup;
            this.resumeAutoShowEnabled = resume;
            boolean on = startup || resume;
            if (on != policyOnLastTime) {
                policyOnLastTime = on;
                try {
                    application.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                        .edit().putBoolean(KEY_POLICY_ON, on).apply();
                } catch (Throwable ignored) {}
            }
            if (!startup && !resume) discardCachedAd("placement-disabled");
            if ((startup || resume) && foreground) loadAdOnMain();
            // Admin config arrives from the WebView after the first ON_START. If a
            // cold-start ad is already cached, apply the freshly hydrated policy now.
            if (startup && foreground && !coldStartHandled) maybeShowOnColdStart();
            // Policy says "no App Open here" — close the cold-start window so a
            // late-loading ad can never slam over content.
            if (!startup) coldStartHandled = true;
        });
    }

    public boolean isShowingAd() {
        return state == State.SHOWING;
    }

    public String stateName() {
        return state.name();
    }

    /** Drop the cached ad under memory pressure. Safe from any thread. */
    public void releasePreloadedAd() {
        runOnMain(() -> {
            if (state != State.SHOWING) discardCachedAd("memory-pressure");
        });
    }

    // ─── Loading ───

    /** Safe from any thread; the actual SDK call always runs on the main looper. */
    public void loadAd() {
        runOnMain(this::loadAdOnMain);
    }

    private void loadAdOnMain() {
        if (adFree || !signedIn || !foreground || suppressed) return;
        if (!startupAutoShowEnabled && !resumeAutoShowEnabled && !policyOnLastTime) return;
        if (System.currentTimeMillis() < nextLoadAllowedAt) return;
        if (!adsSdkReady) {
            Log.d(TAG, "load deferred: SDK not ready");
            return;
        }
        if (state == State.LOADING || state == State.SHOWING) return;
        if (isAdAvailable()) return;

        final int generation = ++loadGeneration;
        state = State.LOADING;
        final String unit = adUnitId();
        Log.d(TAG, "loading app-open ad");

        // Abandon a load that never calls back, otherwise LOADING sticks forever
        // and App Open is dead for the rest of the process lifetime.
        main.postDelayed(() -> {
            if (generation == loadGeneration && state == State.LOADING) {
                state = State.FAILED;
                Log.w(TAG, "load failed: timeout");
                scheduleRetry();
            }
        }, LOAD_TIMEOUT_MS);

        try {
            AppOpenAd.load(application, unit, new AdRequest.Builder().build(),
                new AppOpenAd.AppOpenAdLoadCallback() {
                    @Override
                    public void onAdLoaded(@NonNull AppOpenAd ad) {
                        runOnMain(() -> {
                            if (generation != loadGeneration) {
                                // Superseded (timeout / activity recreation): drop it.
                                Log.d(TAG, "stale load result ignored");
                                return;
                            }
                            appOpenAd = ad;
                            loadTime = System.currentTimeMillis();
                            state = State.READY;
                            retryAttempt = 0;
                            nextLoadAllowedAt = 0L;
                            Log.d(TAG, "app-open ad loaded");
                            maybeShowOnColdStart();
                        });
                    }

                    @Override
                    public void onAdFailedToLoad(@NonNull LoadAdError error) {
                        final String reason = error.getCode() + "/" + error.getMessage();
                        runOnMain(() -> {
                            if (generation != loadGeneration) return;
                            state = State.FAILED;
                            Log.w(TAG, "load failed: " + reason);
                            scheduleRetry();
                        });
                    }
                });
        } catch (Throwable t) {
            // Invalid unit ID, missing Play Services, SDK RuntimeException…
            state = State.FAILED;
            Log.w(TAG, "load failed: " + t);
            scheduleRetry();
        }
    }

    private void scheduleRetry() {
        long delay = RETRY_BACKOFF_MS[Math.min(retryAttempt, RETRY_BACKOFF_MS.length - 1)];
        retryAttempt++;
        // Backoff is checked at the next eligible lifecycle request; no idle
        // retry loop keeps requesting ads while nobody can see them.
        nextLoadAllowedAt = System.currentTimeMillis() + delay;
    }

    private void discardCachedAd(String reason) {
        if (appOpenAd != null) Log.d(TAG, "cached ad discarded: " + reason);
        appOpenAd = null;
        loadTime = 0L;
        loadGeneration++; // invalidate any in-flight request
        if (state == State.READY || state == State.LOADING) state = State.INITIALIZED;
    }

    private boolean isAdExpired() {
        return (System.currentTimeMillis() - loadTime) > AD_EXPIRY_MS;
    }

    private boolean isAdAvailable() {
        if (appOpenAd == null) return false;
        if (isAdExpired()) {
            discardCachedAd("expired");
            return false;
        }
        return true;
    }

    // ─── Showing ───

    /**
     * Show the ad when everything is valid. Safe to call from JS or from the
     * native lifecycle, on any thread — all guards live here. Returns true only
     * when show() was actually invoked on the main thread synchronously.
     */
    public boolean showAdIfAvailable() {
        if (!onMain()) {
            main.post(this::showAdIfAvailable);
            return false;
        }
        try {
            return showOnMain();
        } catch (Throwable t) {
            state = State.FAILED;
            Log.e(TAG, "show failed safely: " + t);
            return false;
        }
    }

    private boolean showOnMain() {
        if (adFree)                { Log.d(TAG, "show skipped: ad-free"); return false; }
        if (!signedIn)             { Log.d(TAG, "show skipped: not signed in / sign-up incomplete"); return false; }
        if (suppressed)            { Log.d(TAG, "show skipped: other fullscreen ad"); return false; }
        if (state == State.SHOWING){ Log.d(TAG, "show skipped: already showing"); return false; }
        if (!foreground)           { Log.d(TAG, "show skipped: app not in foreground"); return false; }
        if (System.currentTimeMillis() - lastShownAt < MIN_SHOW_INTERVAL_MS) {
            Log.d(TAG, "show skipped: min interval");
            return false;
        }
        if (!isAdAvailable()) {
            Log.d(TAG, "show skipped: no valid cached ad");
            loadAdOnMain();
            return false;
        }

        final Activity activity = currentActivity.get();
        if (activity == null) {
            Log.d(TAG, "show skipped: activity null");
            return false;
        }
        if (activity.isFinishing() || activity.isDestroyed()) {
            Log.d(TAG, "show skipped: activity finishing/destroyed");
            return false;
        }
        if (!activityResumed) {
            // Never start a fullscreen ad during an Activity/window transition.
            Log.d(TAG, "show skipped: activity not resumed");
            showPendingOnResume = true;
            return false;
        }

        final AppOpenAd ad = appOpenAd;
        appOpenAd = null;           // consume immediately: no double show
        state = State.SHOWING;
        final WeakReference<Activity> shownIn = new WeakReference<>(activity);

        try {
            ad.setFullScreenContentCallback(new FullScreenContentCallback() {
                @Override
                public void onAdShowedFullScreenContent() {
                    runOnMain(() -> {
                        lastShownAt = System.currentTimeMillis();
                        Log.d(TAG, "show succeeded");
                    });
                }

                @Override
                public void onAdDismissedFullScreenContent() {
                    runOnMain(() -> {
                        state = State.DISMISSED;
                        loadTime = 0L;
                        Log.d(TAG, "ad dismissed");
                        // The Activity we showed in may be gone by now; loading is
                        // Application-scoped so this stays valid regardless.
                        shownIn.clear();
                    });
                }

                @Override
                public void onAdFailedToShowFullScreenContent(@NonNull AdError adError) {
                    final String reason = adError.getCode() + "/" + adError.getMessage();
                    runOnMain(() -> {
                        state = State.FAILED;
                        loadTime = 0L;
                        Log.w(TAG, "show failed safely: " + reason);
                        scheduleRetry();
                    });
                }
            });

            ad.show(activity);
            return true;
        } catch (Throwable t) {
            state = State.FAILED;
            Log.e(TAG, "show failed safely: " + t);
            scheduleRetry();
            return false;
        }
    }

    /**
     * Cold start: only show a freshly loaded ad while we are still inside the
     * cold-start window — never slam one over content the user is already using.
     */
    private void maybeShowOnColdStart() {
        if (coldStartHandled) return;
        if (!startupAutoShowEnabled) return;
        if (!foreground) return;
        if (System.currentTimeMillis() - processStartTime > COLD_START_WINDOW_MS) {
            coldStartHandled = true;
            Log.d(TAG, "show skipped: cold-start window elapsed");
            return;
        }
        // setAutoShow() asks before the ad has arrived. Using the chance up here meant that
        // the ad was never shown at a start: onAdLoaded asks again while the window is open.
        if (!isAdAvailable()) return;
        coldStartHandled = true;
        main.post(this::showAdIfAvailable);
    }

    // ─── Process lifecycle (foreground detection) ───

    @Override
    public void onStart(@NonNull LifecycleOwner owner) {
        runOnMain(() -> {
            foreground = true;
            if (state == State.SHOWING) return; // returning from our own ad activity

            boolean isColdStart = backgroundedAt == 0L;
            if (isColdStart) {
                if (!startupAutoShowEnabled) return;
                if (isAdAvailable()) {
                    coldStartHandled = true;
                    main.post(this::showAdIfAvailable);
                } else {
                    loadAdOnMain(); // maybeShowOnColdStart() fires if it lands in time
                }
                return;
            }

            long away = System.currentTimeMillis() - backgroundedAt;
            if (!resumeAutoShowEnabled) return;
            if (away < MIN_BACKGROUND_MS) {
                Log.d(TAG, "show skipped: quick switch (" + away + "ms)");
                return;
            }
            if (isAdAvailable()) {
                main.post(this::showAdIfAvailable);
            } else {
                Log.d(TAG, "show skipped: no ad on resume");
                loadAdOnMain();
            }
        });
    }

    @Override
    public void onStop(@NonNull LifecycleOwner owner) {
        runOnMain(() -> {
            foreground = false;
            if (state != State.SHOWING) backgroundedAt = System.currentTimeMillis();
        });
    }

    // ─── Activity lifecycle (weak current-activity tracking) ───

    @Override
    public void onActivityCreated(@NonNull Activity activity, @Nullable Bundle savedInstanceState) {
        currentActivity = new WeakReference<>(activity);
    }

    @Override
    public void onActivityStarted(@NonNull Activity activity) {
        if (state != State.SHOWING) currentActivity = new WeakReference<>(activity);
        foreground = true;
    }

    @Override
    public void onActivityResumed(@NonNull Activity activity) {
        if (state != State.SHOWING) currentActivity = new WeakReference<>(activity);
        activityResumed = true;
        if (showPendingOnResume && state != State.SHOWING) {
            showPendingOnResume = false;
            // Post so the resume transition (and window focus) completes first.
            main.post(this::showAdIfAvailable);
        }
    }

    @Override
    public void onActivityPaused(@NonNull Activity activity) {
        if (currentActivity.get() == activity) activityResumed = false;
    }

    @Override
    public void onActivityStopped(@NonNull Activity activity) {}

    @Override
    public void onActivitySaveInstanceState(@NonNull Activity activity, @NonNull Bundle outState) {}

    @Override
    public void onActivityDestroyed(@NonNull Activity activity) {
        if (currentActivity.get() == activity) {
            currentActivity = new WeakReference<>(null);
            activityResumed = false;
            showPendingOnResume = false;
            // An ad loading against a destroyed Activity must never be shown into
            // the next one as if it were that Activity's cold start.
            if (state == State.LOADING) loadGeneration++;
        }
    }
}
