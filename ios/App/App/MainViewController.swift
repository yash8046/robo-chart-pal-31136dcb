import UIKit
import WebKit
import Capacitor

/**
 * MainViewController
 *
 * Capacitor only auto-registers plugins that ship as Swift **packages**
 * (everything listed in `CapApp-SPM/Package.swift`). Plugins that live inside
 * the App target itself — AppleBilling, NativeAd, AppOpenAd, StartupTrace —
 * are NOT in that list, so the bridge never knew about them and every call
 * from JS failed with "… plugin is not implemented on ios".
 *
 * Registering them here (before the WebView loads) is the supported way to
 * expose app-target plugins to the bridge.
 *
 * Cold-start theme: we ONLY set this view controller's trait override and its
 * own background colour. The LaunchScreen storyboard that Capacitor's splash
 * plugin puts on top of this view controller uses the `LaunchBackground`
 * colorset, so the override makes that solid colour follow the app theme
 * (white for Light, black for Dark) instead of only the system appearance.
 *
 * We intentionally do NOT touch the window, the WKWebView, its background,
 * opacity or appearance — that is exactly what broke WebView rendering
 * previously and produced the blank page. Startup timing is unchanged.
 */
class MainViewController: CAPBridgeViewController {
    override func viewDidLoad() {
        super.viewDidLoad()
        applyStoredThemeToSelf()
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(applyStoredThemeToSelf),
            name: ThemePrefsPlugin.didChangeNotification,
            object: nil
        )
    }

    @objc private func applyStoredThemeToSelf() {
        overrideUserInterfaceStyle = ThemePrefsPlugin.resolvedStyle()
        view.backgroundColor = ThemePrefsPlugin.backgroundColor(for: traitCollection)
    }

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(AppleBillingPlugin())
        bridge?.registerPluginInstance(NativeAdPlugin())
        bridge?.registerPluginInstance(AppOpenAdPlugin())
        bridge?.registerPluginInstance(StartupWatchdogPlugin())
        bridge?.registerPluginInstance(ThemePrefsPlugin())
        bridge?.registerPluginInstance(ProxyNavigationGuardPlugin())
    }
}

/**
 * Stops a tapped link from opening Capacitor's internal request proxy as a page. The proxy fetches
 * any address and returns it under the app's own origin, so a page opened there could read the
 * sign-in session (GHSA-rvm3-566m-v7fv). Ordinary requests never pass through this check.
 * Remove once @capacitor/ios is 8.5.1 or newer.
 */
@objc(ProxyNavigationGuardPlugin)
public class ProxyNavigationGuardPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ProxyNavigationGuardPlugin"
    public let jsName = "ProxyNavigationGuard"
    public let pluginMethods: [CAPPluginMethod] = []

    override public func shouldOverrideLoad(_ navigationAction: WKNavigationAction) -> NSNumber? {
        guard let path = navigationAction.request.url?.path, path.contains("/_capacitor_http") else { return nil }
        return true
    }
}
