import Foundation
import UIKit
import AppTrackingTransparency
import GoogleMobileAds
import FBAudienceNetwork

/**
 * Single, shared Google Mobile Ads initialisation point for iOS.
 *
 * Mirrors Android's `AdsInitializer` (one init, everyone waits on the same
 * completion) so no ad surface can ever request an ad before the SDK is ready.
 *
 * Guarantees:
 *  - `start()` is idempotent and never blocks the caller.
 *  - `whenReady` callbacks always fire, even if the SDK never completes: a
 *    bounded 8s fallback resolves them so the WebView / JS is never stuck.
 */
@objc public final class AdsBootstrap: NSObject {

    @objc public static let shared = AdsBootstrap()

    private let lock = NSLock()
    private var started = false
    private var ready = false
    private var startedAt: CFAbsoluteTime = 0
    private var initMs: Int = -1
    private var waiters: [(Bool, Int) -> Void] = []

    /// Bounded fallback ONLY. Ads never gate app content; this simply releases
    /// JS callers that asked to wait for SDK readiness.
    private let readinessFallbackSeconds: TimeInterval = 8

    @objc public var isReady: Bool { lock.lock(); defer { lock.unlock() }; return ready }
    @objc public var initialisationMs: Int { lock.lock(); defer { lock.unlock() }; return initMs }

    @objc public func start() {
        lock.lock()
        if started { lock.unlock(); return }
        started = true
        startedAt = CFAbsoluteTimeGetCurrent()
        lock.unlock()

        // App Review (2.1 / 5.1.2): the ATT prompt must be answered BEFORE the ads
        // SDK starts, because starting it can already read the IDFA.
        DispatchQueue.main.async { self.requestTrackingThenStart() }
    }

    /// iOS only presents the ATT prompt while the app is active; asking earlier
    /// silently returns `notDetermined`, so wait for activation first.
    private func requestTrackingThenStart() {
        guard ATTrackingManager.trackingAuthorizationStatus == .notDetermined else {
            startSdk()
            return
        }
        if UIApplication.shared.applicationState == .active {
            presentTrackingPrompt()
            return
        }
        var observer: NSObjectProtocol?
        observer = NotificationCenter.default.addObserver(
            forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main
        ) { [weak self] _ in
            if let token = observer { NotificationCenter.default.removeObserver(token) }
            observer = nil
            self?.presentTrackingPrompt()
        }
    }

    private func presentTrackingPrompt() {
        // Short delay: a request made in the same turn as activation can be dropped.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) {
            ATTrackingManager.requestTrackingAuthorization { _ in self.startSdk() }
        }
    }

    private func startSdk() {
        DispatchQueue.main.async {
            NSLog("[Startup] AdMob initialization started")
            // Meta (AdMob bidding partner) must know the ATT answer before the ads
            // SDK starts. From iOS 17 it reads the answer from the system itself.
            if #unavailable(iOS 17.0) {
                FBAdSettings.setAdvertiserTrackingEnabled(
                    ATTrackingManager.trackingAuthorizationStatus == .authorized)
            }
            MobileAds.shared.start { _ in self.markReady(reason: "sdk") }
            // Bounded readiness fallback; ads never block app content.
            DispatchQueue.main.asyncAfter(deadline: .now() + self.readinessFallbackSeconds) {
                if !self.isReady { self.markReady(reason: "timeout-fallback") }
            }
        }
    }

    private func markReady(reason: String) {
        var pending: [(Bool, Int) -> Void] = []
        lock.lock()
        if ready { lock.unlock(); return }
        ready = true
        initMs = Int((CFAbsoluteTimeGetCurrent() - startedAt) * 1000)
        pending = waiters
        waiters = []
        let ms = initMs
        lock.unlock()

        NSLog("[iOS AdMob] SDK initialized (%@) in %dms", reason, ms)
        NSLog("[Startup] AdMob initialized")
        pending.forEach { $0(true, ms) }
    }

    /// Calls back on the main queue once the SDK is ready (or the fallback fired).
    @objc public func whenReady(_ callback: @escaping (Bool, Int) -> Void) {
        start()
        lock.lock()
        if ready {
            let ms = initMs
            lock.unlock()
            DispatchQueue.main.async { callback(true, ms) }
            return
        }
        waiters.append { ok, ms in DispatchQueue.main.async { callback(ok, ms) } }
        lock.unlock()
    }
}
