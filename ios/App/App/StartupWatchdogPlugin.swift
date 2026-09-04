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
        CAPPluginMethod(name: "contentReady", returnType: CAPPluginReturnPromise)
    ]

    private static let watchdogSeconds: TimeInterval = 8
    private static var bootedAt = CFAbsoluteTimeGetCurrent()

    private var contentIsReady = false
    private var didRecover = false

    override public func load() {
        StartupTraceLog.mark("Capacitor initialized")
        StartupTraceLog.mark("WebView created")

        DispatchQueue.main.asyncAfter(deadline: .now() + StartupWatchdogPlugin.watchdogSeconds) { [weak self] in
            guard let self = self, !self.contentIsReady, !self.didRecover else { return }
            self.didRecover = true
            StartupTraceLog.mark("App content NOT ready after \(Int(StartupWatchdogPlugin.watchdogSeconds))s — reloading WebView once")
            self.bridge?.webView?.reload()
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
