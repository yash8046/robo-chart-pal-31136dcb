import Foundation
import UIKit
import Capacitor
import GoogleMobileAds

/**
 * iOS App Open Ad — behavioural mirror of Android's `AppOpenAdManager` +
 * `AppOpenAdPlugin`, exposing the SAME JS API so `src/lib/adService.ts`
 * needs no platform-specific branches:
 *
 *   preloadAd() / showAdIfAvailable() / setAdFree() / setSuppressed() / setAutoShow()
 *
 * Design rules (identical to Android):
 *  - Never request an ad before `AdsBootstrap` reports SDK readiness.
 *  - Never block app content: every method resolves, ads only ever *overlay*.
 *  - Ads expire after 4h; loads occur only at eligible foreground opportunities.
 *  - Resume auto-show is opt-in from JS and is suppressed while another
 *    fullscreen ad / modal is on screen.
 */
@objc(AppOpenAdPlugin)
public class AppOpenAdPlugin: CAPPlugin, CAPBridgedPlugin, FullScreenContentDelegate {

    public let identifier = "AppOpenAdPlugin"
    public let jsName = "AppOpenAd"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "preloadAd", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showAdIfAvailable", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setAdFree", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setSuppressed", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setAutoShow", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setSignedIn", returnType: CAPPluginReturnPromise)
    ]

    /// Google's official iOS App Open TEST unit. Overridden from JS with the
    /// production unit via `preloadAd({ adUnitId })`.
    private static let defaultAdUnitId = "ca-app-pub-3940256099942544/5575463023"
    private static let expirationSeconds: TimeInterval = 4 * 60 * 60
    private static let minIntervalSeconds: TimeInterval = 60

    private var adUnitId = AppOpenAdPlugin.defaultAdUnitId
    private var appOpenAd: AppOpenAd?
    private var loadedAt: Date?
    private var nextLoadAllowedAt = Date.distantPast
    private var isLoading = false
    private var isShowing = false
    private var adFree = false
    /// Persisted "signed in + sign-up finished". Default false: never an ad before login.
    private static let signedInKey = "algo_ads_signed_in"
    private var signedIn = UserDefaults.standard.bool(forKey: AppOpenAdPlugin.signedInKey)
    private var suppressed = false
    private var autoShowStartup = false
    private var autoShowResume = false
    private var lastShownAt: Date?
    private var didHandleColdStart = false

    override public func load() {
        AdsBootstrap.shared.start()
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(appDidBecomeActive),
            name: UIApplication.didBecomeActiveNotification,
            object: nil
        )
    }

    // MARK: - JS API

    @objc func preloadAd(_ call: CAPPluginCall) {
        if let unit = call.getString("adUnitId"), !unit.isEmpty { adUnitId = unit }
        loadAd()
        call.resolve(["loaded": appOpenAd != nil])
    }

    @objc func showAdIfAvailable(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve(["shown": self.showIfPossible()])
        }
    }

    @objc func setAdFree(_ call: CAPPluginCall) {
        adFree = call.getBool("adFree") ?? false
        if adFree { appOpenAd = nil }
        call.resolve(["adFree": adFree])
    }

    @objc func setSignedIn(_ call: CAPPluginCall) {
        signedIn = call.getBool("signedIn") ?? false
        UserDefaults.standard.set(signedIn, forKey: AppOpenAdPlugin.signedInKey)
        if !signedIn { appOpenAd = nil }
        call.resolve(["signedIn": signedIn])
    }

    @objc func setSuppressed(_ call: CAPPluginCall) {
        suppressed = call.getBool("suppressed") ?? false
        call.resolve(["suppressed": suppressed])
    }

    @objc func setAutoShow(_ call: CAPPluginCall) {
        autoShowStartup = call.getBool("startup") ?? false
        autoShowResume = call.getBool("resume") ?? false
        if !autoShowStartup && !autoShowResume { appOpenAd = nil }
        call.resolve(["startup": autoShowStartup, "resume": autoShowResume])
    }

    // MARK: - Loading

    private var isAdValid: Bool {
        guard appOpenAd != nil, let at = loadedAt else { return false }
        return Date().timeIntervalSince(at) < AppOpenAdPlugin.expirationSeconds
    }

    private func loadAd() {
        if adFree || !signedIn || suppressed || isShowing || isLoading || isAdValid { return }
        guard autoShowStartup || autoShowResume,
              UIApplication.shared.applicationState == .active,
              Date() >= nextLoadAllowedAt else { return }
        isLoading = true
        NSLog("[iOS App Open Ad] load started (unit %@)", adUnitId)
        // Requesting before SDK init is the #1 cause of silent no-fill.
        AdsBootstrap.shared.whenReady { [weak self] _, _ in
            guard let self = self else { return }
            guard !self.adFree, self.signedIn, !self.suppressed,
                  self.autoShowStartup || self.autoShowResume,
                  UIApplication.shared.applicationState == .active else {
                self.isLoading = false
                return
            }
            AppOpenAd.load(with: self.adUnitId, request: Request()) { ad, error in
                self.isLoading = false
                if let error = error {
                    NSLog("[iOS App Open Ad] load failed: %@", error.localizedDescription)
                    self.appOpenAd = nil
                    self.nextLoadAllowedAt = Date().addingTimeInterval(60)
                    return
                }
                self.appOpenAd = ad
                self.loadedAt = Date()
                self.nextLoadAllowedAt = .distantPast
                ad?.fullScreenContentDelegate = self
                NSLog("[Startup] App Open Ad ready")
                NSLog("[iOS App Open Ad] loaded")
            }
        }
    }

    // MARK: - Showing

    @discardableResult
    private func showIfPossible() -> Bool {
        if adFree || !signedIn || suppressed || isShowing { return false }
        if let last = lastShownAt, Date().timeIntervalSince(last) < AppOpenAdPlugin.minIntervalSeconds { return false }
        guard isAdValid, let ad = appOpenAd else {
            NSLog("[iOS App Open Ad] not available — reloading")
            loadAd()
            return false
        }
        guard let vc = topViewController() else { return false }
        isShowing = true
        lastShownAt = Date()
        NSLog("[iOS App Open Ad] presenting")
        ad.present(from: vc)
        return true
    }

    @objc private func appDidBecomeActive() {
        if !didHandleColdStart {
            didHandleColdStart = true
            // Cold start: only preload here. The startup show is driven by JS
            // (`showStartupAd`) so it can respect the remote ad config, exactly
            // like Android's config-gated auto-show.
            loadAd()
            if autoShowStartup { DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { self.showIfPossible() } }
            return
        }
        guard autoShowResume else { loadAd(); return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { self.showIfPossible() }
    }

    private func topViewController() -> UIViewController? {
        let scene = UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .first { $0.activationState == .foregroundActive }
        var root = (scene?.windows.first { $0.isKeyWindow } ?? scene?.windows.first)?.rootViewController
        while let presented = root?.presentedViewController { root = presented }
        return root
    }

    // MARK: - FullScreenContentDelegate

    public func adDidDismissFullScreenContent(_ ad: FullScreenPresentingAd) {
        NSLog("[iOS App Open Ad] dismissed")
        isShowing = false
        appOpenAd = nil
    }

    public func ad(_ ad: FullScreenPresentingAd, didFailToPresentFullScreenContentWithError error: Error) {
        NSLog("[iOS App Open Ad] present failed: %@", error.localizedDescription)
        isShowing = false
        appOpenAd = nil
        nextLoadAllowedAt = Date().addingTimeInterval(60)
    }

    public func adDidRecordImpression(_ ad: FullScreenPresentingAd) {
        NSLog("[iOS App Open Ad] displayed")
    }
}
