package com.algo.insight;

import android.app.Activity;
import android.content.pm.ApplicationInfo;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.ads.nativead.NativeAdView;

import java.util.HashMap;
import java.util.Map;

/**
 * Capacitor bridge: JS loads/positions/destroys Google AdMob Native Ads
 * as Android overlays on top of the WebView.
 *
 * Flow:
 *   1. JS: loadNative({adUnitId, placement})    → returns { token }
 *   2. JS: showNative({token, x, y, w, h})      → attach NativeAdView on top of WebView
 *   3. JS: updateRect({token, x, y, w, h})      → reposition on scroll
 *   4. JS: destroyNative({token})               → detach + free
 *
 * All coordinates are in CSS pixels (JS DOMRect). The plugin converts using
 * the WebView density factor.
 */
@CapacitorPlugin(name = "NativeAd")
public class NativeAdPlugin extends Plugin {

    private static final String TAG = "NativeAdPlugin";
    private NativeAdManager manager;
    private final Map<String, ClipTouchHost> mountedViews = new HashMap<>();

    @Override
    public void load() {
        super.load();
        manager = new NativeAdManager(getContext());
    }

    @PluginMethod
    public void preloadNative(PluginCall call) {
        String adUnitId = resolveAdUnitId(call.getString("adUnitId"), call.getString("testAdUnitId"));
        String placement = call.getString("placement", "default");
        if (adUnitId == null) { call.reject("adUnitId required"); return; }
        Log.d(TAG, "preloadNative placement=" + placement + " debug=" + isDebuggableApp() + " unit=" + adUnitId);
        manager.preload(adUnitId, placement);
        call.resolve();
    }

    @PluginMethod
    public void loadNative(PluginCall call) {
        String adUnitId = resolveAdUnitId(call.getString("adUnitId"), call.getString("testAdUnitId"));
        String placement = call.getString("placement", "default");
        if (adUnitId == null) { call.reject("adUnitId required"); return; }
        Log.d(TAG, "loadNative placement=" + placement + " debug=" + isDebuggableApp() + " unit=" + adUnitId);
        manager.loadOrConsume(adUnitId, placement, new NativeAdManager.LoadCallback() {
            @Override public void onLoaded(String token) {
                JSObject ret = new JSObject();
                ret.put("loaded", true);
                ret.put("token", token);
                call.resolve(ret);
                notifyListeners("nativeAdLoaded", new JSObject().put("placement", placement).put("token", token));
            }
            @Override public void onFailed(String reason) {
                JSObject ret = new JSObject();
                ret.put("loaded", false);
                ret.put("reason", reason);
                call.resolve(ret);
                notifyListeners("nativeAdFailed", new JSObject().put("placement", placement).put("reason", reason));
            }
        });
        notifyListeners("nativeAdRequested", new JSObject().put("placement", placement));
    }

    private String resolveAdUnitId(String productionAdUnitId, String testAdUnitId) {
        if (isDebuggableApp() && testAdUnitId != null && !testAdUnitId.trim().isEmpty()) {
            return testAdUnitId;
        }
        return productionAdUnitId;
    }

    private boolean isDebuggableApp() {
        try {
            return (getContext().getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        } catch (Throwable ignored) {
            return false;
        }
    }

    @PluginMethod
    public void showNative(PluginCall call) {
        String token = call.getString("token");
        if (token == null) { call.reject("token required"); return; }
        Double x = call.getDouble("x", 0.0);
        Double y = call.getDouble("y", 0.0);
        Double w = call.getDouble("width", 320.0);
        Double h = call.getDouble("height", 250.0);
        Double clipTop = call.getDouble("clipTop", 0.0);
        Double clipBottom = call.getDouble("clipBottom", 0.0);

        Activity act = getActivity();
        act.runOnUiThread(() -> {
            try {
                NativeAdView adView = manager.bindIssued(token, act);
                if (adView == null) { call.reject("no such token"); return; }

                // Detach if this token was already mounted (edge case: re-show)
                ClipTouchHost prev = mountedViews.remove(token);
                if (prev != null && prev.getParent() != null) {
                    ((ViewGroup) prev.getParent()).removeView(prev);
                }
                if (adView.getParent() != null) {
                    ((ViewGroup) adView.getParent()).removeView(adView);
                }

                float density = act.getResources().getDisplayMetrics().density;
                int pw = Math.round(w.floatValue() * density);
                int ph = Math.round(h.floatValue() * density);

                // Host container: clips BOTH drawing and touch dispatch to the visible
                // band. setClipBounds alone only affects drawing, so the ad could still
                // swallow taps on the fixed Buy/Sell/SIP bar underneath.
                ClipTouchHost host = new ClipTouchHost(act);
                host.addView(adView, new FrameLayout.LayoutParams(
                        FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));

                // Position via translation (setX/setY) instead of layout margins so
                // scroll repositioning never triggers a relayout pass — that relayout
                // was the source of the visible lag/"hovering" while scrolling.
                FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(pw, ph);
                lp.leftMargin = 0;
                lp.topMargin = 0;
                host.setLayoutParams(lp);
                host.setX(x.floatValue() * density);
                host.setY(y.floatValue() * density);
                applyClip(host, pw, ph, clipTop.floatValue() * density, clipBottom.floatValue() * density);

                // Attach to the Activity content root. Capacitor's WebView parent is not
                // guaranteed to be a FrameLayout on every Android/Capacitor version; using
                // android.R.id.content avoids silently attaching to the wrong container.
                FrameLayout root = act.findViewById(android.R.id.content);
                if (root == null) { call.reject("no Android content root"); return; }
                root.addView(host, lp);
                mountedViews.put(token, host);
                Log.d(TAG, "shown token=" + token + " rect=" + x + "," + y + " " + pw + "x" + ph);
                notifyListeners("nativeAdShown", new JSObject().put("token", token));
                call.resolve(new JSObject().put("shown", true));
            } catch (Throwable t) {
                Log.e(TAG, "show failed", t);
                call.reject("show failed: " + t.getMessage());
            }
        });
    }

    /**
     * FrameLayout that only draws AND only receives touches inside the visible
     * band [visibleTop, visibleBottom). Touches outside the band return false
     * from dispatchTouchEvent, so the root FrameLayout keeps walking down the
     * Z order and the WebView (Buy / Sell / SIP bar) gets the event.
     */
    private static class ClipTouchHost extends FrameLayout {
        private int visibleTop = 0;
        private int visibleBottom = Integer.MAX_VALUE;

        ClipTouchHost(android.content.Context ctx) { super(ctx); }

        void setVisibleBand(int top, int bottom) {
            this.visibleTop = top;
            this.visibleBottom = bottom;
        }

        @Override
        public boolean dispatchTouchEvent(android.view.MotionEvent ev) {
            if (getVisibility() != View.VISIBLE) return false;
            float y = ev.getY();
            if (y < visibleTop || y >= visibleBottom) return false;
            return super.dispatchTouchEvent(ev);
        }
    }

    /**
     * Crop the overlay so it can never paint over — or steal taps from — fixed
     * WebView chrome (Buy / Sell / SIP action bar, headers).
     */
    private void applyClip(ClipTouchHost v, int pw, int ph, float clipTopPx, float clipBottomPx) {
        int top = Math.max(0, Math.round(clipTopPx));
        int bottom = Math.min(ph, ph - Math.round(clipBottomPx));
        if (bottom <= top || pw <= 0) {
            v.setVisibility(View.INVISIBLE);
            v.setVisibleBand(0, 0);
            v.setClipBounds(new android.graphics.Rect(0, 0, 0, 0));
            return;
        }
        v.setVisibility(View.VISIBLE);
        v.setVisibleBand(top, bottom);
        if (top == 0 && bottom == ph) v.setClipBounds(null);
        else v.setClipBounds(new android.graphics.Rect(0, top, pw, bottom));
    }

    @PluginMethod
    public void updateRect(PluginCall call) {
        String token = call.getString("token");
        if (token == null) { call.reject("token required"); return; }
        Double x = call.getDouble("x", 0.0);
        Double y = call.getDouble("y", 0.0);
        Double w = call.getDouble("width", 320.0);
        Double h = call.getDouble("height", 250.0);
        Double clipTop = call.getDouble("clipTop", 0.0);
        Double clipBottom = call.getDouble("clipBottom", 0.0);
        Activity act = getActivity();
        act.runOnUiThread(() -> {
            ClipTouchHost v = mountedViews.get(token);
            if (v == null) { call.resolve(); return; }
            float density = act.getResources().getDisplayMetrics().density;
            int pw = Math.round(w.floatValue() * density);
            int ph = Math.round(h.floatValue() * density);
            ViewGroup.LayoutParams base = v.getLayoutParams();
            if (base instanceof FrameLayout.LayoutParams && (base.width != pw || base.height != ph)) {
                FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) base;
                lp.leftMargin = 0;
                lp.topMargin = 0;
                lp.width = pw;
                lp.height = ph;
                v.setLayoutParams(lp);
            }
            v.setX(x.floatValue() * density);
            v.setY(y.floatValue() * density);
            applyClip(v, pw, ph, clipTop.floatValue() * density, clipBottom.floatValue() * density);
            call.resolve();
        });
    }

    @PluginMethod
    public void destroyNative(PluginCall call) {
        String token = call.getString("token");
        if (token == null) { call.resolve(); return; }
        Activity act = getActivity();
        act.runOnUiThread(() -> {
            ClipTouchHost v = mountedViews.remove(token);
            if (v != null) {
                v.removeAllViews();
                if (v.getParent() != null) ((ViewGroup) v.getParent()).removeView(v);
            }
            manager.destroyIssued(token);
            call.resolve();
        });
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        Activity act = getActivity();
        if (act != null) {
            act.runOnUiThread(() -> {
                for (ClipTouchHost v : mountedViews.values()) {
                    if (v != null) {
                        v.removeAllViews();
                        if (v.getParent() != null) ((ViewGroup) v.getParent()).removeView(v);
                    }
                }
                mountedViews.clear();
                if (manager != null) manager.destroyAll();
            });
        }
    }
}
}
