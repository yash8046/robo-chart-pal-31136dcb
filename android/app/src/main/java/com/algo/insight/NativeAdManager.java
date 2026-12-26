package com.algo.insight;

import android.app.Activity;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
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
 * AdLoader wrapper. An ad is requested only for a slot that is waiting for one; the
 * cache holds ads whose slot went away before they were shown, so the next slot uses
 * them instead of a new request.
 *
 * Retry policy: one retry, for network errors only. "No fill" means Google has no ad
 * right now; asking again within seconds only lowers the match rate, so all slots
 * pause for NO_FILL_PAUSE_MS. On failure JS collapses the empty space.
 */
public class NativeAdManager {
    private static final String TAG = "NativeAdMgr";
    private static final long RETRY_DELAY_MS = 2_000L;
    private static final long NO_FILL_PAUSE_MS = 30_000L;
    /** Google: a native ad must be shown within an hour of loading. */
    private static final long AD_TTL_MS = 55 * 60_000L;

    /** A loaded ad, when it was loaded, and whether a view has displayed it. */
    private static final class Held {
        final NativeAd ad;
        final long at = SystemClock.elapsedRealtime();
        boolean shown;
        Held(NativeAd ad) { this.ad = ad; }
        boolean expired() { return SystemClock.elapsedRealtime() - at > AD_TTL_MS; }
        void destroy() { try { ad.destroy(); } catch (Throwable ignored) {} }
    }
    private long pausedUntil = 0L;

    private final Context appContext;
    /** The activity: Meta and Unity refuse native ads that are requested with the app context. */
    private final Context loadContext;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Map<String, Held> cache = new HashMap<>();
    private final Map<String, Boolean> loading = new HashMap<>();
    /**
     * ALL waiters for a placement. A single-callback map silently dropped every
     * earlier waiter when two slots requested the same placement concurrently —
     * their JS promises then hung forever and the slot showed a skeleton.
     */
    private final Map<String, List<LoadCallback>> pending = new HashMap<>();
    private final AtomicInteger tokenSeq = new AtomicInteger(1);
    private final Map<String, Held> issued = new HashMap<>();
    /** Diagnostics: how many NativeAd objects this process currently holds. */
    public int activeAdCount() { return issued.size() + cache.size(); }

    public interface LoadCallback {
        void onLoaded(String token);
        void onFailed(String reason);
    }

    public NativeAdManager(@NonNull Context context) {
        this.appContext = context.getApplicationContext();
        this.loadContext = context;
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

    /** Hand over an unused ad if there is one, otherwise request one for this placement. */
    public void loadOrConsume(String adUnitId, String placement, @NonNull LoadCallback cb) {
        Held held = takeCached(placement);
        if (held != null) {
            String token = "na_" + tokenSeq.incrementAndGet();
            issued.put(token, held);
            cb.onLoaded(token);
            return;
        }
        if (SystemClock.elapsedRealtime() < pausedUntil) { cb.onFailed("no fill"); return; }

        if (Boolean.TRUE.equals(loading.get(placement))) {
            // Coalesce concurrent requests for the same placement.
            addPending(placement, cb);
            return;
        }
        loadInternal(adUnitId, placement, 0, cb);
    }

    /** Every placement uses the same ad unit, so an ad left over from another one is a valid fill. */
    private Held takeCached(String placement) {
        java.util.Iterator<Map.Entry<String, Held>> it = cache.entrySet().iterator();
        Held any = null;
        String anyKey = null;
        while (it.hasNext()) {
            Map.Entry<String, Held> e = it.next();
            if (e.getValue().expired()) { e.getValue().destroy(); it.remove(); continue; }
            if (any == null || e.getKey().equals(placement)) { any = e.getValue(); anyKey = e.getKey(); }
        }
        if (anyKey != null) cache.remove(anyKey);
        return any;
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
                AdLoader loader = new AdLoader.Builder(loadContext, adUnitId)
                    .forNativeAd(nativeAd -> {
                        Log.d(TAG, "loaded placement=" + placement + " unit=" + adUnitId);
                        loading.put(placement, false);
                        List<LoadCallback> waiters = pending.remove(placement);
                        if (waiters != null && !waiters.isEmpty()) {
                            String token = "na_" + tokenSeq.incrementAndGet();
                            issued.put(token, new Held(nativeAd));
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
                            Held old = cache.put(placement, new Held(nativeAd));
                            if (old != null) old.destroy();
                        }
                    })
                    .withAdListener(new AdListener() {
                        @Override
                        public void onAdFailedToLoad(@NonNull LoadAdError error) {
                            Log.w(TAG, "load failed placement=" + placement + " attempt=" + attempt + " code=" + error.getCode() + " error=" + error);
                            if (error.getCode() == AdRequest.ERROR_CODE_NETWORK_ERROR && attempt == 0) {
                                main.postDelayed(() -> loadInternal(adUnitId, placement, 1, null), RETRY_DELAY_MS);
                                return;
                            }
                            pausedUntil = SystemClock.elapsedRealtime() + NO_FILL_PAUSE_MS;
                            failPlacement(placement, error.getMessage());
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
     * SECOND concurrent SDK initialization racing the one in AlgoInsightApp and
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
        Held held = issued.get(token);
        if (held == null) return null;
        held.shown = true;
        NativeAd ad = held.ad;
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

    /** Free an ad its slot is done with. One that was never displayed is kept for the next slot. */
    public void destroyIssued(String token) {
        Held held = issued.remove(token);
        if (held == null) return;
        if (!held.shown && !held.expired() && activeAdCount() < MAX_LIVE_ADS) cache.put(token, held);
        else held.destroy();
    }

    public void destroyAll() {
        for (Held held : issued.values()) held.destroy();
        for (Held held : cache.values()) held.destroy();
        issued.clear();
        cache.clear();
    }
}
