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

import java.util.HashMap;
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
    private final Map<String, LoadCallback> pending = new HashMap<>();
    private final AtomicInteger tokenSeq = new AtomicInteger(1);
    private final Map<String, NativeAd> issued = new HashMap<>();

    public interface LoadCallback {
        void onLoaded(String token);
        void onFailed(String reason);
    }

    public NativeAdManager(@NonNull Context context) {
        this.appContext = context.getApplicationContext();
    }

    /** Preload without consuming; used to warm cache. */
    public void preload(String adUnitId, String placement) {
        if (cache.containsKey(placement)) return;
        if (Boolean.TRUE.equals(loading.get(placement))) return;
        loadInternal(adUnitId, placement, 0, null);
    }

    /**
     * Consume the cached ad for a placement (or load one if absent), then
     * refill the cache in the background so the NEXT slot displays instantly.
     */
    public void loadOrConsume(String adUnitId, String placement, @NonNull LoadCallback cb) {
        NativeAd cached = cache.remove(placement);
        if (cached != null) {
            String token = "na_" + tokenSeq.incrementAndGet();
            issued.put(token, cached);
            cb.onLoaded(token);
            // Refill cache in background — one-deep pipeline.
            loadInternal(adUnitId, placement, 0, null);
            return;
        }
        if (Boolean.TRUE.equals(loading.get(placement))) {
            // Coalesce concurrent requests for the same placement.
            pending.put(placement, cb);
            return;
        }
        loadInternal(adUnitId, placement, 0, cb);
    }

    private void loadInternal(String adUnitId, String placement, int attempt, LoadCallback cb) {
        loading.put(placement, true);
        if (cb != null) pending.put(placement, cb);

        main.post(() -> {
            AdLoader loader = new AdLoader.Builder(appContext, adUnitId)
                .forNativeAd(nativeAd -> {
                    loading.put(placement, false);
                    LoadCallback pcb = pending.remove(placement);
                    if (pcb != null) {
                        String token = "na_" + tokenSeq.incrementAndGet();
                        issued.put(token, nativeAd);
                        try { pcb.onLoaded(token); } catch (Throwable ignored) {}
                    } else {
                        // No waiter — cache it for the next request.
                        NativeAd old = cache.put(placement, nativeAd);
                        if (old != null) try { old.destroy(); } catch (Throwable ignored) {}
                    }
                })
                .withAdListener(new AdListener() {
                    @Override
                    public void onAdFailedToLoad(@NonNull LoadAdError error) {
                        Log.w(TAG, "load failed placement=" + placement + " attempt=" + attempt + " code=" + error.getCode() + " msg=" + error.getMessage());
                        int next = attempt + 1;
                        if (next < MAX_RETRIES) {
                            main.postDelayed(() -> loadInternal(adUnitId, placement, next, null),
                                BACKOFF_MS[Math.min(next - 1, BACKOFF_MS.length - 1)]);
                        } else {
                            loading.put(placement, false);
                            LoadCallback pcb = pending.remove(placement);
                            if (pcb != null) {
                                try { pcb.onFailed(error.getMessage()); } catch (Throwable ignored) {}
                            }
                        }
                    }
                    @Override public void onAdClicked() { Log.d(TAG, "click " + placement); }
                    @Override public void onAdImpression() { Log.d(TAG, "impression " + placement); }
                })
                .withNativeAdOptions(new NativeAdOptions.Builder().build())
                .build();
            loader.loadAd(new AdRequest.Builder().build());
        });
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
