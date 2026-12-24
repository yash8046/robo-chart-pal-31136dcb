import Foundation
import UIKit
import Capacitor
import GoogleMobileAds

/**
 * iOS AdMob Native Ad overlay — behavioural mirror of Android's
 * `NativeAdPlugin` / `NativeAdManager`.
 *
 * The JS side (`src/lib/nativeAdService.ts`) renders an invisible placeholder
 * in the WebView and reports its CSS rect; this plugin attaches a real
 * `NativeAdView` on top of the WebView at that rect (points == CSS px on iOS,
 * so no density conversion is needed, unlike Android).
 *
 * Same JS API as Android:
 *   preloadNative / loadNative / showNative / updateRect / setHidden /
 *   destroyNative / whenAdsReady / getDiagnostics
 *
 * Every failure path is logged and reported — nothing fails silently.
 */
@objc(NativeAdPlugin)
public class NativeAdPlugin: CAPPlugin, CAPBridgedPlugin {

    public let identifier = "NativeAdPlugin"
    public let jsName = "NativeAd"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "preloadNative", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "loadNative", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showNative", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "updateRect", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setHidden", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "destroyNative", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "whenAdsReady", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getDiagnostics", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "loadBanner", returnType: CAPPluginReturnPromise)
    ]

    private final class Slot {
        let token: String
        let nativeAd: NativeAd
        var view: AlgoNativeAdView?
        init(token: String, nativeAd: NativeAd) { self.token = token; self.nativeAd = nativeAd }
    }

    /// Anchored adaptive banner slot — same positioning/clipping contract as a
    /// native ad slot, so JS drives both through showNative/updateRect/destroy.
    private final class BannerSlot {
        let banner: BannerView
        let host: AlgoAdClipHost
        var delegate: BannerLoadDelegate?
        init(banner: BannerView) {
            self.banner = banner
            self.host = AlgoAdClipHost(content: banner)
        }
    }

    private var banners: [String: BannerSlot] = [:]
    private var bannerSeq = 0
    private var slots: [String: Slot] = [:]
    private var loaders: [String: AdLoader] = [:]
    private var loaderDelegates: [String: LoaderDelegate] = [:]
    private var preloaded: [String: NativeAd] = [:]   // placement -> ad
    private var positionUpdates = 0
    private var requestCount = 0
    private var loadedCount = 0
    private var failedCount = 0

    override public func load() {
        AdsBootstrap.shared.start()
    }

    // MARK: - JS API

    @objc func whenAdsReady(_ call: CAPPluginCall) {
        AdsBootstrap.shared.whenReady { ready, ms in
            call.resolve(["ready": ready, "initMs": ms])
        }
    }

    @objc func getDiagnostics(_ call: CAPPluginCall) {
        call.resolve([
            "sdkReady": AdsBootstrap.shared.isReady,
            "initMs": AdsBootstrap.shared.initialisationMs,
            "nativeAdPositionUpdateCount": positionUpdates,
            "liveAds": slots.count,
            "preloadedAds": preloaded.count,
            "requested": requestCount,
            "loaded": loadedCount,
            "failed": failedCount
        ])
    }

    @objc func preloadNative(_ call: CAPPluginCall) {
        let placement = call.getString("placement") ?? "default"
        let unit = resolveUnit(call)
        if preloaded[placement] != nil { call.resolve(); return }
        requestAd(unit: unit, placement: placement) { [weak self] ad, _ in
            if let ad = ad { self?.preloaded[placement] = ad }
            call.resolve()
        }
    }

    @objc func loadNative(_ call: CAPPluginCall) {
        let placement = call.getString("placement") ?? "default"
        let unit = resolveUnit(call)

        if let ad = preloaded.removeValue(forKey: placement) {
            let token = self.register(ad)
            call.resolve(["loaded": true, "token": token])
            return
        }

        requestAd(unit: unit, placement: placement) { [weak self] ad, error in
            guard let self = self else { call.resolve(["loaded": false, "reason": "plugin released"]); return }
            guard let ad = ad else {
                call.resolve(["loaded": false, "reason": error ?? "no fill"])
                return
            }
            call.resolve(["loaded": true, "token": self.register(ad)])
        }
    }

    /// Google's official anchored ADAPTIVE banner (never a stretched fixed
    /// size). Resolves with the real adaptive height so the WebView reserves
    /// exactly the right space before the ad paints.
    @objc func loadBanner(_ call: CAPPluginCall) {
        let placement = call.getString("placement") ?? "default"
        let widthDp = call.getDouble("widthDp") ?? 320
        let unit = resolveBannerUnit(call)
        AdsBootstrap.shared.whenReady { [weak self] _, _ in
            guard let self = self else { call.resolve(["loaded": false, "reason": "released"]); return }
            DispatchQueue.main.async {
                guard let root = self.bridge?.viewController else {
                    call.resolve(["loaded": false, "reason": "no root view controller"]); return
                }
                let size = currentOrientationAnchoredAdaptiveBanner(width: CGFloat(max(1, widthDp)))
                let banner = BannerView(adSize: size)
                banner.adUnitID = unit
                banner.rootViewController = root
                banner.backgroundColor = .clear
                self.bannerSeq += 1
                let token = "ba_\(self.bannerSeq)"
                let slot = BannerSlot(banner: banner)
                let delegate = BannerLoadDelegate(
                    onLoaded: { [weak self] in
                        self?.banners[token] = slot
                        self?.notifyListeners("bannerAdLoaded", data: ["placement": placement])
                        call.resolve([
                            "loaded": true,
                            "token": token,
                            "heightDp": Double(size.size.height)
                        ])
                    },
                    onFailed: { [weak self] reason in
                        self?.notifyListeners("bannerAdFailed", data: ["placement": placement, "reason": reason])
                        call.resolve(["loaded": false, "reason": reason])
                    }
                )
                slot.delegate = delegate
                banner.delegate = delegate
                banner.load(Request())
            }
        }
    }

    @objc func showNative(_ call: CAPPluginCall) {
        if let token = call.getString("token"), let banner = banners[token] {
            let layout = layout(from: call)
            DispatchQueue.main.async {
                guard let container = self.webView?.superview else {
                    call.resolve(["shown": false]); return
                }
                banner.host.apply(fullFrame: layout.frame, visible: layout.visible, exclusions: layout.exclusions)
                container.addSubview(banner.host)
                call.resolve(["shown": true])
            }
            return
        }
        guard let token = call.getString("token"), let slot = slots[token] else {
            call.resolve(["shown": false]); return
        }
        let layout = layout(from: call)
        let theme = call.getString("theme") ?? "dark"
        DispatchQueue.main.async {
            guard let container = self.webView?.superview else {
                NSLog("[iOS Native Ad] cannot attach — no WebView container")
                call.resolve(["shown": false]); return
            }
            let adView = AlgoNativeAdView(nativeAd: slot.nativeAd, dark: theme == "dark")
            self.apply(layout, to: adView)
            container.addSubview(adView)
            slot.view = adView
            NSLog("[iOS Native Ad] view attached at %@", NSCoder.string(for: layout.frame))
            NSLog("[iOS Native Ad] displayed")
            self.notifyListeners("nativeAdShown", data: ["placement": call.getString("placement") ?? ""])
            call.resolve(["shown": true])
        }
    }

    @objc func updateRect(_ call: CAPPluginCall) {
        guard let token = call.getString("token") else { call.resolve(); return }
        let layout = layout(from: call)
        positionUpdates += 1
        if let banner = banners[token] {
            DispatchQueue.main.async {
                banner.host.apply(fullFrame: layout.frame, visible: layout.visible, exclusions: layout.exclusions)
                call.resolve()
            }
            return
        }
        guard let slot = slots[token] else { call.resolve(); return }
        DispatchQueue.main.async {
            self.apply(layout, to: slot.view)
            call.resolve()
        }
    }

    @objc func setHidden(_ call: CAPPluginCall) {
        let hidden = call.getBool("hidden") ?? false
        let token = call.getString("token")
        DispatchQueue.main.async {
            if let token = token {
                self.slots[token]?.view?.isHidden = hidden
                self.banners[token]?.host.isHidden = hidden
            } else {
                self.slots.values.forEach { $0.view?.isHidden = hidden }
                self.banners.values.forEach { $0.host.isHidden = hidden }
            }
            call.resolve()
        }
    }

    @objc func destroyNative(_ call: CAPPluginCall) {
        guard let token = call.getString("token") else { call.resolve(); return }
        let slot = slots.removeValue(forKey: token)
        let banner = banners.removeValue(forKey: token)
        DispatchQueue.main.async {
            slot?.view?.removeFromSuperview()
            banner?.host.removeFromSuperview()
            call.resolve()
        }
    }

    // MARK: - Internals

    /// Native units: test unit in DEBUG builds only. JS always sends both ids, so
    /// release builds must ignore `testAdUnitId` or they ship "Test Ad" units.
    private func resolveUnit(_ call: CAPPluginCall) -> String {
        #if DEBUG
        if let test = call.getString("testAdUnitId"), !test.isEmpty { return test }
        #endif
        return call.getString("adUnitId") ?? "ca-app-pub-3940256099942544/3986624511"
    }

    /// Banner units: Google's test unit in DEBUG builds, the configured
    /// production unit in release — the choice is made natively, never by JS.
    private func resolveBannerUnit(_ call: CAPPluginCall) -> String {
        #if DEBUG
        if let test = call.getString("testAdUnitId"), !test.isEmpty { return test }
        return "ca-app-pub-3940256099942544/2934735716"
        #else
        return call.getString("adUnitId") ?? "ca-app-pub-3940256099942544/2934735716"
        #endif
    }

    final class BannerLoadDelegate: NSObject, BannerViewDelegate {
        private let onLoaded: () -> Void
        private let onFailed: (String) -> Void
        private var settled = false
        init(onLoaded: @escaping () -> Void, onFailed: @escaping (String) -> Void) {
            self.onLoaded = onLoaded; self.onFailed = onFailed
        }
        func bannerViewDidReceiveAd(_ bannerView: BannerView) {
            guard !settled else { return }; settled = true; onLoaded()
        }
        func bannerView(_ bannerView: BannerView, didFailToReceiveAdWithError error: Error) {
            guard !settled else { return }; settled = true; onFailed(error.localizedDescription)
        }
    }

    private func register(_ ad: NativeAd) -> String {
        let token = UUID().uuidString
        slots[token] = Slot(token: token, nativeAd: ad)
        return token
    }

    private struct NativeAdLayout {
        /// Full, never-compressed ad frame in container coordinates.
        let frame: CGRect
        /// Visible window the ad may paint into (host clip view frame).
        let visible: CGRect
        /// Rounded cut-outs relative to `frame` (floating WebView chrome).
        let exclusions: [AlgoAdExclusion]
    }

    /// JS reports CSS-viewport coordinates relative to the WebView. The ad view
    /// itself always keeps its full, stable size — resizing it to a clipped
    /// scroll intersection compresses MediaView and can move registered assets
    /// beyond GADNativeAdView. Instead the host clip view shrinks, so a
    /// partially scrolled ad stays visible while never covering safe zones.
    private func layout(from call: CAPPluginCall) -> NativeAdLayout {
        let x = call.getDouble("x") ?? 0
        let y = call.getDouble("y") ?? 0
        let w = call.getDouble("width") ?? 0
        let h = call.getDouble("height") ?? 0
        let clipTop = call.getDouble("clipTop") ?? 0
        let clipBottom = call.getDouble("clipBottom") ?? 0

        var exclusions: [AlgoAdExclusion] = []
        if let raw = call.getArray("exclusions") as? [[String: Any]] {
            for e in raw {
                let l = (e["left"] as? NSNumber)?.doubleValue ?? 0
                let t = (e["top"] as? NSNumber)?.doubleValue ?? 0
                let r = (e["right"] as? NSNumber)?.doubleValue ?? 0
                let b = (e["bottom"] as? NSNumber)?.doubleValue ?? 0
                let radius = (e["radius"] as? NSNumber)?.doubleValue ?? 0
                if r <= l || b <= t { continue }
                exclusions.append(
                    AlgoAdExclusion(
                        rect: CGRect(x: l, y: t, width: r - l, height: b - t),
                        radius: CGFloat(radius)
                    )
                )
            }
        }

        var frame = CGRect(x: x, y: y, width: w, height: h)
        guard let webView = self.webView, let container = webView.superview else {
            return NativeAdLayout(frame: frame, visible: frame, exclusions: exclusions)
        }
        let origin = webView.convert(CGPoint.zero, to: container)
        frame = frame.offsetBy(dx: origin.x, dy: origin.y)

        // Visible window: the ad frame minus JS-reported safe zones, clamped to
        // the WebView's safe area (notch / Dynamic Island) and bounds.
        var top = frame.minY + clipTop
        var bottom = frame.maxY - clipBottom
        top = max(top, origin.y + webView.safeAreaInsets.top)
        bottom = min(bottom, origin.y + webView.bounds.height)
        let left = max(frame.minX, origin.x)
        let right = min(frame.maxX, origin.x + webView.bounds.width)

        let visible = CGRect(
            x: left,
            y: top,
            width: max(0, right - left),
            height: max(0, bottom - top)
        )
        return NativeAdLayout(frame: frame, visible: visible, exclusions: exclusions)
    }

    private func apply(_ layout: NativeAdLayout, to view: AlgoNativeAdView?) {
        guard let view = view else { return }
        view.apply(fullFrame: layout.frame, visible: layout.visible, exclusions: layout.exclusions)
    }

    private func requestAd(unit: String, placement: String, completion: @escaping (NativeAd?, String?) -> Void) {
        requestCount += 1
        NSLog("[iOS Native Ad] request started (placement %@, unit %@)", placement, unit)
        notifyListeners("nativeAdRequested", data: ["placement": placement])

        AdsBootstrap.shared.whenReady { [weak self] _, _ in
            guard let self = self else { completion(nil, "released"); return }
            guard let root = self.bridge?.viewController else {
                completion(nil, "no root view controller"); return
            }
            let key = UUID().uuidString
            let delegate = LoaderDelegate(
                onLoaded: { [weak self] ad in
                    self?.loadedCount += 1
                    NSLog("[iOS Native Ad] request succeeded (placement %@)", placement)
                    self?.notifyListeners("nativeAdLoaded", data: ["placement": placement])
                    self?.loaders.removeValue(forKey: key)
                    self?.loaderDelegates.removeValue(forKey: key)
                    completion(ad, nil)
                },
                onFailed: { [weak self] message in
                    self?.failedCount += 1
                    NSLog("[iOS Native Ad] request failed: %@", message)
                    self?.notifyListeners("nativeAdFailed", data: ["placement": placement, "reason": message])
                    self?.loaders.removeValue(forKey: key)
                    self?.loaderDelegates.removeValue(forKey: key)
                    completion(nil, message)
                }
            )
            let loader = AdLoader(adUnitID: unit, rootViewController: root, adTypes: [.native], options: nil)
            loader.delegate = delegate
            self.loaders[key] = loader
            self.loaderDelegates[key] = delegate
            loader.load(Request())
        }
    }

    private final class LoaderDelegate: NSObject, NativeAdLoaderDelegate {
        private let onLoaded: (NativeAd) -> Void
        private let onFailed: (String) -> Void
        init(onLoaded: @escaping (NativeAd) -> Void, onFailed: @escaping (String) -> Void) {
            self.onLoaded = onLoaded; self.onFailed = onFailed
        }
        func adLoader(_ adLoader: AdLoader, didReceive nativeAd: NativeAd) { onLoaded(nativeAd) }
        func adLoader(_ adLoader: AdLoader, didFailToReceiveAdWithError error: Error) {
            onFailed(error.localizedDescription)
        }
    }
}

/// Programmatic native-ad layout mirroring `res/layout/native_ad_view.xml`
/// (icon + headline + body + media + CTA) on a transparent surface so the
/// WebView theme shows through, with theme-aware text colours.
final class AlgoNativeAdView: UIView {

    private let adView = NativeAdView()
    private var adTop: NSLayoutConstraint!
    private var adLeading: NSLayoutConstraint!
    private var adWidth: NSLayoutConstraint!
    private var adHeight: NSLayoutConstraint!
    private weak var ctaView: UIView?
    private var exclusions: [AlgoAdExclusion] = []
    private let maskLayer = CAShapeLayer()

    /// Host clip view = visible window; the GADNativeAdView inside always keeps
    /// its full size and simply slides under the clip, so partially scrolled
    /// ads stay visible without compressing any registered asset.
    /// Runs once per scroll frame: no implicit animation (which would visibly
    /// trail/shake the overlay behind the page) and no constraint pass unless a
    /// constant really changed.
    func apply(fullFrame: CGRect, visible: CGRect, exclusions: [AlgoAdExclusion] = []) {
        let dx = fullFrame.minX - visible.minX
        let dy = fullFrame.minY - visible.minY
        let hidden = visible.height < 24 || visible.width < 24
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        UIView.performWithoutAnimation {
            if frame != visible { frame = visible }
            if isHidden != hidden { isHidden = hidden }
            var needsLayout = false
            if adLeading.constant != dx { adLeading.constant = dx; needsLayout = true }
            if adTop.constant != dy { adTop.constant = dy; needsLayout = true }
            if adWidth.constant != fullFrame.width { adWidth.constant = fullFrame.width; needsLayout = true }
            if adHeight.constant != fullFrame.height { adHeight.constant = fullFrame.height; needsLayout = true }
            self.exclusions = exclusions.map {
                AlgoAdExclusion(rect: $0.rect.offsetBy(dx: dx, dy: dy), radius: $0.radius)
            }
            AlgoAdMask.apply(maskLayer, to: self, exclusions: self.exclusions)
            if needsLayout { layoutIfNeeded() }
        }
        CATransaction.commit()
    }

    /// The overlay lives ABOVE the WebView, so swallowing every touch turns the
    /// ad into a dead zone the page cannot scroll through. Only the call-to-
    /// action stays interactive; everywhere else (and inside any cut-out) the
    /// touch falls through to the WebView so scrolling works normally.
    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        guard !isHidden, alpha > 0.01 else { return nil }
        for ex in exclusions where ex.contains(point) { return nil }
        if let cta = ctaView, !cta.isHidden {
            let ctaRect = cta.convert(cta.bounds, to: self)
            if ctaRect.contains(point) { return adView }
        }
        return nil
    }

    init(nativeAd: NativeAd, dark: Bool) {
        super.init(frame: .zero)
        backgroundColor = .clear
        clipsToBounds = true
        adView.clipsToBounds = true
        adView.translatesAutoresizingMaskIntoConstraints = false
        addSubview(adView)
        adLeading = adView.leadingAnchor.constraint(equalTo: leadingAnchor)
        adTop = adView.topAnchor.constraint(equalTo: topAnchor)
        adWidth = adView.widthAnchor.constraint(equalToConstant: 0)
        adHeight = adView.heightAnchor.constraint(equalToConstant: 280)
        NSLayoutConstraint.activate([adLeading, adTop, adWidth, adHeight])


        let primary: UIColor = dark ? .white : UIColor(white: 0.07, alpha: 1)
        let secondary: UIColor = dark ? UIColor(white: 1, alpha: 0.7) : UIColor(white: 0.35, alpha: 1)

        let icon = UIImageView()
        icon.contentMode = .scaleAspectFit
        icon.layer.cornerRadius = 8
        icon.clipsToBounds = true
        icon.image = nativeAd.icon?.image

        let headline = UILabel()
        headline.font = .systemFont(ofSize: 15, weight: .semibold)
        headline.textColor = primary
        headline.numberOfLines = 2
        headline.text = nativeAd.headline

        let body = UILabel()
        body.font = .systemFont(ofSize: 12)
        body.textColor = secondary
        body.numberOfLines = 2
        body.text = nativeAd.body

        let adBadge = UILabel()
        adBadge.text = " Ad "
        adBadge.font = .systemFont(ofSize: 10, weight: .bold)
        adBadge.textColor = .black
        adBadge.backgroundColor = UIColor(red: 1, green: 0.8, blue: 0.2, alpha: 1)
        adBadge.layer.cornerRadius = 3
        adBadge.clipsToBounds = true

        let media = MediaView()
        media.contentMode = .scaleAspectFill
        media.clipsToBounds = true
        media.layer.cornerRadius = 10
        media.translatesAutoresizingMaskIntoConstraints = false
        media.setContentCompressionResistancePriority(.required, for: .horizontal)
        media.setContentCompressionResistancePriority(.required, for: .vertical)

        let cta = UIButton(type: .system)
        cta.setTitle(nativeAd.callToAction, for: .normal)
        cta.titleLabel?.font = .systemFont(ofSize: 14, weight: .semibold)
        cta.setTitleColor(.white, for: .normal)
        cta.backgroundColor = UIColor(red: 0.06, green: 0.6, blue: 0.98, alpha: 1)
        cta.layer.cornerRadius = 10
        cta.isUserInteractionEnabled = false // the NativeAdView handles taps

        let topRow = UIStackView(arrangedSubviews: [icon, headline, adBadge])
        topRow.axis = .horizontal
        topRow.spacing = 8
        topRow.alignment = .center
        icon.widthAnchor.constraint(equalToConstant: 36).isActive = true
        icon.heightAnchor.constraint(equalToConstant: 36).isActive = true
        adBadge.setContentHuggingPriority(.required, for: .horizontal)

        let stack = UIStackView(arrangedSubviews: [topRow, media, body, cta])
        stack.axis = .vertical
        stack.spacing = 8
        stack.translatesAutoresizingMaskIntoConstraints = false
        adView.addSubview(stack)
        let mediaMinWidth = media.widthAnchor.constraint(greaterThanOrEqualToConstant: 120)
        let mediaMinHeight = media.heightAnchor.constraint(greaterThanOrEqualToConstant: 120)
        mediaMinWidth.priority = .required
        mediaMinHeight.priority = .required
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: adView.leadingAnchor, constant: 12),
            stack.trailingAnchor.constraint(equalTo: adView.trailingAnchor, constant: -12),
            stack.topAnchor.constraint(equalTo: adView.topAnchor, constant: 10),
            stack.bottomAnchor.constraint(equalTo: adView.bottomAnchor, constant: -10),
            mediaMinWidth,
            mediaMinHeight,
            cta.heightAnchor.constraint(equalToConstant: 40)
        ])

        // Asset wiring — required by AdMob policy for impression/click tracking.
        adView.iconView = icon
        adView.headlineView = headline
        adView.bodyView = body
        adView.mediaView = media
        adView.callToActionView = cta
        adView.nativeAd = nativeAd
        ctaView = cta

        icon.isHidden = nativeAd.icon == nil
        body.isHidden = (nativeAd.body ?? "").isEmpty
        cta.isHidden = (nativeAd.callToAction ?? "").isEmpty
        media.isHidden = nativeAd.mediaContent.aspectRatio <= 0
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }
}
