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
            ((AlgoInsightApp) app).getAppOpenAdManager().loadAd();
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
                boolean shown = ((AlgoInsightApp) app).getAppOpenAdManager().showAdIfAvailable();
                call.resolve(new JSObject().put("shown", shown));
            });
        } else {
            call.reject("App not initialized");
        }
    }

    @PluginMethod()
    public void setAdFree(PluginCall call) {
        boolean value = call.getBoolean("adFree", false);
        Application app = getActivity().getApplication();
        if (app instanceof AlgoInsightApp) {
            ((AlgoInsightApp) app).getAppOpenAdManager().setAdFree(value);
            call.resolve(new JSObject().put("adFree", value));
        } else {
            call.reject("App not initialized");
        }
    }
}
