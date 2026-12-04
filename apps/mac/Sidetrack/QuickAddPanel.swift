import AppKit

/// The quick-add panel, from the hotkey like Spotlight's or under the menu
/// bar item: above other apps' windows and full-screen apps, on every Space,
/// takes typing at once, and never activates the app, so the app you were
/// in keeps the menu bar and the main window stays where it is. It's as tall
/// as its page's dialog says (`fit(height:)`).
///
/// The panel is the dialog's card: frosted, rounded, with a hairline edge
/// and the system's window shadow, and the page's dialog, which drops its
/// own card in the app (globals.css), drawn on it. While one of the page's
/// menus is open and reaches below the dialog, the window grows down to
/// show it, over the desktop: the card stays the dialog's height at the
/// top, and the page, over the whole window, is clear under it but for the
/// menu.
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
        let content = NSView()
        content.frame = NSRect(origin: .zero, size: size)
        contentView = content
        for view in [card, edge] {
            view.frame = content.bounds
            // Keeps its top edge as the window grows downwards.
            view.autoresizingMask = [.width, .minYMargin]
            content.addSubview(view)
        }
    }

    /// The frosted card, under the page, and its hairline edge, over it.
    private let card = PanelCard(cornerRadius: QuickAddPanel.cornerRadius)
    private let edge = PanelEdge(cornerRadius: QuickAddPanel.cornerRadius)

    /// Adds the page, over the whole window, between the card and its edge.
    func embed(_ page: NSView) {
        guard let contentView else { return }
        page.frame = contentView.bounds
        page.autoresizingMask = [.width, .height]
        contentView.addSubview(page, positioned: .below, relativeTo: edge)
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

    /// The height the page last asked for: the dialog's.
    private var contentHeight = QuickAddPanel.size.height
    /// And how far below it an open menu reached: the page only says again
    /// when it changes, so showing the panel keeps room for it.
    private var contentOverflow = 0.0

    /// How far below the panel's top its page's menus may reach: to the
    /// bottom of its screen's usable part.
    var menuRoom: Double {
        guard let area = (screen ?? NSScreen.main)?.visibleFrame else { return 0 }
        return PanelFrame.room(below: frame, visibleFrame: area)
    }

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
        if contentOverflow > 0, let area = (screen ?? NSScreen.main)?.visibleFrame {
            setFrame(PanelFrame.resized(current: frame, height: contentHeight, overflow: contentOverflow, visibleFrame: area), display: false)
        }
        placeCard()
        makeKeyAndOrderFront(nil)
        makeFirstResponder(view)
        // Clicks in other apps; resignKey covers the rest.
        clickMonitor = NSEvent.addGlobalMonitorForEvents(matching: [.leftMouseDown, .rightMouseDown, .otherMouseDown]) { [weak self] _ in
            MainActor.assumeIsolated { self?.onDismiss() }
        }
    }

    /// `height` tall, keeping its top edge where it is and on screen: what
    /// the page's dialog needs, which changes as it grows and shrinks; and
    /// `overflow` taller again, clear under the card, while one of its menus
    /// reaches that far below it.
    func fit(height: Double, overflow: Double = 0) {
        contentHeight = height
        contentOverflow = overflow
        guard let area = (screen ?? NSScreen.main)?.visibleFrame else { return }
        let fitted = PanelFrame.resized(current: frame, height: height, overflow: overflow, visibleFrame: area)
        if fitted != frame {
            setFrame(fitted, display: true)
        }
        placeCard()
        // The shadow is drawn from the window's shape at its last size and
        // what was drawn in it: the card, and a menu over the clear part.
        invalidateShadow()
    }

    /// The card and its edge: the dialog's height, at the window's top.
    private func placeCard() {
        guard let contentView else { return }
        let frame = PanelFrame.card(height: contentHeight, in: contentView.bounds)
        card.frame = frame
        edge.frame = frame
    }

    func hide() {
        if let clickMonitor { NSEvent.removeMonitor(clickMonitor) }
        clickMonitor = nil
        orderOut(nil)
    }
}

/// The frosted card, under the page, whose dialog clips itself to the same
/// corners (globals.css). Behind the window, so it blurs whatever's under
/// the panel, and active even though the panel's app never is.
final class PanelCard: NSView {
    private let material = NSVisualEffectView()

    init(cornerRadius: CGFloat) {
        super.init(frame: .zero)
        wantsLayer = true
        layer?.cornerRadius = cornerRadius
        layer?.cornerCurve = .continuous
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
}

/// The card's hairline edge, over the page so its fills don't hide it:
/// light on dark, dark on light, as on the system's own panels. Clicks go
/// through it to the page.
final class PanelEdge: NSView {
    init(cornerRadius: CGFloat) {
        super.init(frame: .zero)
        wantsLayer = true
        layer?.cornerRadius = cornerRadius
        layer?.cornerCurve = .continuous
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    override func hitTest(_ point: NSPoint) -> NSView? { nil }

    // A CGColor doesn't follow light and dark itself.
    override func updateLayer() {
        super.updateLayer()
        effectiveAppearance.performAsCurrentDrawingAppearance {
            layer?.borderColor = PanelEdge.color.cgColor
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

    private static let color = NSColor(name: nil) { appearance in
        appearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
            ? NSColor(white: 1, alpha: 0.15)
            : NSColor(white: 0, alpha: 0.12)
    }
}
