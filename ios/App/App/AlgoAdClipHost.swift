import Foundation
import UIKit

/// Generic clip host for AdMob banner/native overlays.
///
/// The content view always keeps its full, stable size so assets never compress
/// or drift outside their registered ad view. A separate clip frame controls
/// what is actually visible, which lets partially-scrolled ads stay on screen
/// without covering safe zones or overlapping app headers.
final class AlgoAdClipHost: UIView {

    private let contentView: UIView
    private var contentTop: NSLayoutConstraint!
    private var contentLeading: NSLayoutConstraint!
    private var contentWidth: NSLayoutConstraint!
    private var contentHeight: NSLayoutConstraint!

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
    func apply(fullFrame: CGRect, visible: CGRect) {
        frame = visible
        contentLeading.constant = fullFrame.minX - visible.minX
        contentTop.constant = fullFrame.minY - visible.minY
        contentWidth.constant = fullFrame.width
        contentHeight.constant = fullFrame.height
        isHidden = visible.height < 24 || visible.width < 24
        setNeedsLayout()
        layoutIfNeeded()
    }
}
