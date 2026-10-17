package com.algo.insight;

import android.app.Activity;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.TextView;

import androidx.annotation.NonNull;

import com.google.android.gms.ads.AdListener;
import com.google.android.gms.ads.AdLoader;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.LoadAdError;
import com.google.android.gms.ads.nativead.NativeAd;
import com.google.android.gms.ads.nativead.NativeAdOptions;
import com.google.android.gms.ads.nativead.NativeAdView;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Preload cache + AdLoader wrapper.
 *
 * One cached NativeAd per placement key. Consumers pull it via consume(placement)
 * — that pop-then-refill pattern gives instant display without visible loading
 * delay when the user reaches a new slot.
 *
 * Retry policy: 3 attempts with 1s / 2s / 4s exponential backoff. After the
 * final failure the container reports failure via the callback so JS collapses
 * the empty space.
 */
public class NativeAdManager {
    private static final String TAG = "NativeAdMgr";
    private static final int MAX_RETRIES = 3;
    private static final long[] BACKOFF_MS = {1000L, 2000L, 4000L};

    private final Context appContext;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Map<String, NativeAd> cache = new HashMap<>();
    private final Map<String, Boolean> loading = new HashMap<>();
    /**
     * ALL waiters for a placement. A single-callback map silently dropped every
     * earlier waiter when two slots requested the same placement concurrently —
     * their JS promises then hung forever and the slot showed a skeleton.
     */
    private final Map<String, List<LoadCallback>> pending = new HashMap<>();
    private final AtomicInteger tokenSeq = new AtomicInteger(1);
    private final Map<String, NativeAd> issued = new HashMap<>();
    /** Diagnostics: how many NativeAd objects this process currently holds. */
    public int activeAdCount() { return issued.size() + cache.size(); }

    public interface LoadCallback {
        void onLoaded(String token);
        void onFailed(String reason);
    }

    public NativeAdManager(@NonNull Context context) {
        this.appContext = context.getApplicationContext();
    }

    /**
     * Hard ceiling on simultaneously live NativeAd objects. Google explicitly
     * warns that cached native ads have a large memory footprint; unbounded
     * caching across rapid stock-page navigation was the leak path.
     */
    private static final int MAX_LIVE_ADS = 3;

    /** Preload without consuming; used to warm cache. */
    public void preload(String adUnitId, String placement) {
        if (cache.containsKey(placement)) return;
        if (activeAdCount() >= MAX_LIVE_ADS) return;
        if (Boolean.TRUE.equals(loading.get(placement))) return;
        loadInternal(adUnitId, placement, 0, null);
    }

    /**
     * Consume the cached ad for a placement (or load one if absent), then
     * refill the cache in the background so the NEXT slot displays instantly.
     */
    public void loadOrConsume(String adUnitId, String placement, @NonNull LoadCallback cb) {
        NativeAd cached = cache.remove(placement);
        if (cached == null) {
            // Every placement uses the SAME ad unit, so a warm ad cached for a
            // different placement is a perfectly valid fill. Reusing it removes
            // the 3–5s blank skeleton the first time a new screen is opened.
            java.util.Iterator<Map.Entry<String, NativeAd>> it = cache.entrySet().iterator();
            if (it.hasNext()) {
                cached = it.next().getValue();
                it.remove();
            }
        }
        if (cached != null) {
            String token = "na_" + tokenSeq.incrementAndGet();
            issued.put(token, cached);
            cb.onLoaded(token);
            // Refill cache in background — one-deep pipeline, memory capped.
            if (activeAdCount() < MAX_LIVE_ADS) loadInternal(adUnitId, placement, 0, null);
            return;
        }

        if (Boolean.TRUE.equals(loading.get(placement))) {
            // Coalesce concurrent requests for the same placement.
            addPending(placement, cb);
            return;
        }
        loadInternal(adUnitId, placement, 0, cb);
    }

    private void addPending(String placement, @NonNull LoadCallback cb) {
        List<LoadCallback> list = pending.get(placement);
        if (list == null) {
            list = new ArrayList<>();
            pending.put(placement, list);
        }
        list.add(cb);
    }

    private void loadInternal(String adUnitId, String placement, int attempt, LoadCallback cb) {
        loading.put(placement, true);
        if (cb != null) addPending(placement, cb);

        main.post(() -> runAfterMobileAdsInit(() -> {
            try {
                Log.d(TAG, "load start placement=" + placement + " attempt=" + attempt + " unit=" + adUnitId);
                AdLoader loader = new AdLoader.Builder(appContext, adUnitId)
                    .forNativeAd(nativeAd -> {
                        Log.d(TAG, "loaded placement=" + placement + " unit=" + adUnitId);
                        loading.put(placement, false);
                        List<LoadCallback> waiters = pending.remove(placement);
                        if (waiters != null && !waiters.isEmpty()) {
                            String token = "na_" + tokenSeq.incrementAndGet();
                            issued.put(token, nativeAd);
                            // First waiter gets the ad; the rest are released so
                            // their promises resolve instead of hanging.
                            for (int i = 0; i < waiters.size(); i++) {
                                LoadCallback w = waiters.get(i);
                                try {
                                    if (i == 0) w.onLoaded(token);
                                    else w.onFailed("superseded");
                                } catch (Throwable ignored) {}
                            }
                        } else if (issued.size() + cache.size() >= MAX_LIVE_ADS) {
                            // Nobody is waiting and we are at the memory ceiling:
                            // destroy immediately rather than hoard native memory.
                            try { nativeAd.destroy(); } catch (Throwable ignored) {}
                        } else {
                            // No waiter — cache it for the next request.
                            NativeAd old = cache.put(placement, nativeAd);
                            if (old != null) try { old.destroy(); } catch (Throwable ignored) {}
                        }
                    })
                    .withAdListener(new AdListener() {
                        @Override
                        public void onAdFailedToLoad(@NonNull LoadAdError error) {
                            Log.w(TAG, "load failed placement=" + placement + " attempt=" + attempt + " code=" + error.getCode() + " error=" + error);
                            int next = attempt + 1;
                            if (next < MAX_RETRIES) {
                                main.postDelayed(() -> loadInternal(adUnitId, placement, next, null),
                                    BACKOFF_MS[Math.min(next - 1, BACKOFF_MS.length - 1)]);
                            } else {
                                failPlacement(placement, error.getMessage());
                            }
                        }
                        @Override public void onAdClicked() { Log.d(TAG, "click " + placement); }
                        @Override public void onAdImpression() { Log.d(TAG, "impression " + placement); }
                    })
                    .withNativeAdOptions(new NativeAdOptions.Builder().build())
                    .build();
                loader.loadAd(new AdRequest.Builder().build());
            } catch (Throwable t) {
                Log.e(TAG, "load exception placement=" + placement, t);
                failPlacement(placement, t.getMessage() != null ? t.getMessage() : "native ad load exception");
            }
        }));
    }

    /**
     * Native ads must never trigger their own MobileAds.initialize(): that was a
     * SECOND concurrent SDK initialization racing the one in Algo InsightApp and
     * blocking on the SDK's internal lock. Everything now funnels through the
     * single AdsInitializer path.
     */
    private void runAfterMobileAdsInit(@NonNull Runnable action) {
        AdsInitializer.whenReady(appContext, action);
    }

    private void failPlacement(String placement, String reason) {
        loading.put(placement, false);
        List<LoadCallback> waiters = pending.remove(placement);
        if (waiters != null) {
            for (LoadCallback w : waiters) {
                try { w.onFailed(reason != null ? reason : "native ad load failed"); } catch (Throwable ignored) {}
            }
        }
    }

    /**
     * Inflate the layout, bind the issued ad, and return the ready view.
     * Must be called on the UI thread.
     */
    public NativeAdView bindIssued(String token, Activity activity) {
        NativeAd ad = issued.get(token);
        if (ad == null) return null;
        NativeAdView adView = (NativeAdView) LayoutInflater.from(activity).inflate(R.layout.native_ad_view, null);

        TextView headline = adView.findViewById(R.id.ad_headline);
        TextView body = adView.findViewById(R.id.ad_body);
        TextView adv = adView.findViewById(R.id.ad_advertiser);
        Button cta = adView.findViewById(R.id.ad_call_to_action);
        ImageView icon = adView.findViewById(R.id.ad_app_icon);
        com.google.android.gms.ads.nativead.MediaView media = adView.findViewById(R.id.ad_media);

        headline.setText(ad.getHeadline());
        adView.setHeadlineView(headline);

        if (ad.getBody() != null) { body.setText(ad.getBody()); body.setVisibility(View.VISIBLE); }
        else body.setVisibility(View.GONE);
        adView.setBodyView(body);

        if (ad.getCallToAction() != null) { cta.setText(ad.getCallToAction()); cta.setVisibility(View.VISIBLE); }
        else cta.setVisibility(View.GONE);
        adView.setCallToActionView(cta);

        if (ad.getIcon() != null && ad.getIcon().getDrawable() != null) {
            icon.setImageDrawable(ad.getIcon().getDrawable());
            icon.setVisibility(View.VISIBLE);
        } else icon.setVisibility(View.GONE);
        adView.setIconView(icon);

        if (ad.getAdvertiser() != null) { adv.setText(ad.getAdvertiser()); adv.setVisibility(View.VISIBLE); }
        else adv.setVisibility(View.GONE);
        adView.setAdvertiserView(adv);

        adView.setMediaView(media);

        adView.setNativeAd(ad);
        return adView;
    }

    public void destroyIssued(String token) {
        NativeAd ad = issued.remove(token);
        if (ad != null) try { ad.destroy(); } catch (Throwable ignored) {}
    }

    public void destroyAll() {
        for (NativeAd ad : issued.values()) try { ad.destroy(); } catch (Throwable ignored) {}
        for (NativeAd ad : cache.values()) try { ad.destroy(); } catch (Throwable ignored) {}
        issued.clear();
        cache.clear();
    }
}
