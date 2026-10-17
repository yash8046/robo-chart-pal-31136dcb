package com.algo.insight;

import android.app.Activity;
import android.app.Application;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Capacitor bridge plugin exposing App Open Ad controls to JS.
 *
 * Capacitor invokes plugin methods on a worker thread. Every Google Mobile Ads
 * API must be called from the main thread, so this class does nothing except
 * resolve the manager safely and hand work to it — AppOpenAdManager confines
 * itself to the main looper internally.
 *
 * No method here ever rejects in a way that could surface as an unhandled JS
 * rejection during startup: an unavailable ad subsystem simply resolves with
 * a negative result.
 */
@CapacitorPlugin(name = "AppOpenAd")
public class AppOpenAdPlugin extends Plugin {

    /** Null when the Activity is gone or the ad subsystem failed to construct. */
    private AppOpenAdManager manager() {
        try {
            Activity activity = getActivity();
            if (activity == null) return null;
            Application app = activity.getApplication();
            if (!(app instanceof Algo InsightApp)) return null;
            return ((Algo InsightApp) app).getAppOpenAdManager();
        } catch (Throwable t) {
            return null;
        }
    }

    @PluginMethod
    public void preloadAd(PluginCall call) {
        AppOpenAdManager m = manager();
        if (m != null) m.loadAd(); // posts to main internally
        call.resolve(new JSObject().put("loaded", m != null));
    }

    @PluginMethod
    public void showAdIfAvailable(PluginCall call) {
        final AppOpenAdManager m = manager();
        if (m == null) {
            call.resolve(new JSObject().put("shown", false));
            return;
        }
        Activity activity = getActivity();
        if (activity == null) {
            call.resolve(new JSObject().put("shown", false));
            return;
        }
        activity.runOnUiThread(() -> {
            boolean shown;
            try {
                shown = m.showAdIfAvailable();
            } catch (Throwable t) {
                shown = false;
            }
            call.resolve(new JSObject().put("shown", shown));
        });
    }

    /** JS marks another fullscreen ad (interstitial/rewarded) as active. */
    @PluginMethod
    public void setSuppressed(PluginCall call) {
        boolean value = Boolean.TRUE.equals(call.getBoolean("suppressed", false));
        AppOpenAdManager m = manager();
        if (m != null) m.setSuppressed(value);
        call.resolve(new JSObject().put("suppressed", value));
    }

    /** JS toggles native lifecycle auto-show (Admin Panel format routing). */
    @PluginMethod
    public void setAutoShow(PluginCall call) {
        boolean startup = Boolean.TRUE.equals(call.getBoolean("startup", false));
        boolean resume = Boolean.TRUE.equals(call.getBoolean("resume", false));
        AppOpenAdManager m = manager();
        if (m != null) m.setAutoShow(startup, resume);
        call.resolve(new JSObject().put("startup", startup).put("resume", resume));
    }

    @PluginMethod
    public void setAdFree(PluginCall call) {
        boolean value = Boolean.TRUE.equals(call.getBoolean("adFree", false));
        AppOpenAdManager m = manager();
        if (m != null) m.setAdFree(value);
        call.resolve(new JSObject().put("adFree", value));
    }

    /** Safe diagnostics for the startup-ad state machine (no user data). */
    @PluginMethod
    public void setSignedIn(PluginCall call) {
        boolean value = Boolean.TRUE.equals(call.getBoolean("signedIn", false));
        AppOpenAdManager m = manager();
        if (m != null) m.setSignedIn(value);
        call.resolve(new JSObject().put("signedIn", value));
    }

    @PluginMethod
    public void getState(PluginCall call) {
        AppOpenAdManager m = manager();
        call.resolve(new JSObject()
            .put("available", m != null)
            .put("state", m != null ? m.stateName() : "UNAVAILABLE")
            .put("sdkReady", AdsInitializer.isReady())
            .put("sdkTimedOut", AdsInitializer.didTimeOut())
            .put("sdkInitMs", AdsInitializer.initDurationMs()));
    }
}
