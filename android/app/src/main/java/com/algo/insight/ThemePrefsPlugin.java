package com.algo.insight;

import android.content.Context;
import android.content.SharedPreferences;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Persists the user-selected app theme into Android SharedPreferences so
 * MainActivity can read it BEFORE super.onCreate on the next cold start
 * and paint the correct brand surface as the first WebView/window frame.
 *
 * Storage:
 *   SharedPreferences name: "algoinsight_prefs"
 *   Key:                    "app_theme"
 *   Value:                  "light" | "dark" | "system"
 */
@CapacitorPlugin(name = "ThemePrefs")
public class ThemePrefsPlugin extends Plugin {

    public static final String PREFS = "algoinsight_prefs";
    public static final String KEY_THEME = "app_theme";

    public static String readTheme(Context ctx) {
        SharedPreferences sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        return sp.getString(KEY_THEME, "system");
    }

    @PluginMethod
    public void set(PluginCall call) {
        String theme = call.getString("theme", "system");
        if (!"light".equals(theme) && !"dark".equals(theme) && !"system".equals(theme)) {
            theme = "system";
        }
        SharedPreferences sp = getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        // commit() is synchronous — guarantees the value is on disk before the
        // next cold start can read it. apply() could race with a fast app kill.
        sp.edit().putString(KEY_THEME, theme).commit();
        JSObject ret = new JSObject();
        ret.put("theme", theme);
        call.resolve(ret);
    }

    @PluginMethod
    public void get(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("theme", readTheme(getContext()));
        call.resolve(ret);
    }
}
