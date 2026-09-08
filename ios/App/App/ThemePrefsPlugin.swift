import UIKit
import Capacitor

/**
 * Persists the user's app theme outside WKWebView storage so native iOS can
 * paint the first app-owned frame before JavaScript starts.
 */
@objc(ThemePrefsPlugin)
public class ThemePrefsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ThemePrefsPlugin"
    public let jsName = "ThemePrefs"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "get", returnType: CAPPluginReturnPromise)
    ]

    private static let key = "app_theme"

    public static func readTheme() -> String {
        let value = UserDefaults.standard.string(forKey: key) ?? "system"
        return ["light", "dark", "system"].contains(value) ? value : "system"
    }

    public static func resolvedStyle() -> UIUserInterfaceStyle {
        switch readTheme() {
        case "light": return .light
        case "dark": return .dark
        default: return .unspecified
        }
    }

    public static func backgroundColor(for traits: UITraitCollection) -> UIColor {
        let style = resolvedStyle()
        let dark = style == .dark || (style == .unspecified && traits.userInterfaceStyle == .dark)
        return dark ? .black : UIColor(red: 244 / 255, green: 247 / 255, blue: 251 / 255, alpha: 1)
    }

    @objc func set(_ call: CAPPluginCall) {
        let requested = call.getString("theme") ?? "system"
        let theme = ["light", "dark", "system"].contains(requested) ? requested : "system"
        UserDefaults.standard.set(theme, forKey: Self.key)
        UserDefaults.standard.synchronize()

        DispatchQueue.main.async { [weak self] in
            guard let controller = self?.bridge?.viewController as? MainViewController else { return }
            controller.applyPersistedTheme()
        }
        call.resolve(["theme": theme])
    }

    @objc func get(_ call: CAPPluginCall) {
        call.resolve(["theme": Self.readTheme()])
    }
}