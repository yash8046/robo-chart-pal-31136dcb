package com.algo.insight;

import android.app.Activity;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;

import androidx.annotation.NonNull;

import com.google.android.gms.ads.AdListener;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.AdSize;
import com.google.android.gms.ads.AdView;
import com.google.android.gms.ads.LoadAdError;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Anchored ADAPTIVE banner loader.
 *
 * Google's official adaptive API is used (getCurrentOrientationAnchoredAdaptive
 * BannerAdSize) — the banner is never a fixed size stretched by hand. The
 * resulting height in dp is reported back to JS so the WebView placeholder can
 * reserve exactly the right space before the ad paints.
 *
 * One AdView per issued token; JS destroys it when the slot unmounts. Banners are paused
 * while the app is in the background or their slot is hidden, so they neither run nor
 * refresh where nobody can see them. A banner whose slot went away before anyone saw it
 * waits, paused, for the next slot of the same width, instead of being thrown away and
 * requested again. All state is touched on the main thread only.
 */
public class BannerAdManager {
    private static final String TAG = "BannerAdMgr";

    private final Context appContext;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Map<String, Banner> issued = new HashMap<>();
    /** Loaded, never seen, without a slot. Short-lived: each one holds a WebView. */
    private final List<Banner> unseen = new ArrayList<>();
    private static final int MAX_UNSEEN = 2;
    private static final long UNSEEN_TTL_MS = 5 * 60_000L;
    private final AtomicInteger tokenSeq = new AtomicInteger(1);
    private final java.util.Set<String> hidden = new java.util.HashSet<>();
    private boolean appPaused = false;
    private boolean allHidden = false;

    private static final class Banner {
        final AdView view;
        final String unit;
        final int widthDp;
        final int heightDp;
        long loadedAt;
        boolean seen;
        Banner(AdView view, String unit, int widthDp, int heightDp) {
            this.view = view; this.unit = unit; this.widthDp = widthDp; this.heightDp = heightDp;
        }
        boolean expired() { return SystemClock.elapsedRealtime() - loadedAt >= UNSEEN_TTL_MS; }
        void free() { try { view.destroy(); } catch (Throwable ignored) {} }
    }

    public interface LoadCallback {
        void onLoaded(String token, int heightDp);
        void onFailed(String reason);
    }

    public BannerAdManager(@NonNull Context context) {
        this.appContext = context.getApplicationContext();
    }

    public int activeAdCount() { return issued.size() + unseen.size(); }

    public void load(@NonNull Activity activity, String adUnitId, int widthDp, @NonNull LoadCallback cb) {
        // whenReady is thread-safe and dispatches its callback on the main
        // thread itself; do not add a second main-looper hop before loading.
        AdsInitializer.whenReady(appContext, () -> {
            try {
                Banner waiting = takeUnseen(adUnitId, widthDp);
                if (waiting != null) {
                    cb.onLoaded(issue(waiting), waiting.heightDp);
                    return;
                }
                AdSize size = AdSize.getCurrentOrientationAnchoredAdaptiveBannerAdSize(activity, Math.max(1, widthDp));
                AdView adView = new AdView(activity);
                adView.setAdUnitId(adUnitId);
                adView.setAdSize(size);
                adView.setBackgroundColor(android.graphics.Color.TRANSPARENT);
                final boolean[] settled = { false };
                final Banner banner = new Banner(adView, adUnitId, widthDp, size.getHeight());
                adView.setAdListener(new AdListener() {
                    @Override
                    public void onAdLoaded() {
                        if (settled[0]) return;
                        settled[0] = true;
                        banner.loadedAt = SystemClock.elapsedRealtime();
                        cb.onLoaded(issue(banner), banner.heightDp);
                    }

                    @Override
                    public void onAdImpression() { banner.seen = true; }

                    @Override
                    public void onAdFailedToLoad(@NonNull LoadAdError error) {
                        if (settled[0]) return;
                        settled[0] = true;
                        Log.w(TAG, "banner load failed code=" + error.getCode() + " " + error.getMessage());
                        try { adView.destroy(); } catch (Throwable ignored) {}
                        cb.onFailed(error.getMessage());
                    }
                });
                adView.loadAd(new AdRequest.Builder().build());
            } catch (Throwable t) {
                Log.e(TAG, "banner load exception", t);
                cb.onFailed(t.getMessage() != null ? t.getMessage() : "banner load exception");
            }
        });
    }

    private String issue(Banner banner) {
        String token = "ba_" + tokenSeq.incrementAndGet();
        issued.put(token, banner);
        applyPause(token);
        return token;
    }

    private Banner takeUnseen(String unit, int widthDp) {
        dropExpired();
        for (Iterator<Banner> it = unseen.iterator(); it.hasNext(); ) {
            Banner b = it.next();
            if (b.widthDp == widthDp && b.unit.equals(unit)) { it.remove(); return b; }
        }
        return null;
    }

    private void dropExpired() {
        for (Iterator<Banner> it = unseen.iterator(); it.hasNext(); ) {
            Banner b = it.next();
            if (b.expired()) { it.remove(); b.free(); }
        }
    }

    public void setAppPaused(boolean paused) {
        appPaused = paused;
        for (String token : issued.keySet()) applyPause(token);
    }

    /** `token` null = every banner. */
    public void setHidden(String token, boolean isHidden) {
        if (token == null) {
            allHidden = isHidden;
            for (String t : issued.keySet()) applyPause(t);
            return;
        }
        if (!issued.containsKey(token)) return;
        if (isHidden) hidden.add(token); else hidden.remove(token);
        applyPause(token);
    }

    private void applyPause(String token) {
        Banner b = issued.get(token);
        if (b == null) return;
        try {
            if (appPaused || allHidden || hidden.contains(token)) b.view.pause(); else b.view.resume();
        } catch (Throwable ignored) {}
    }

    /** The AdView for an issued token, or null when unknown/destroyed. */
    public AdView view(String token) {
        Banner b = issued.get(token);
        return b == null ? null : b.view;
    }

    public void destroy(String token) {
        hidden.remove(token);
        Banner b = issued.remove(token);
        if (b == null) return;
        try {
            if (b.view.getParent() != null) ((android.view.ViewGroup) b.view.getParent()).removeView(b.view);
        } catch (Throwable ignored) {}
        if (b.seen || b.expired() || unseen.size() >= MAX_UNSEEN) { b.free(); return; }
        try { b.view.pause(); } catch (Throwable ignored) {}
        unseen.add(b);
        main.postDelayed(this::dropExpired, UNSEEN_TTL_MS);
    }

    public void destroyAll() {
        for (Banner b : issued.values()) b.free();
        for (Banner b : unseen) b.free();
        issued.clear();
        unseen.clear();
        hidden.clear();
    }
}
