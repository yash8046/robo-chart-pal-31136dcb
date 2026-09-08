import UIKit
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
 */
class MainViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(AppleBillingPlugin())
        bridge?.registerPluginInstance(NativeAdPlugin())
        bridge?.registerPluginInstance(AppOpenAdPlugin())
        bridge?.registerPluginInstance(StartupWatchdogPlugin())
        bridge?.registerPluginInstance(ThemePrefsPlugin())
    }

}
