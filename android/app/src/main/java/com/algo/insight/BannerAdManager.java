package com.algo.insight;

import android.app.Activity;
import android.content.Context;
import android.util.Log;

import androidx.annotation.NonNull;

import com.google.android.gms.ads.AdListener;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.AdSize;
import com.google.android.gms.ads.AdView;
import com.google.android.gms.ads.LoadAdError;

import java.util.HashMap;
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
 * refresh where nobody can see them. All state is touched on the main thread only.
 */
public class BannerAdManager {
    private static final String TAG = "BannerAdMgr";

    private final Context appContext;
    private final Map<String, AdView> issued = new HashMap<>();
    private final AtomicInteger tokenSeq = new AtomicInteger(1);
    private final java.util.Set<String> hidden = new java.util.HashSet<>();
    private boolean appPaused = false;
    private boolean allHidden = false;

    public interface LoadCallback {
        void onLoaded(String token, int heightDp);
        void onFailed(String reason);
    }

    public BannerAdManager(@NonNull Context context) {
        this.appContext = context.getApplicationContext();
    }

    public int activeAdCount() { return issued.size(); }

    public void load(@NonNull Activity activity, String adUnitId, int widthDp, @NonNull LoadCallback cb) {
        // whenReady is thread-safe and dispatches its callback on the main
        // thread itself; do not add a second main-looper hop before loading.
        AdsInitializer.whenReady(appContext, () -> {
            try {
                AdSize size = AdSize.getCurrentOrientationAnchoredAdaptiveBannerAdSize(activity, Math.max(1, widthDp));
                AdView adView = new AdView(activity);
                adView.setAdUnitId(adUnitId);
                adView.setAdSize(size);
                adView.setBackgroundColor(android.graphics.Color.TRANSPARENT);
                final boolean[] settled = { false };
                adView.setAdListener(new AdListener() {
                    @Override
                    public void onAdLoaded() {
                        if (settled[0]) return;
                        settled[0] = true;
                        String token = "ba_" + tokenSeq.incrementAndGet();
                        issued.put(token, adView);
                        applyPause(token);
                        cb.onLoaded(token, size.getHeight());
                    }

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
        AdView v = issued.get(token);
        if (v == null) return;
        try {
            if (appPaused || allHidden || hidden.contains(token)) v.pause(); else v.resume();
        } catch (Throwable ignored) {}
    }

    /** The AdView for an issued token, or null when unknown/destroyed. */
    public AdView view(String token) {
        return issued.get(token);
    }

    public void destroy(String token) {
        hidden.remove(token);
        AdView v = issued.remove(token);
        if (v == null) return;
        try {
            if (v.getParent() != null) ((android.view.ViewGroup) v.getParent()).removeView(v);
            v.destroy();
        } catch (Throwable ignored) {}
    }

    public void destroyAll() {
        for (String token : new java.util.ArrayList<>(issued.keySet())) destroy(token);
    }
}
