package com.algo.insight;

import android.net.Uri;

import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Stops a tapped link from opening Capacitor's internal request proxy as a page. The proxy fetches
 * any address and returns it under the app's own origin, so a page opened there could read the
 * sign-in session (GHSA-rvm3-566m-v7fv). Ordinary requests never pass through this check.
 * Remove once @capacitor/android is 8.5.1 or newer.
 */
@CapacitorPlugin(name = "ProxyNavigationGuard")
public class ProxyNavigationGuardPlugin extends Plugin {
    @Override
    public Boolean shouldOverrideLoad(Uri url) {
        String path = url.getPath();
        return path != null && path.contains("/_capacitor_http") ? Boolean.TRUE : null;
    }
}
