package com.algo.insight;

import android.os.SystemClock;
import android.util.Log;

/** Lightweight cold-start timing trace for real-device logcat analysis. */
public final class StartupTrace {
    private static final String TAG = "AIStartup";
    private static final long PROCESS_START_MS = SystemClock.uptimeMillis();

    private StartupTrace() {}

    public static void mark(String event) {
        Log.i(TAG, event + " +" + (SystemClock.uptimeMillis() - PROCESS_START_MS) + "ms");
    }
}