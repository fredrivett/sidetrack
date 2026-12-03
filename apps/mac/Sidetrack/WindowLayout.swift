import CoreGraphics

/// Where the quick-add panel goes. It's sized to its page's dialog (the
/// page reports its height, `BridgeMessage.resize`), and always fits on the
/// screen: never taller than its visible area, and moved back onto it.
nonisolated enum PanelFrame {
    /// From the hotkey: centred across the screen with the mouse, its top a
    /// tenth of the way down, as Spotlight sits near the top.
    static func forHotkey(size: CGSize, visibleFrame: CGRect) -> CGRect {
        fit(top: visibleFrame.maxY - visibleFrame.height / 10, midX: visibleFrame.midX, size: size, visibleFrame: visibleFrame)
    }

    /// From the menu bar: centred under the status item's button (`button`,
    /// its frame on screen), its top a little below the menu bar, as the
    /// system's own menu bar panels sit.
    static func underStatusItem(size: CGSize, button: CGRect, visibleFrame: CGRect) -> CGRect {
        fit(top: button.minY - gapBelowMenuBar, midX: button.midX, size: size, visibleFrame: visibleFrame)
    }

    /// Between the menu bar and the panel opened from it.
    static let gapBelowMenuBar: CGFloat = 6

    /// `height` tall, keeping `current`'s top edge, so it grows and shrinks
    /// downwards as the dialog does, like reeve's `WindowFit.frame`.
    static func resized(current: CGRect, height: CGFloat, visibleFrame: CGRect) -> CGRect {
        fit(top: current.maxY, midX: current.midX, size: CGSize(width: current.width, height: height), visibleFrame: visibleFrame)
    }

    /// Top edge at `top` and centred on `midX` where that fits; otherwise
    /// moved onto `visibleFrame`, and no taller than it.
    static func fit(top: CGFloat, midX: CGFloat, size: CGSize, visibleFrame: CGRect) -> CGRect {
        let height = min(size.height, visibleFrame.height)
        let x = max(min(midX - size.width / 2, visibleFrame.maxX - size.width), visibleFrame.minX)
        let y = max(min(top, visibleFrame.maxY) - height, visibleFrame.minY)
        return CGRect(x: x, y: y, width: size.width, height: height)
    }
}

/// The board window's title bar, which its page's header takes the place of.
nonisolated enum TitleBar {
    /// The board's header row (BoardLayout.tsx), above its 1px border, which
    /// the traffic lights centre on.
    static let height: CGFloat = 44
    /// The close button's distance from the window's left edge, as in
    /// macOS 26's windows with a toolbar.
    static let leading: CGFloat = 20
    /// How far to move the traffic lights right, all together, so the close
    /// button (at `closeMinX`) is `leading` from the edge.
    static func shift(closeMinX: CGFloat) -> CGFloat {
        leading - closeMinX
    }

    /// Room left of the header for the traffic lights: past the zoom button
    /// (`zoomMaxX`, from the window's left edge, once moved) by about the
    /// header's own 16px padding, before the logo.
    static func headerInset(zoomMaxX: CGFloat) -> CGFloat {
        (zoomMaxX + 18).rounded()
    }

    /// What double-clicking a title bar does, as set in System Settings >
    /// Desktop & Dock (`AppleActionOnDoubleClick`).
    enum DoubleClickAction: Equatable { case zoom, minimize, nothing }

    static func doubleClickAction(_ setting: String?) -> DoubleClickAction {
        switch setting ?? "" {
        case "Minimize": .minimize
        case "None": .nothing
        // "Maximize" (Zoom), "Fill", and unset, whose default fills the
        // screen as zooming a window like this one does.
        default: .zoom
        }
    }
}
