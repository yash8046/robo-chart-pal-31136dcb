package com.algo.insight;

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
    // Brand neutral fintech surface. MUST match colors.xml splash_background,
    // capacitor.config backgroundColor, and the JS splash first frame.
    private static final int BRAND_BG = Color.parseColor("#111827");

    @Override
    public void onCreate(Bundle savedInstanceState) {
        requestWindowFeature(Window.FEATURE_NO_TITLE);

        // Guarantee the very first frame of the Activity window is branded.
        // Even if a theme attribute is dropped by a vendor ROM, this paints
        // the window surface to BRAND_BG before any view is inflated — fully
        // eliminates the black cold-start frame on Android 12/13/14.
        getWindow().setBackgroundDrawable(new ColorDrawable(BRAND_BG));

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
