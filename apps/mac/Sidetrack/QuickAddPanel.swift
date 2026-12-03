import AppKit

/// The quick-add panel, from the hotkey like Spotlight's or under the menu
/// bar item: above other apps' windows and full-screen apps, on every Space,
/// takes typing at once, and never activates the app, so the app you were
/// in keeps the menu bar and the main window stays where it is. It's as tall
/// as its page's dialog says (`fit(height:)`).
///
/// The panel is the dialog's card: frosted, rounded, with a hairline edge
/// and the system's window shadow, and the page's dialog, which drops its
/// own card in the app (globals.css), drawn on it.
final class QuickAddPanel: NSPanel {
    /// The dialog's width (36rem, globals.css); a height for until the page
    /// says.
    static let size = NSSize(width: 576, height: 400)
    /// The dialog's corners: rounded-xl, 1.4 × its 0.625rem radius.
    static let cornerRadius: CGFloat = 14

    /// Esc, or a click anywhere else.
    var onDismiss: () -> Void = {}
    private var clickMonitor: Any?

    init(size: NSSize) {
        super.init(
            contentRect: NSRect(origin: .zero, size: size),
            // Non-activating has to be set here: changing it later leaves
            // the window server's idea of the panel out of date.
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )
        isFloatingPanel = true
        level = .floating
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
        hidesOnDeactivate = false
        becomesKeyOnlyIfNeeded = false
        isReleasedWhenClosed = false
        // Clear outside the card's rounded corners, which the shadow follows.
        isOpaque = false
        backgroundColor = .clear
        hasShadow = true
        animationBehavior = .utilityWindow
        contentView = PanelCard(cornerRadius: Self.cornerRadius)
    }

    // Borderless windows can't become key unless they say so.
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }

    /// Esc that the page didn't use itself.
    override func cancelOperation(_ sender: Any?) {
        onDismiss()
    }

    override func resignKey() {
        super.resignKey()
        if isVisible { onDismiss() }
    }

    /// The height the page last asked for.
    private var contentHeight = QuickAddPanel.size.height

    /// Shows it under the status item's `button`, or else near the top of the
    /// screen with the mouse.
    func show(under button: NSStatusBarButton?, focusing view: NSView) {
        let size = NSSize(width: frame.width, height: contentHeight)
        if let button, let buttonWindow = button.window, let area = (buttonWindow.screen ?? NSScreen.main)?.visibleFrame {
            let onScreen = buttonWindow.convertToScreen(button.convert(button.bounds, to: nil))
            setFrame(PanelFrame.underStatusItem(size: size, button: onScreen, visibleFrame: area), display: false)
        } else {
            let mouse = NSEvent.mouseLocation
            let screen = NSScreen.screens.first { NSMouseInRect(mouse, $0.frame, false) } ?? NSScreen.main
            if let area = screen?.visibleFrame {
                setFrame(PanelFrame.forHotkey(size: size, visibleFrame: area), display: false)
            }
        }
        makeKeyAndOrderFront(nil)
        makeFirstResponder(view)
        // Clicks in other apps; resignKey covers the rest.
        clickMonitor = NSEvent.addGlobalMonitorForEvents(matching: [.leftMouseDown, .rightMouseDown, .otherMouseDown]) { [weak self] _ in
            MainActor.assumeIsolated { self?.onDismiss() }
        }
    }

    /// `height` tall, keeping its top edge where it is and on screen: what
    /// the page's dialog needs, which changes as it grows and shrinks.
    func fit(height: Double) {
        contentHeight = height
        guard let area = (screen ?? NSScreen.main)?.visibleFrame else { return }
        let fitted = PanelFrame.resized(current: frame, height: height, visibleFrame: area)
        if fitted != frame {
            setFrame(fitted, display: true)
            // The shadow is drawn from the window's shape at its last size.
            invalidateShadow()
        }
    }

    func hide() {
        if let clickMonitor { NSEvent.removeMonitor(clickMonitor) }
        clickMonitor = nil
        orderOut(nil)
    }
}

/// The panel's content: the frosted card, which the page is added to. Behind
/// the window, so it blurs whatever's under the panel, and active even
/// though the panel's app never is.
final class PanelCard: NSView {
    private let material = NSVisualEffectView()

    init(cornerRadius: CGFloat) {
        super.init(frame: .zero)
        wantsLayer = true
        layer?.cornerRadius = cornerRadius
        layer?.cornerCurve = .continuous
        // Clips the page to the corners; the border draws over it.
        layer?.masksToBounds = true

        material.material = .popover
        material.blendingMode = .behindWindow
        material.state = .active
        // Clips the blur, which the window server draws, to the corners too.
        material.maskImage = Self.mask(cornerRadius: cornerRadius)
        material.frame = bounds
        material.autoresizingMask = [.width, .height]
        addSubview(material)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    /// A rounded rect that stretches to any size, keeping its corners.
    private static func mask(cornerRadius: CGFloat) -> NSImage {
        let side = cornerRadius * 2 + 1
        let image = NSImage(size: NSSize(width: side, height: side), flipped: false) { rect in
            NSColor.black.setFill()
            NSBezierPath(roundedRect: rect, xRadius: cornerRadius, yRadius: cornerRadius).fill()
            return true
        }
        image.capInsets = NSEdgeInsets(top: cornerRadius, left: cornerRadius, bottom: cornerRadius, right: cornerRadius)
        image.resizingMode = .stretch
        return image
    }

    // A CGColor doesn't follow light and dark itself.
    override func updateLayer() {
        super.updateLayer()
        effectiveAppearance.performAsCurrentDrawingAppearance {
            layer?.borderColor = PanelCard.edge.cgColor
        }
        // One device pixel.
        layer?.borderWidth = 1 / (window?.backingScaleFactor ?? 2)
    }

    override func viewDidChangeBackingProperties() {
        super.viewDidChangeBackingProperties()
        needsDisplay = true
    }

    override var wantsUpdateLayer: Bool { true }

    override func viewDidChangeEffectiveAppearance() {
        super.viewDidChangeEffectiveAppearance()
        needsDisplay = true
    }

    /// The hairline edge: light on dark, dark on light, as on the system's
    /// own panels.
    private static let edge = NSColor(name: nil) { appearance in
        appearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
            ? NSColor(white: 1, alpha: 0.15)
            : NSColor(white: 0, alpha: 0.12)
    }
}
