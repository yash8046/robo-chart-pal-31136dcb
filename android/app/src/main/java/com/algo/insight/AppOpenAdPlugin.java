package com.algo.insight;

import android.app.Application;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Capacitor bridge plugin exposing App Open Ad controls to JS.
 */
@CapacitorPlugin(name = "AppOpenAd")
public class AppOpenAdPlugin extends Plugin {

    @PluginMethod()
    public void preloadAd(PluginCall call) {
        Application app = getActivity().getApplication();
        if (app instanceof AlgoInsightApp) {
            AppOpenAdManager manager = ((AlgoInsightApp) app).getAppOpenAdManager();
            if (manager == null) {
                call.resolve(new JSObject().put("loaded", false));
                return;
            }
            manager.loadAd();
            call.resolve(new JSObject().put("loaded", true));
        } else {
            call.reject("App not initialized");
        }
    }

    @PluginMethod()
    public void showAdIfAvailable(PluginCall call) {
        Application app = getActivity().getApplication();
        if (app instanceof AlgoInsightApp) {
            getActivity().runOnUiThread(() -> {
                AppOpenAdManager manager = ((AlgoInsightApp) app).getAppOpenAdManager();
                boolean shown = manager != null && manager.showAdIfAvailable();
                call.resolve(new JSObject().put("shown", shown));
            });
        } else {
            call.reject("App not initialized");
        }
    }

    /** JS marks another fullscreen ad (interstitial/rewarded) as active. */
    @PluginMethod()
    public void setSuppressed(PluginCall call) {
        boolean value = call.getBoolean("suppressed", false);
        Application app = getActivity().getApplication();
        if (app instanceof AlgoInsightApp) {
            AppOpenAdManager manager = ((AlgoInsightApp) app).getAppOpenAdManager();
            if (manager != null) manager.setSuppressed(value);
        }
        call.resolve(new JSObject().put("suppressed", value));
    }

    /** JS toggles native lifecycle auto-show (Admin Panel format routing). */
    @PluginMethod()
    public void setAutoShow(PluginCall call) {
        boolean startup = call.getBoolean("startup", false);
        boolean resume = call.getBoolean("resume", false);
        Application app = getActivity().getApplication();
        if (app instanceof AlgoInsightApp) {
            AppOpenAdManager manager = ((AlgoInsightApp) app).getAppOpenAdManager();
            if (manager != null) manager.setAutoShow(startup, resume);
        }
        call.resolve(new JSObject().put("startup", startup).put("resume", resume));
    }

    @PluginMethod()
    public void setAdFree(PluginCall call) {
        boolean value = call.getBoolean("adFree", false);
        Application app = getActivity().getApplication();
        if (app instanceof AlgoInsightApp) {
            AppOpenAdManager manager = ((AlgoInsightApp) app).getAppOpenAdManager();
            if (manager != null) manager.setAdFree(value);
            call.resolve(new JSObject().put("adFree", value));
        } else {
            call.reject("App not initialized");
        }
    }
}
