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
    // Day/Night brand surfaces. Resolved at runtime against the system UI
    // mode so the cold-start frame matches the user's device theme exactly.
    //  - DARK system  -> deep navy fintech surface (#111827)
    //  - LIGHT system -> cream surface (#F4F7FB)
    // Matches values/colors.xml + values-night/colors.xml splash_background.
    private static final int BRAND_BG_DARK  = Color.parseColor("#111827");
    private static final int BRAND_BG_LIGHT = Color.parseColor("#F4F7FB");

    private int resolveBrandBg() {
        int mode = getResources().getConfiguration().uiMode
            & Configuration.UI_MODE_NIGHT_MASK;
        return mode == Configuration.UI_MODE_NIGHT_YES ? BRAND_BG_DARK : BRAND_BG_LIGHT;
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        requestWindowFeature(Window.FEATURE_NO_TITLE);

        final int brandBg = resolveBrandBg();

        // Guarantee the very first frame of the Activity window is branded.
        // Picks the dark/light variant from the SYSTEM theme so the user
        // never sees a wrong-mode flash before the WebView paints.
        getWindow().setBackgroundDrawable(new ColorDrawable(brandBg));

        // Register custom plugins before super.onCreate
        registerPlugin(BillingPlugin.class);
        registerPlugin(AppOpenAdPlugin.class);
        registerPlugin(GoogleAuthPlugin.class);
        EdgeToEdge.enable(
            this,
            SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
            SystemBarStyle.dark(android.graphics.Color.TRANSPARENT)
        );
        super.onCreate(savedInstanceState);
        ActionBar actionBar = getSupportActionBar();
        if (actionBar != null) {
            actionBar.hide();
        }

        // Paint the WebView surface so the moment Capacitor attaches it to the
        // window hierarchy it shows brand color instead of the default white/black.
        WebView wv = getBridge().getWebView();
        if (wv != null) {
            wv.setBackgroundColor(BRAND_BG);
        }

        applySafeAreaInsetsToWebView();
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
