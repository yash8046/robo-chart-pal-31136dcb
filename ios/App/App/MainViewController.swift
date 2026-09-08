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
    override func viewDidLoad() {
        super.viewDidLoad()
        let style = ThemePrefsPlugin.resolvedStyle()
        if style != .unspecified { overrideUserInterfaceStyle = style }
        view.backgroundColor = ThemePrefsPlugin.backgroundColor(for: traitCollection)
        applyPersistedTheme()
    }

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(AppleBillingPlugin())
        bridge?.registerPluginInstance(NativeAdPlugin())
        bridge?.registerPluginInstance(AppOpenAdPlugin())
        bridge?.registerPluginInstance(StartupWatchdogPlugin())
        bridge?.registerPluginInstance(ThemePrefsPlugin())
        applyPersistedTheme()
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        applyPersistedTheme()
    }

    func applyPersistedTheme() {
        let style = ThemePrefsPlugin.resolvedStyle()
        overrideUserInterfaceStyle = style
        let color = ThemePrefsPlugin.backgroundColor(for: traitCollection)
        view.backgroundColor = color
        bridge?.webView?.isOpaque = false
        bridge?.webView?.backgroundColor = color
        view.window?.overrideUserInterfaceStyle = style
        view.window?.backgroundColor = color
        (UIApplication.shared.delegate as? AppDelegate)?.applyPersistedThemeToWindows()
    }

}
