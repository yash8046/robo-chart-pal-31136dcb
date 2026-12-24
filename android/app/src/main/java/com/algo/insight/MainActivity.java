package com.algo.insight;

import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.os.Bundle;
import android.webkit.WebView;
import android.view.View;
import android.view.Window;
import androidx.activity.EdgeToEdge;
import androidx.activity.SystemBarStyle;
import androidx.appcompat.app.ActionBar;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    // Runtime-selected splash architecture:
    //   1. Read the user's last-selected app theme from SharedPreferences
    //      (written synchronously by ThemePrefsPlugin from JS).
    //   2. Resolve "light" and "dark" explicitly; only "system" consults the
    //      Android system setting.
    //   3. Apply the matching explicit launch theme BEFORE super.onCreate so
    //      Capacitor and the native splash handoff use the same brand surface.
    private static final int BRAND_BG_DARK  = Color.parseColor("#000000");
    private static final int BRAND_BG_LIGHT = Color.parseColor("#F4F7FB");

    private boolean shouldUseDarkTheme() {
        String stored = ThemePrefsPlugin.readTheme(this); // "light" | "dark" | "system"
        if ("dark".equals(stored)) return true;
        if ("light".equals(stored)) return false;
        int mode = getResources().getConfiguration().uiMode
            & Configuration.UI_MODE_NIGHT_MASK;
        return mode == Configuration.UI_MODE_NIGHT_YES;
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        final boolean useDarkTheme = shouldUseDarkTheme();
        final int brandBg = useDarkTheme ? BRAND_BG_DARK : BRAND_BG_LIGHT;

        setTheme(useDarkTheme
            ? R.style.Theme_AlgoInsight_Launch_Dark
            : R.style.Theme_AlgoInsight_Launch_Light);

        requestWindowFeature(Window.FEATURE_NO_TITLE);

        // Paint the very first frame of the Activity window with the resolved
        // brand surface so users never see a black/white system default flash.
        getWindow().setBackgroundDrawable(getDrawable(R.drawable.launch_background));

        // Register custom plugins before super.onCreate
        registerPlugin(BillingPlugin.class);
        registerPlugin(AppOpenAdPlugin.class);
        registerPlugin(NativeAdPlugin.class);
        registerPlugin(GoogleAuthPlugin.class);
        registerPlugin(ThemePrefsPlugin.class);
        registerPlugin(ProxyNavigationGuardPlugin.class);
        SystemBarStyle barStyle = useDarkTheme
            ? SystemBarStyle.dark(Color.TRANSPARENT)
            : SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT);
        EdgeToEdge.enable(this, barStyle, barStyle);
        super.onCreate(savedInstanceState);
        ActionBar actionBar = getSupportActionBar();
        if (actionBar != null) {
            actionBar.hide();
        }

        // Paint the WebView surface so the moment Capacitor attaches it to the
        // window hierarchy it shows brand color instead of the default white/black.
        WebView wv = getBridge().getWebView();
        if (wv != null) {
            wv.setBackgroundColor(brandBg);
            tuneWebViewForLowMemory(wv);
        }

        applySafeAreaInsetsToWebView();
    }

    /**
     * Smoothness + low-RAM tuning for the WebView. Enables disk caching of
     * JS/CSS chunks so route navigation feels instant on subsequent visits,
     * keeps DOM storage on (required by our localStorage hydration), and
     * disables overscroll glow which causes wasted GPU work on cheap GPUs.
     */
    private void tuneWebViewForLowMemory(WebView wv) {
        try {
            android.webkit.WebSettings s = wv.getSettings();
            s.setDomStorageEnabled(true);
            s.setDatabaseEnabled(true);
            s.setCacheMode(android.webkit.WebSettings.LOAD_DEFAULT);
            s.setLoadsImagesAutomatically(true);
            wv.setOverScrollMode(View.OVER_SCROLL_NEVER);
            // NOTE: do NOT call setLayerType(LAYER_TYPE_HARDWARE) on the WebView.
            // The WebView is already hardware accelerated and composites its own
            // tiles; forcing an extra full-screen offscreen layer makes the GPU
            // allocate + re-render a whole-window texture on every frame. On
            // Adreno devices that is a direct cause of "Unresponsive GPU",
            // libgsl.so SIGSEGV and libadreno_app_profiles.so SIGABRT.
            wv.setLayerType(View.LAYER_TYPE_NONE, null);
        } catch (Throwable ignored) {}
    }

    @Override
    public void onResume() {
        super.onResume();
        // Re-paint window + WebView surface with the current theme's brand color
        // on every resume. Prevents the Android WebView from briefly flashing
        // its default white clear-color when the app returns from background,
        // and also corrects stale colors if the user changed theme in-app
        // before backgrounding.
        final boolean useDarkTheme = shouldUseDarkTheme();
        final int brandBg = useDarkTheme ? BRAND_BG_DARK : BRAND_BG_LIGHT;
        getWindow().setBackgroundDrawable(new ColorDrawable(brandBg));
        try {
            WebView wv = getBridge().getWebView();
            if (wv != null) {
                wv.setBackgroundColor(brandBg);
            }
        } catch (Exception ignored) {}
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        final boolean useDarkTheme = shouldUseDarkTheme();
        final int brandBg = useDarkTheme ? BRAND_BG_DARK : BRAND_BG_LIGHT;
        getWindow().setBackgroundDrawable(new ColorDrawable(brandBg));
        try {
            WebView wv = getBridge().getWebView();
            if (wv != null) {
                wv.setBackgroundColor(brandBg);
            }
        } catch (Exception ignored) {}
    }

    /**
     * Forward OS memory-pressure signals to the WebView so it drops cached
     * image/tile memory without losing DOM state. Combined with the
     * AppOpenAdManager.releasePreloadedAd() called from the Application's
     * onTrimMemory, this keeps the renderer alive while backgrounded on
     * low-RAM devices and prevents the cold-restart flicker.
     */
    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        try {
            if (level >= TRIM_MEMORY_UI_HIDDEN) {
                WebView wv = getBridge().getWebView();
                if (wv != null) {
                    wv.freeMemory();
                }
            }
        } catch (Throwable ignored) {}
    }

    private void applySafeAreaInsetsToWebView() {
        WebView webView = getBridge().getWebView();
        View insetTarget = (View) webView.getParent();
        ViewCompat.setOnApplyWindowInsetsListener(insetTarget, (view, windowInsets) -> {
            Insets bars = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
            );
            float density = getResources().getDisplayMetrics().density;
            int top = Math.round(bars.top / density);
            int right = Math.round(bars.right / density);
            int bottom = Math.round(bars.bottom / density);
            int left = Math.round(bars.left / density);
            webView.evaluateJavascript(
                "document.documentElement.style.setProperty('--app-safe-area-inset-top','" + top + "px');" +
                "document.documentElement.style.setProperty('--app-safe-area-inset-right','" + right + "px');" +
                "document.documentElement.style.setProperty('--app-safe-area-inset-bottom','" + bottom + "px');" +
                "document.documentElement.style.setProperty('--app-safe-area-inset-left','" + left + "px');",
                null
            );
            return windowInsets;
        });
        ViewCompat.requestApplyInsets(insetTarget);
    }
}
