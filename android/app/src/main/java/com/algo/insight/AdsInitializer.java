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
 * result was a main-thread stall / ANR.
 *
 * Contract:
 *  - initialize() may be called from anywhere, any number of times (idempotent).
 *  - The actual SDK call happens exactly once, on a dedicated background thread.
 *  - Completion is guaranteed: if the SDK never calls back (no network, broken
 *    Play Services, airplane mode) a watchdog releases every waiter after
 *    {@link #INIT_TIMEOUT_MS} so nothing downstream waits forever.
 *  - Callbacks are delivered on the main thread and are individually isolated.
 *  - Nothing ever blocks the caller. No latch, no join, no future.get().
 */
public final class AdsInitializer {

    private static final String TAG = "STARTUP_AD";

    /** Hard ceiling on how long anything may consider initialization "pending". */
    private static final long INIT_TIMEOUT_MS = 10_000L;

    private static final Object LOCK = new Object();
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static final List<Runnable> WAITERS = new ArrayList<>();

    private static boolean started = false;
    private static boolean completed = false;      // guarded by LOCK
    private static volatile boolean ready = false;
    private static volatile boolean timedOut = false;
    private static long initStartedAt = 0L;
    private static long initDurationMs = -1L;

    private AdsInitializer() {}

    public static boolean isReady() {
        return ready;
    }

    public static boolean didTimeOut() {
        return timedOut;
    }

    /** Milliseconds the SDK took to initialize, or -1 while still pending. */
    public static long initDurationMs() {
        return initDurationMs;
    }

    /**
     * Ensure the SDK is initializing, and run {@code onReady} on the MAIN thread
     * once it is (or once the watchdog fires). Never blocks.
     */
    public static void whenReady(@NonNull Context context, @NonNull Runnable onReady) {
        if (ready) {
            MAIN.post(() -> safeRun(onReady));
            return;
        }
        boolean startNow;
        synchronized (LOCK) {
            if (completed) {
                MAIN.post(() -> safeRun(onReady));
                return;
            }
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

        // Watchdog: guarantees waiters are released even if the SDK callback
        // never arrives. Runs on the main looper, costs nothing.
        MAIN.postDelayed(() -> {
            if (!ready) {
                timedOut = true;
                Log.w(TAG, "initialization timed out — continuing without ads");
                complete(null);
            }
        }, INIT_TIMEOUT_MS);

        // Dedicated short-lived thread: MobileAds.initialize() must never run on
        // the UI thread, and must never be entered twice concurrently.
        final HandlerThread thread = new HandlerThread("admob-init");
        try {
            thread.start();
        } catch (Throwable t) {
            Log.e(TAG, "initialization failed safely: " + t);
            complete(null);
            return;
        }
        new Handler(thread.getLooper()).post(() -> {
            try {
                MobileAds.initialize(appContext, status -> {
                    // One line per network (Google, Meta, Unity), to see on a device that it really started.
                    status.getAdapterStatusMap().forEach((name, s) -> Log.d(TAG,
                        "adapter " + name + ": " + s.getInitializationState() + " " + s.getDescription()));
                    complete(thread);
                });
            } catch (Throwable t) {
                // Missing Play Services, malformed APPLICATION_ID metadata,
                // NoClassDefFoundError under R8 — none may kill this thread.
                Log.e(TAG, "initialization failed safely: " + t);
                complete(thread);
            }
        });
    }

    /** Idempotent completion: safe if the watchdog and the SDK both fire. */
    private static void complete(final HandlerThread thread) {
        final List<Runnable> queued;
        synchronized (LOCK) {
            if (completed) {
                quit(thread);
                return;
            }
            completed = true;
            queued = new ArrayList<>(WAITERS);
            WAITERS.clear();
        }
        initDurationMs = System.currentTimeMillis() - initStartedAt;
        ready = true;
        Log.d(TAG, "initialization completed in " + initDurationMs + "ms"
            + (timedOut ? " (timeout)" : ""));

        MAIN.post(() -> {
            for (Runnable r : queued) safeRun(r);
        });
        quit(thread);
    }

    private static void quit(HandlerThread thread) {
        // Release the one-shot init thread; leaving it alive leaks a looper.
        if (thread == null) return;
        try { thread.quitSafely(); } catch (Throwable ignored) {}
    }

    private static void safeRun(Runnable r) {
        try { r.run(); } catch (Throwable t) { Log.e(TAG, "ads init waiter failed safely: " + t); }
    }
}
