package com.algo.insight;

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
    @Override
    public void onCreate(Bundle savedInstanceState) {
        requestWindowFeature(Window.FEATURE_NO_TITLE);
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
