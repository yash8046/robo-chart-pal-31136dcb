package com.algo.insight;

import android.app.Activity;
import android.content.pm.ApplicationInfo;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Path;
import android.graphics.RectF;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.TextView;

import com.getcapacitor.JSObject;
import com.getcapacitor.JSArray;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.ads.nativead.NativeAdView;

import java.util.HashMap;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Capacitor bridge: JS loads/positions/destroys Google AdMob Native Ads
 * as Android overlays on top of the WebView.
 *
 * Flow:
 *   1. JS: loadNative({adUnitId, placement})    → returns { token }
 *   2. JS: showNative({token, x, y, w, h})      → attach NativeAdView on top of WebView
 *   3. JS: updateRect({token, x, y, w, h})      → latest absolute anchor rect
 *   4. JS: destroyNative({token})               → detach + free
 *
 * All coordinates are in CSS pixels (JS DOMRect). The plugin converts using
 * the WebView density factor.
 */
@CapacitorPlugin(name = "NativeAd")
public class NativeAdPlugin extends Plugin {

    private static final String TAG = "NativeAdPlugin";
    private NativeAdManager manager;
    /** Adaptive banners share this plugin's positioning/clipping contract. */
    private BannerAdManager bannerManager;
    private final Map<String, ClipTouchHost> mountedViews = new HashMap<>();
    private final Map<String, Long> geometryRevisions = new HashMap<>();
    /** Tokens explicitly hidden by JS (modal open). Ads stay loaded. */
    private final java.util.Set<String> hiddenTokens = new java.util.HashSet<>();
    /** Global suppression (no token) — hides every mounted overlay. */
    private boolean suppressed = false;

    /** Diagnostics: must NOT keep climbing once scrolling stops. */
    private long positionUpdateCount = 0L;
    private long layoutPassCount = 0L;

    @Override
    public void load() {
        super.load();
        manager = new NativeAdManager(getActivity() != null ? getActivity() : getContext());
        bannerManager = new BannerAdManager(getContext());
    }

    /**
     * Load an anchored ADAPTIVE banner for a slot of `widthDp`. Resolves with
     * the token used by showNative/updateRect/destroyNative plus the real
     * adaptive height so JS reserves exactly the right space.
     */
    @PluginMethod
    public void loadBanner(PluginCall call) {
        String adUnitId = resolveAdUnitId(call.getString("adUnitId"), call.getString("testAdUnitId"));
        String placement = call.getString("placement", "default");
        int widthDp = call.getInt("widthDp", 320);
        Activity act = getActivity();
        if (adUnitId == null || act == null) { call.resolve(new JSObject().put("loaded", false).put("reason", "unavailable")); return; }
        bannerManager.load(act, adUnitId, widthDp, new BannerAdManager.LoadCallback() {
            @Override public void onLoaded(String token, int heightDp) {
                call.resolve(new JSObject().put("loaded", true).put("token", token).put("heightDp", heightDp));
                notifyListeners("bannerAdLoaded", new JSObject().put("placement", placement));
            }
            @Override public void onFailed(String reason) {
                call.resolve(new JSObject().put("loaded", false).put("reason", reason));
                notifyListeners("bannerAdFailed", new JSObject().put("placement", placement).put("reason", reason));
            }
        });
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
        JSArray exclusions = call.getArray("exclusions");
        Long revision = call.getLong("revision", 0L);
        String theme = call.getString("theme", "dark");

        Activity act = getActivity();
        act.runOnUiThread(() -> {
            try {
                // Banner tokens ("ba_…") reuse the exact same host/positioning
                // path as native ads — only the ad view itself differs.
                View adView = token.startsWith("ba_")
                        ? bannerManager.view(token)
                        : manager.bindIssued(token, act);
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
                host.setBackgroundColor(Color.TRANSPARENT);
                try { host.setScrollTarget(getBridge().getWebView()); } catch (Throwable ignored) {}
                host.addView(adView, new FrameLayout.LayoutParams(
                        FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));


                // Position from the latest absolute WebView DOM rect. setX/setY are
                // assignments, never accumulated translations or scroll deltas. The
                // JS bridge coalesces updates so an old scroll coordinate cannot be
                // applied after a newer one and produce visible trailing/drift.
                FrameLayout root = act.findViewById(android.R.id.content);
                if (root == null) { call.reject("no Android content root"); return; }
                int[] webLocation = new int[2];
                int[] rootLocation = new int[2];
                getBridge().getWebView().getLocationInWindow(webLocation);
                root.getLocationInWindow(rootLocation);
                // The host is laid out ONCE at the container origin with a fixed
                // size. All movement afterwards is setX/setY (a translation on the
                // render node) which costs a redraw only — never requestLayout().
                FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(pw, ph);
                lp.leftMargin = 0;
                lp.topMargin = 0;
                host.setLayoutParams(lp);
                host.setX(webLocation[0] - rootLocation[0] + x.floatValue() * density);
                host.setY(webLocation[1] - rootLocation[1] + y.floatValue() * density);
                applyTheme(adView, theme);
                applyClip(host, pw, ph, clipTop.floatValue() * density, clipBottom.floatValue() * density, exclusions, density);

                // Attach to the Activity content root. Capacitor's WebView parent is not
                // guaranteed to be a FrameLayout on every Android/Capacitor version; using
                // android.R.id.content avoids silently attaching to the wrong container.
                root.addView(host, lp);
                mountedViews.put(token, host);
                geometryRevisions.put(token, revision);
                if (isHidden(token)) applyHidden(host, true);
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
     *
     * Gesture arbitration: a touch that starts on the ad is BUFFERED until we
     * know whether it is a tap (→ the ad handles it, click attribution intact)
     * or a drag (→ the whole gesture is replayed onto the WebView so the page
     * scrolls normally). Without this the ad area behaves as a scroll dead zone.
     */
    private static class ClipTouchHost extends FrameLayout {
        private int visibleTop = 0;
        /** Set while a modal is open: clip logic must not re-show the view. */
        boolean forcedHidden = false;
        private int visibleBottom = Integer.MAX_VALUE;

        private static final int MODE_UNDECIDED = 0;
        private static final int MODE_AD = 1;
        private static final int MODE_SCROLL = 2;

        private int mode = MODE_UNDECIDED;
        private float downX, downY;
        private final int slop;
        private android.view.MotionEvent bufferedDown;
        private View scrollTarget;
        private final List<Exclusion> exclusions = new ArrayList<>();
        private final Path clipPath = new Path();
        private boolean clipDirty = true;
        private int clipWidth = -1;

        private static class Exclusion {
            final RectF rect;
            final float radius;
            Exclusion(RectF rect, float radius) { this.rect = rect; this.radius = radius; }
        }

        ClipTouchHost(android.content.Context ctx) {
            super(ctx);
            slop = android.view.ViewConfiguration.get(ctx).getScaledTouchSlop();
        }

        void setScrollTarget(View v) { this.scrollTarget = v; }

        void setVisibleBand(int top, int bottom) {
            if (this.visibleTop == top && this.visibleBottom == bottom) return;
            this.visibleTop = top;
            this.visibleBottom = bottom;
            clipDirty = true;
            invalidate();
        }

        /**
         * Diffed: identical geometry is a no-op, so a scroll that does not move
         * the AlgoBot cut-out never invalidates or rebuilds the clip Path.
         */
        void setExclusions(List<Exclusion> next) {
            if (sameExclusions(next)) return;
            exclusions.clear();
            exclusions.addAll(next);
            clipDirty = true;
            invalidate();
        }

        private boolean sameExclusions(List<Exclusion> next) {
            if (next.size() != exclusions.size()) return false;
            for (int i = 0; i < next.size(); i++) {
                Exclusion a = exclusions.get(i);
                Exclusion b = next.get(i);
                if (a.radius != b.radius || !a.rect.equals(b.rect)) return false;
            }
            return true;
        }

        private boolean isExcluded(float x, float y) {
            for (Exclusion exclusion : exclusions) {
                RectF rect = exclusion.rect;
                if (!rect.contains(x, y)) continue;
                if (exclusion.radius <= 0) return true;
                float cx = rect.centerX();
                float cy = rect.centerY();
                float rx = Math.max(1f, rect.width() / 2f);
                float ry = Math.max(1f, rect.height() / 2f);
                float nx = (x - cx) / rx;
                float ny = (y - cy) / ry;
                if (nx * nx + ny * ny <= 1f) return true;
            }
            return false;
        }

        @Override
        protected void dispatchDraw(Canvas canvas) {
            if (exclusions.isEmpty()) {
                // Nothing to cut out — plain draw, no clipPath, no allocation.
                super.dispatchDraw(canvas);
                return;
            }
            // The Path is rebuilt ONLY when the band or cut-outs actually change,
            // never once per scroll frame (that was pure GPU/CPU churn).
            if (clipDirty || clipWidth != getWidth()) {
                clipWidth = getWidth();
                clipDirty = false;
                // Clamp the band to the real view box: Integer.MAX_VALUE fed into
                // a hardware-accelerated clipPath has crashed on some GPUs.
                float bandTop = Math.max(0f, Math.min(visibleTop, getHeight()));
                float bandBottom = Math.max(bandTop, Math.min(visibleBottom, getHeight()));
                clipPath.reset();
                clipPath.setFillType(Path.FillType.EVEN_ODD);
                clipPath.addRect(0, bandTop, clipWidth, bandBottom, Path.Direction.CW);
                for (Exclusion exclusion : exclusions) {
                    RectF rect = exclusion.rect;
                    if (rect.width() <= 0 || rect.height() <= 0) continue;
                    if (exclusion.radius > 0) {
                        clipPath.addRoundRect(rect, exclusion.radius, exclusion.radius, Path.Direction.CW);
                    } else {
                        clipPath.addRect(rect, Path.Direction.CW);
                    }
                }
            }

            int save = canvas.save();
            canvas.clipPath(clipPath);
            super.dispatchDraw(canvas);
            canvas.restoreToCount(save);
        }

        private void recycleBuffered() {
            if (bufferedDown != null) { bufferedDown.recycle(); bufferedDown = null; }
        }

        /** Replay an event onto the WebView in ITS coordinate space. */
        private void forwardToScrollTarget(android.view.MotionEvent ev) {
            View target = scrollTarget;
            if (target == null) return;
            int[] mine = new int[2];
            int[] theirs = new int[2];
            getLocationOnScreen(mine);
            target.getLocationOnScreen(theirs);
            android.view.MotionEvent copy = android.view.MotionEvent.obtain(ev);
            copy.offsetLocation(mine[0] - theirs[0], mine[1] - theirs[1]);
            try { target.dispatchTouchEvent(copy); } catch (Throwable ignored) {}
            copy.recycle();
        }

        @Override
        public boolean dispatchTouchEvent(android.view.MotionEvent ev) {
            if (getVisibility() != View.VISIBLE) return false;
            int action = ev.getActionMasked();

            if (action == android.view.MotionEvent.ACTION_DOWN) {
                float y = ev.getY();
                if (y < visibleTop || y >= visibleBottom) return false;
                if (isExcluded(ev.getX(), y)) return false;
                recycleBuffered();
                mode = MODE_UNDECIDED;
                downX = ev.getX();
                downY = ev.getY();
                bufferedDown = android.view.MotionEvent.obtain(ev);
                return true; // claim the stream; decide on the first MOVE
            }

            if (mode == MODE_AD) {
                boolean handled = super.dispatchTouchEvent(ev);
                if (action == android.view.MotionEvent.ACTION_UP
                        || action == android.view.MotionEvent.ACTION_CANCEL) {
                    mode = MODE_UNDECIDED;
                    recycleBuffered();
                }
                return handled;
            }

            if (mode == MODE_SCROLL) {
                forwardToScrollTarget(ev);
                if (action == android.view.MotionEvent.ACTION_UP
                        || action == android.view.MotionEvent.ACTION_CANCEL) {
                    mode = MODE_UNDECIDED;
                }
                return true;
            }

            // UNDECIDED
            if (action == android.view.MotionEvent.ACTION_MOVE) {
                float dx = Math.abs(ev.getX() - downX);
                float dy = Math.abs(ev.getY() - downY);
                if (dy > slop || dx > slop) {
                    mode = MODE_SCROLL;
                    if (bufferedDown != null) {
                        forwardToScrollTarget(bufferedDown);
                        recycleBuffered();
                    }
                    forwardToScrollTarget(ev);
                }
                return true;
            }

            if (action == android.view.MotionEvent.ACTION_UP) {
                // Tap → replay DOWN + UP into the ad so AdMob registers the click.
                mode = MODE_AD;
                if (bufferedDown != null) {
                    super.dispatchTouchEvent(bufferedDown);
                    recycleBuffered();
                }
                boolean handled = super.dispatchTouchEvent(ev);
                mode = MODE_UNDECIDED;
                return handled;
            }

            if (action == android.view.MotionEvent.ACTION_CANCEL) {
                mode = MODE_UNDECIDED;
                recycleBuffered();
                return true;
            }

            return true;
        }
    }


    /**
     * Crop the overlay so it can never paint over — or steal taps from — fixed
     * WebView chrome (Buy / Sell / SIP action bar, headers).
     */
    /**
     * The ad container is transparent and floats over the WebView, so its text
     * must follow the IN-APP theme (user-toggleable) rather than the OS
     * night-mode resource qualifier. Without this, light mode inherited the
     * night colors and the headline/body blended into the light surface.
     */
    private void applyTheme(View root, String theme) {
        if (root == null) return;
        boolean dark = !"light".equalsIgnoreCase(theme);
        int primary = dark ? Color.WHITE : Color.parseColor("#0B1220");
        int dim = dark ? Color.parseColor("#B3FFFFFF") : Color.parseColor("#B3111827");
        try {
            TextView headline = root.findViewById(R.id.ad_headline);
            if (headline != null) {
                headline.setTextColor(primary);
                headline.setShadowLayer(0f, 0f, 0f, Color.TRANSPARENT);
            }
            TextView body = root.findViewById(R.id.ad_body);
            if (body != null) body.setTextColor(dim);
            TextView adv = root.findViewById(R.id.ad_advertiser);
            if (adv != null) adv.setTextColor(dim);
        } catch (Throwable ignored) {}
    }

    private void applyClip(ClipTouchHost v, int pw, int ph, float clipTopPx, float clipBottomPx, JSArray rawExclusions, float density) {
        int top = Math.max(0, Math.round(clipTopPx));
        int bottom = Math.min(ph, ph - Math.round(clipBottomPx));
        if (bottom <= top || pw <= 0) {
            if (v.getVisibility() != View.VISIBLE) return; // already hidden, nothing to do
            v.setVisibility(View.INVISIBLE);
            v.setVisibleBand(0, 0);
            v.setExclusions(new ArrayList<>());
            v.setClipBounds(new android.graphics.Rect(0, 0, 0, 0));
            return;
        }
        if (!v.forcedHidden && v.getVisibility() != View.VISIBLE) v.setVisibility(View.VISIBLE);
        v.setVisibleBand(top, bottom);
        List<ClipTouchHost.Exclusion> exclusions = new ArrayList<>();
        if (rawExclusions != null) {
            for (int i = 0; i < rawExclusions.length(); i++) {
                try {
                    org.json.JSONObject item = rawExclusions.getJSONObject(i);
                    float left = (float) item.optDouble("left", 0) * density;
                    float exTop = (float) item.optDouble("top", 0) * density;
                    float right = (float) item.optDouble("right", 0) * density;
                    float exBottom = (float) item.optDouble("bottom", 0) * density;
                    float radius = (float) item.optDouble("radius", 0) * density;
                    if (right > left && exBottom > exTop) {
                        exclusions.add(new ClipTouchHost.Exclusion(new RectF(left, exTop, right, exBottom), radius));
                    }
                } catch (Throwable ignored) {}
            }
        }
        v.setExclusions(exclusions);
        android.graphics.Rect nextBounds = (top == 0 && bottom == ph)
            ? null : new android.graphics.Rect(0, top, pw, bottom);
        android.graphics.Rect currentBounds = v.getClipBounds();
        boolean changed = (nextBounds == null) != (currentBounds == null)
            || (nextBounds != null && !nextBounds.equals(currentBounds));
        if (changed) v.setClipBounds(nextBounds);
    }

    /**
     * Hide / show the Android overlay without destroying the loaded ad.
     *
     * Native Ads are Android Views layered ABOVE the Capacitor WebView, so a
     * WebView-rendered modal can never be raised over them with CSS. JS calls
     * this whenever a modal / dialog / bottom sheet / confirmation is open.
     * The NativeAd object itself is untouched — no reload, no new request.
     */
    @PluginMethod
    public void setHidden(PluginCall call) {
        final boolean hidden = Boolean.TRUE.equals(call.getBoolean("hidden", false));
        final String token = call.getString("token");
        call.resolve();
        Activity act = getActivity();
        if (act == null) return;
        act.runOnUiThread(() -> {
            try {
                if (bannerManager != null) bannerManager.setHidden(token, hidden);
                if (token == null) {
                    suppressed = hidden;
                    for (ClipTouchHost v : mountedViews.values()) applyHidden(v, hidden);
                    return;
                }
                if (hidden) hiddenTokens.add(token); else hiddenTokens.remove(token);
                ClipTouchHost v = mountedViews.get(token);
                if (v != null) applyHidden(v, hidden || suppressed);
            } catch (Throwable ignored) {}
        });
    }

    private void applyHidden(ClipTouchHost v, boolean hidden) {
        if (v == null) return;
        v.forcedHidden = hidden;
        int target = hidden ? View.GONE : View.VISIBLE;
        if (v.getVisibility() != target) v.setVisibility(target);
    }

    private boolean isHidden(String token) {
        return suppressed || (token != null && hiddenTokens.contains(token));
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
        JSArray exclusions = call.getArray("exclusions");
        Long revision = call.getLong("revision", 0L);
        String theme = call.getString("theme", "dark");
        // Resolve the call immediately: JS only needs back-pressure, not the
        // result. Keeping the bridge callback off the UI-thread critical path
        // stops the WebView from waiting on native layout while scrolling.
        call.resolve();

        Activity act = getActivity();
        if (act == null) return;
        act.runOnUiThread(() -> {
            ClipTouchHost v = mountedViews.get(token);
            if (v == null) return;
            long appliedRevision = geometryRevisions.containsKey(token) ? geometryRevisions.get(token) : 0L;
            if (revision < appliedRevision) return; // stale delivery, never applied
            geometryRevisions.put(token, revision);

            positionUpdateCount++;

            float density = act.getResources().getDisplayMetrics().density;
            int pw = Math.round(w.floatValue() * density);
            int ph = Math.round(h.floatValue() * density);

            FrameLayout root = act.findViewById(android.R.id.content);
            if (root == null) return;
            int[] webLocation = new int[2];
            int[] rootLocation = new int[2];
            View webView = getBridge().getWebView();
            if (webView == null) return;
            webView.getLocationInWindow(webLocation);
            root.getLocationInWindow(rootLocation);
            // SUB-PIXEL: rounding the scroll-dependent offset to whole device
            // pixels makes the overlay step while the WebView content scrolls
            // smoothly — the visible wiggle. setX/setY take floats.
            float absoluteLeft = webLocation[0] - rootLocation[0] + x.floatValue() * density;
            float absoluteTop = webLocation[1] - rootLocation[1] + y.floatValue() * density;

            // SIZE changes are the only thing that may trigger a layout pass, and
            // they happen on rotation/resize only — not while scrolling.
            ViewGroup.LayoutParams base = v.getLayoutParams();
            if (base != null && (base.width != pw || base.height != ph)) {
                base.width = pw;
                base.height = ph;
                v.setLayoutParams(base);
                layoutPassCount++;
            }

            // POSITION is an absolute assignment derived from the DOM anchor.
            // setX/setY write translation on the render node: no measure, no
            // layout, no accumulated deltas, so no drift.
            if (Math.abs(v.getX() - absoluteLeft) > 0.01f) v.setX(absoluteLeft);
            if (Math.abs(v.getY() - absoluteTop) > 0.01f) v.setY(absoluteTop);

            applyTheme(v, theme);
            applyClip(v, pw, ph, clipTop.floatValue() * density, clipBottom.floatValue() * density, exclusions, density);
        });
    }

    /**
     * Resolves once the Mobile Ads SDK has finished initializing on the single
     * AdsInitializer path. JS awaits this BEFORE calling the community AdMob
     * plugin's initialize(), which runs MobileAds.initialize() on the UI thread
     * and would otherwise block there on the SDK's internal init lock.
     */
    @PluginMethod
    public void whenAdsReady(PluginCall call) {
        AdsInitializer.whenReady(getContext(), () -> call.resolve(
            new JSObject().put("ready", true).put("initMs", AdsInitializer.initDurationMs())));
    }

    /** Lightweight production diagnostics (no user data). */
    @PluginMethod
    public void getDiagnostics(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("nativeAdPositionUpdateCount", positionUpdateCount);
        ret.put("nativeAdLayoutPassCount", layoutPassCount);
        ret.put("mountedAdViews", mountedViews.size());
        ret.put("activeNativeAds", manager != null ? manager.activeAdCount() : 0);
        ret.put("adsSdkReady", AdsInitializer.isReady());
        ret.put("adsSdkInitMs", AdsInitializer.initDurationMs());
        call.resolve(ret);
    }

    @PluginMethod
    public void destroyNative(PluginCall call) {
        String token = call.getString("token");
        if (token == null) { call.resolve(); return; }
        Activity act = getActivity();
        act.runOnUiThread(() -> {
            ClipTouchHost v = mountedViews.remove(token);
            geometryRevisions.remove(token);
            hiddenTokens.remove(token);
            if (v != null) {
                v.removeAllViews();
                if (v.getParent() != null) ((ViewGroup) v.getParent()).removeView(v);
            }
            if (token.startsWith("ba_")) bannerManager.destroy(token);
            else manager.destroyIssued(token);
            call.resolve();
        });
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        if (bannerManager != null) bannerManager.setAppPaused(true);
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        if (bannerManager != null) bannerManager.setAppPaused(false);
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
                geometryRevisions.clear();
                hiddenTokens.clear();
                if (manager != null) manager.destroyAll();
                if (bannerManager != null) bannerManager.destroyAll();
            });
        }
    }
}
