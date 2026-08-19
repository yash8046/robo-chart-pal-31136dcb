package com.algo.insight;

import android.content.Context;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Looper;
import android.util.Log;

import androidx.annotation.NonNull;

import com.google.android.gms.ads.MobileAds;

import java.util.ArrayList;
import java.util.List;

/**
 * THE single Google Mobile Ads SDK initialization path for the whole app.
 *
 * Before this class existed, {@link AlgoInsightApp} and {@link NativeAdManager}
 * each called {@code MobileAds.initialize()} independently. The SDK's
 * initialize() does heavy work (disk IO, config fetch, mediation adapter
 * discovery) behind an internal lock — two concurrent callers meant the second
 * one blocked on that lock, and when the second caller was the UI thread the
 * result was exactly the `__futex_wait_ex` / `ConditionVariable::WaitHoldingLocks`
 * main-thread stall reported by Play Console.
 *
 * Contract:
 *  - initialize() may be called from anywhere, any number of times.
 *  - The actual SDK call happens exactly once, on a dedicated background thread.
 *  - Callbacks are delivered on the main thread once the SDK is ready.
 *  - Nothing ever blocks the caller.
 */
public final class AdsInitializer {

    private static final String TAG = "AlgoInsightAdMob";

    private static final Object LOCK = new Object();
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static final List<Runnable> WAITERS = new ArrayList<>();

    private static boolean started = false;
    private static volatile boolean ready = false;
    private static long initStartedAt = 0L;
    private static long initDurationMs = -1L;

    private AdsInitializer() {}

    public static boolean isReady() {
        return ready;
    }

    /** Milliseconds the SDK took to initialize, or -1 while still pending. */
    public static long initDurationMs() {
        return initDurationMs;
    }

    /**
     * Ensure the SDK is initializing, and run {@code onReady} on the MAIN thread
     * once it is. Never blocks.
     */
    public static void whenReady(@NonNull Context context, @NonNull Runnable onReady) {
        if (ready) {
            MAIN.post(onReady);
            return;
        }
        boolean startNow;
        synchronized (LOCK) {
            WAITERS.add(onReady);
            startNow = !started;
            started = true;
        }
        if (startNow) startInternal(context.getApplicationContext());
    }

    /** Kick off initialization without registering a callback. */
    public static void initialize(@NonNull Context context) {
        if (ready) return;
        boolean startNow;
        synchronized (LOCK) {
            startNow = !started;
            started = true;
        }
        if (startNow) startInternal(context.getApplicationContext());
    }

    private static void startInternal(final Context appContext) {
        initStartedAt = System.currentTimeMillis();
        // Dedicated short-lived thread: MobileAds.initialize() must never run on
        // the UI thread, and must never be entered twice concurrently.
        final HandlerThread thread = new HandlerThread("admob-init");
        thread.start();
        new Handler(thread.getLooper()).post(() -> {
            try {
                Log.d(TAG, "ADMOB_INIT_STARTED");
                MobileAds.initialize(appContext, status -> onInitComplete(thread));
            } catch (Throwable t) {
                Log.e(TAG, "ADMOB_INIT_FAILED " + t);
                // Unblock waiters so the UI never sits behind a dead init.
                onInitComplete(thread);
            }
        });
    }

    private static void onInitComplete(final HandlerThread thread) {
        initDurationMs = System.currentTimeMillis() - initStartedAt;
        ready = true;
        Log.d(TAG, "ADMOB_INIT_COMPLETED durationMs=" + initDurationMs);
        final List<Runnable> queued;
        synchronized (LOCK) {
            queued = new ArrayList<>(WAITERS);
            WAITERS.clear();
        }
        MAIN.post(() -> {
            for (Runnable r : queued) {
                try { r.run(); } catch (Throwable t) { Log.e(TAG, "ads init waiter failed", t); }
            }
        });
        // Release the one-shot init thread; leaving it alive leaked a looper.
        try { thread.quitSafely(); } catch (Throwable ignored) {}
    }
}
