import Foundation
import UIKit
import Capacitor
import WebKit

/**
 * Deterministic cold-start instrumentation + a single bounded recovery.
 *
 * Problem being solved: on the FIRST cold launch the WebView occasionally
 * finished navigation with no rendered content (blank screen); a manual reload
 * always fixed it. That is the classic WKWebView cold-start race — the process
 * pool/renderer is spun up while the native side is still initialising, and the
 * first navigation can commit without ever painting.
 *
 * Strategy (NOT an arbitrary delay):
 *  1. Log every startup phase with a timestamp so the ordering is observable.
 *  2. JS calls `contentReady()` as soon as React has painted.
 *  3. If — and only if — that signal never arrives within the watchdog window,
 *     reload the WebView exactly ONCE. Normal launches never hit this path.
 *
 * The watchdog can never keep the user waiting: it is a recovery, not a gate.
 */
@objc(StartupWatchdogPlugin)
public class StartupWatchdogPlugin: CAPPlugin, CAPBridgedPlugin, WKNavigationDelegate {

    public let identifier = "StartupWatchdogPlugin"
    public let jsName = "StartupTrace"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "mark", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "contentReady", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "googleSignInConfigured", returnType: CAPPluginReturnPromise)
    ]

    /**
     * Reports whether the NATIVE Google sign-in prerequisites are present.
     *
     * Calling GoogleSignIn / FirebaseAuthentication without a matching
     * GoogleService-Info.plist and reversed-client-id URL scheme raises an Objective-C
     * exception, which is an immediate, uncatchable crash — JS try/catch cannot
     * save it. So JS asks first and shows a configuration error when invalid.
     */
    @objc func googleSignInConfigured(_ call: CAPPluginCall) {
        let plistUrl = Bundle.main.url(forResource: "GoogleService-Info", withExtension: "plist")
        let googleConfig = plistUrl.flatMap { NSDictionary(contentsOf: $0) }
        let configuredBundleId = googleConfig?["BUNDLE_ID"] as? String
        let clientId = googleConfig?["CLIENT_ID"] as? String
        let reversedClientId = googleConfig?["REVERSED_CLIENT_ID"] as? String
        let hasPlist = plistUrl != nil
        let bundleIdMatches = configuredBundleId == Bundle.main.bundleIdentifier
        let hasClientId = clientId?.hasSuffix(".apps.googleusercontent.com") == true
        let schemes = (Bundle.main.object(forInfoDictionaryKey: "CFBundleURLTypes") as? [[String: Any]] ?? [])
            .flatMap { ($0["CFBundleURLSchemes"] as? [String]) ?? [] }
        let hasMatchingUrlScheme = reversedClientId.map { schemes.contains($0) } ?? false
        call.resolve([
            "configured": hasPlist && bundleIdMatches && hasClientId && hasMatchingUrlScheme,
            "hasPlist": hasPlist,
            "bundleIdMatches": bundleIdMatches,
            "hasClientId": hasClientId,
            "hasMatchingUrlScheme": hasMatchingUrlScheme
        ])
    }

    private static let watchdogSeconds: TimeInterval = 5
    private static let secondChanceSeconds: TimeInterval = 5
    private static var bootedAt = CFAbsoluteTimeGetCurrent()

    private var contentIsReady = false
    private var recoveryAttempts = 0

    override public func load() {
        StartupTraceLog.mark("Capacitor initialized")
        StartupTraceLog.mark("WebView created")

        DispatchQueue.main.asyncAfter(deadline: .now() + StartupWatchdogPlugin.watchdogSeconds) { [weak self] in
            self?.recoverIfBlank()
        }
    }

    /// Bounded blank-screen recovery: reload once, and if the WebView still
    /// never signals a paint, re-navigate to the bundled start URL (which also
    /// rebuilds a renderer that died during the cold-start race).
    private func recoverIfBlank() {
        guard !contentIsReady, recoveryAttempts < 2 else { return }
        recoveryAttempts += 1
        StartupTraceLog.mark("App content NOT ready — recovery attempt \(recoveryAttempts)")

        if recoveryAttempts == 1 {
            bridge?.webView?.reload()
        } else if let url = bridge?.config.serverURL ?? URL(string: "capacitor://localhost") {
            bridge?.webView?.load(URLRequest(url: url))
        }

        DispatchQueue.main.asyncAfter(deadline: .now() + StartupWatchdogPlugin.secondChanceSeconds) { [weak self] in
            self?.recoverIfBlank()
        }
    }

    @objc func mark(_ call: CAPPluginCall) {
        StartupTraceLog.mark(call.getString("event") ?? "js.unknown")
        call.resolve()
    }

    @objc func contentReady(_ call: CAPPluginCall) {
        if !contentIsReady {
            contentIsReady = true
            StartupTraceLog.mark("App content ready")
        }
        call.resolve()
    }
}

/// Shared timestamped startup logger — grep Xcode's console for `[Startup]`.
public enum StartupTraceLog {
    private static let start = CFAbsoluteTimeGetCurrent()
    public static func mark(_ event: String) {
        let ms = Int((CFAbsoluteTimeGetCurrent() - start) * 1000)
        NSLog("[Startup] +%dms %@", ms, event)
    }
}
