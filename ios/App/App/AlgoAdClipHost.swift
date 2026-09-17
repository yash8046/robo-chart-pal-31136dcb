import Foundation
import UIKit

/// Generic clip host for AdMob banner/native overlays.
///
/// The content view always keeps its full, stable size so assets never compress
/// or drift outside their registered ad view. A separate clip frame controls
/// what is actually visible, which lets partially-scrolled ads stay on screen
/// without covering safe zones or overlapping app headers.
///
/// Exclusion rects (floating WebView chrome such as the AlgoBot bubble) are
/// punched out of the host with an even-odd mask, and touches landing inside
/// them fall through to the WebView underneath.
final class AlgoAdClipHost: UIView {

    private let contentView: UIView
    private var contentTop: NSLayoutConstraint!
    private var contentLeading: NSLayoutConstraint!
    private var contentWidth: NSLayoutConstraint!
    private var contentHeight: NSLayoutConstraint!
    /// Cut-outs in this view's own coordinate space.
    private var exclusions: [AlgoAdExclusion] = []
    private let maskLayer = CAShapeLayer()

    init(content: UIView) {
        self.contentView = content
        super.init(frame: .zero)
        backgroundColor = .clear
        clipsToBounds = true
        contentView.translatesAutoresizingMaskIntoConstraints = false
        addSubview(contentView)

        contentLeading = contentView.leadingAnchor.constraint(equalTo: leadingAnchor)
        contentTop = contentView.topAnchor.constraint(equalTo: topAnchor)
        contentWidth = contentView.widthAnchor.constraint(equalToConstant: 0)
        contentHeight = contentView.heightAnchor.constraint(equalToConstant: 0)
        NSLayoutConstraint.activate([contentLeading, contentTop, contentWidth, contentHeight])
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

    /// Apply the full (stable) ad frame and the visible clipping window.
    ///
    /// Called once per scroll frame, so it must be animation-free and must not
    /// run a constraint pass unless a constant actually changed. Implicit
    /// CoreAnimation actions on `frame`/`mask` interpolate the overlay towards
    /// each new scroll position, which reads on screen as the ad shaking a
    /// fraction of a frame behind the page.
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
            if contentLeading.constant != dx { contentLeading.constant = dx; needsLayout = true }
            if contentTop.constant != dy { contentTop.constant = dy; needsLayout = true }
            if contentWidth.constant != fullFrame.width { contentWidth.constant = fullFrame.width; needsLayout = true }
            if contentHeight.constant != fullFrame.height { contentHeight.constant = fullFrame.height; needsLayout = true }
            // Exclusions arrive relative to the full ad frame; move them into the
            // clip host's own coordinate space.
            self.exclusions = exclusions.map {
                AlgoAdExclusion(rect: $0.rect.offsetBy(dx: dx, dy: dy), radius: $0.radius)
            }
            AlgoAdMask.apply(maskLayer, to: self, exclusions: self.exclusions)
            if needsLayout { layoutIfNeeded() }
        }
        CATransaction.commit()
    }

    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        for ex in exclusions where ex.contains(point) { return nil }
        return super.hitTest(point, with: event)
    }
}

/// A rounded cut-out inside an ad overlay.
struct AlgoAdExclusion {
    let rect: CGRect
    let radius: CGFloat

    func contains(_ point: CGPoint) -> Bool { rect.contains(point) }
}

enum AlgoAdMask {
    /// Even-odd mask = full bounds minus every rounded exclusion.
    static func apply(_ layer: CAShapeLayer, to view: UIView, exclusions: [AlgoAdExclusion]) {
        guard !exclusions.isEmpty else {
            view.layer.mask = nil
            return
        }
        let path = UIBezierPath(rect: view.bounds)
        for ex in exclusions {
            path.append(UIBezierPath(roundedRect: ex.rect, cornerRadius: ex.radius))
        }
        layer.frame = view.bounds
        layer.fillRule = .evenOdd
        layer.path = path.cgPath
        view.layer.mask = layer
    }
}
